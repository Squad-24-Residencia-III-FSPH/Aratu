BEGIN;

CREATE TABLE auth.notifications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  event_key TEXT NOT NULL CHECK (btrim(event_key) <> ''),
  kind TEXT NOT NULL CHECK (btrim(kind) <> ''),
  title TEXT NOT NULL CHECK (btrim(title) <> ''),
  message TEXT NOT NULL CHECK (btrim(message) <> ''),
  href TEXT NOT NULL CHECK (href LIKE '/%'),
  entity_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  read_at TIMESTAMPTZ,
  CONSTRAINT auth_notifications_user_event_unique UNIQUE (user_id, event_key)
);

CREATE INDEX auth_notifications_user_unread
  ON auth.notifications (user_id, created_at DESC, id DESC)
  WHERE read_at IS NULL;
CREATE INDEX auth_notifications_user_feed
  ON auth.notifications (user_id, created_at DESC, id DESC);

CREATE FUNCTION auth.manager_review_sla_hours()
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$ SELECT 24 $$;

CREATE FUNCTION auth.notify_gestores(
  p_event_key TEXT,
  p_kind TEXT,
  p_title TEXT,
  p_message TEXT,
  p_href TEXT,
  p_entity_id TEXT
) RETURNS VOID
LANGUAGE sql
AS $$
  INSERT INTO auth.notifications (user_id, event_key, kind, title, message, href, entity_id)
  SELECT u.id, p_event_key, p_kind, p_title, p_message, p_href, p_entity_id
    FROM auth.users u
    JOIN auth.roles r ON r.id = u.role_id
   WHERE u.active = true AND upper(r.name) = 'GESTOR'
  ON CONFLICT (user_id, event_key) DO NOTHING;
$$;

CREATE FUNCTION trip.notify_manager_request_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_id TEXT := NEW.request_id::text;
  v_origin TEXT := COALESCE(NULLIF(NEW.after_state->>'origin', ''), 'Origem não informada');
  v_destination TEXT := COALESCE(NULLIF(NEW.after_state->>'destination', ''), 'destino não informado');
  v_kind TEXT;
  v_title TEXT;
  v_message TEXT;
  v_review_started_at TIMESTAMPTZ;
BEGIN
  IF NEW.is_annulled THEN RETURN NEW; END IF;

  IF NEW.event_type IN ('CREATED', 'RESUBMITTED') THEN
    v_kind := CASE WHEN NEW.event_type = 'CREATED' THEN 'REQUEST_RECEIVED' ELSE 'REQUEST_RESUBMITTED' END;
    v_title := CASE WHEN NEW.event_type = 'CREATED' THEN 'Nova solicitação recebida' ELSE 'Solicitação reenviada para análise' END;
    v_message := 'Solicitação #' || v_id || ': ' || v_origin || ' → ' || v_destination || '.';
    PERFORM auth.notify_gestores(
      'request:' || v_id || ':' || NEW.event_type || ':' || NEW.id::text,
      v_kind, v_title, v_message, '/solicitacoes/analisar', v_id
    );
    IF NEW.event_type = 'RESUBMITTED' THEN
      UPDATE auth.notifications
         SET read_at = COALESCE(read_at, NEW.occurred_at)
       WHERE kind = 'REQUEST_REVIEW_DUE' AND entity_id = v_id AND read_at IS NULL;
    END IF;
  ELSIF NEW.event_type IN ('APPROVED', 'REJECTED', 'RETURNED') THEN
    SELECT e.occurred_at INTO v_review_started_at
      FROM trip.request_events e
     WHERE e.request_id = NEW.request_id
       AND e.event_type IN ('CREATED', 'RESUBMITTED')
       AND e.id < NEW.id AND NOT e.is_annulled
     ORDER BY e.id DESC LIMIT 1;

    IF v_review_started_at IS NOT NULL THEN
      v_kind := CASE WHEN NEW.occurred_at <= v_review_started_at + make_interval(hours => auth.manager_review_sla_hours())
        THEN 'REQUEST_REVIEW_ON_TIME' ELSE 'REQUEST_REVIEW_OVERDUE' END;
      v_title := CASE WHEN v_kind = 'REQUEST_REVIEW_ON_TIME'
        THEN 'Análise concluída dentro do prazo' ELSE 'Análise concluída após o prazo' END;
      v_message := CASE WHEN v_kind = 'REQUEST_REVIEW_ON_TIME'
        THEN 'A solicitação #' || v_id || ' foi analisada dentro do prazo de ' || auth.manager_review_sla_hours()::text || ' horas.'
        ELSE 'A solicitação #' || v_id || ' foi analisada após o prazo de ' || auth.manager_review_sla_hours()::text || ' horas.' END;
      PERFORM auth.notify_gestores(
        'request:' || v_id || ':review:' || NEW.id::text,
        v_kind, v_title, v_message, '/solicitacoes/analisar', v_id
      );
    END IF;

    UPDATE auth.notifications
       SET read_at = COALESCE(read_at, NEW.occurred_at)
     WHERE kind = 'REQUEST_REVIEW_DUE' AND entity_id = v_id AND read_at IS NULL;
  ELSIF NEW.event_type = 'CANCELED' THEN
    PERFORM auth.notify_gestores(
      'request:' || v_id || ':canceled:' || NEW.id::text,
      'REQUEST_CANCELED', 'Solicitação cancelada',
      'A solicitação #' || v_id || ' foi cancelada.', '/solicitacoes/analisar', v_id
    );
    UPDATE auth.notifications
       SET read_at = COALESCE(read_at, NEW.occurred_at)
     WHERE kind = 'REQUEST_REVIEW_DUE' AND entity_id = v_id AND read_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trip_request_manager_notifications
  AFTER INSERT ON trip.request_events
  FOR EACH ROW EXECUTE FUNCTION trip.notify_manager_request_event();

CREATE FUNCTION trip.notify_manager_trip_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_id TEXT := NEW.trip_id::text;
  v_request_id TEXT;
  v_kind TEXT;
  v_title TEXT;
  v_message TEXT;
  v_href TEXT;
BEGIN
  IF NEW.is_annulled OR NEW.event_type NOT IN ('SCHEDULED', 'FINISHED', 'CANCELED') THEN RETURN NEW; END IF;

  SELECT t.request_id::text INTO v_request_id FROM trip.trips t WHERE t.id = NEW.trip_id;
  IF NEW.event_type = 'SCHEDULED' THEN
    v_kind := 'TRIP_SCHEDULED';
    v_title := 'Agendamento realizado';
    v_message := 'A viagem #' || v_id || CASE WHEN v_request_id IS NULL THEN ' foi agendada.' ELSE ' da solicitação #' || v_request_id || ' foi agendada.' END;
    v_href := '/viagens/agenda';
  ELSIF NEW.event_type = 'FINISHED' THEN
    v_kind := 'TRIP_NEEDS_CONFIRMATION';
    v_title := 'Viagem aguardando conferência';
    v_message := 'A viagem #' || v_id || ' foi finalizada e aguarda conferência.';
    v_href := '/viagens/confirmacao';
  ELSE
    v_kind := 'TRIP_CANCELED';
    v_title := 'Viagem cancelada';
    v_message := 'A viagem #' || v_id || ' foi cancelada.';
    v_href := '/viagens/agenda';
  END IF;

  PERFORM auth.notify_gestores(
    'trip:' || v_id || ':' || NEW.event_type || ':' || NEW.id::text,
    v_kind, v_title, v_message, v_href, v_id
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER trip_event_manager_notifications
  AFTER INSERT ON trip.trip_events
  FOR EACH ROW EXECUTE FUNCTION trip.notify_manager_trip_event();

CREATE FUNCTION svo.notify_manager_occurrence_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_kind TEXT;
  v_title TEXT;
  v_message TEXT;
BEGIN
  IF NEW.is_annulled OR NEW.event_type NOT IN ('RECEIVED', 'CONFIRMED') THEN RETURN NEW; END IF;

  IF NEW.event_type = 'RECEIVED' THEN
    v_kind := 'SVO_REQUEST_RECEIVED';
    v_title := 'Nova solicitação SVO recebida';
    v_message := 'O chamado SVO #' || NEW.occurrence_id::text || ' entrou para triagem.';
  ELSE
    v_kind := 'SVO_REQUEST_CONFIRMED';
    v_title := 'Solicitação SVO confirmada';
    v_message := 'O chamado SVO #' || NEW.occurrence_id::text || ' foi confirmado e encaminhado para operação.';
  END IF;

  PERFORM auth.notify_gestores(
    'svo:' || NEW.occurrence_id::text || ':' || NEW.event_type || ':' || NEW.id::text,
    v_kind, v_title, v_message, '/svo/solicitacoes', NEW.occurrence_id::text
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER svo_occurrence_manager_notifications
  AFTER INSERT ON svo.occurrence_events
  FOR EACH ROW EXECUTE FUNCTION svo.notify_manager_occurrence_event();

COMMIT;
