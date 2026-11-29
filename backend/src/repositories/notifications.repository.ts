import type { Pool } from 'pg'
import type { ManagerNotification, ManagerNotificationFeed } from '../types/notification.types'

export class NotificationsRepository {
  constructor(private readonly pool: Pool) {}

  /** Materializa avisos vencidos e devolve a caixa individual do Gestor com contagens por área. */
  async listForManager(userId: string): Promise<ManagerNotificationFeed> {
    await this.pool.query(`
      WITH review_cycles AS (
        SELECT DISTINCT ON (e.request_id)
               e.request_id, e.id AS cycle_id, e.occurred_at AS started_at,
               e.after_state->>'origin' AS origin, e.after_state->>'destination' AS destination
          FROM trip.request_events e
         WHERE e.event_type IN ('CREATED', 'RESUBMITTED') AND NOT e.is_annulled
         ORDER BY e.request_id, e.id DESC
      )
      INSERT INTO auth.notifications (user_id, event_key, kind, title, message, href, entity_id, created_at)
      SELECT manager.id,
             'request:' || r.id::text || ':overdue:' || c.cycle_id::text,
             'REQUEST_REVIEW_DUE', 'Solicitação aguardando análise',
             'A solicitação #' || r.id::text || ': ' || COALESCE(NULLIF(c.origin, ''), 'Origem não informada') || ' → ' || COALESCE(NULLIF(c.destination, ''), 'destino não informado') || ' ultrapassou o prazo de ' || auth.manager_review_sla_hours()::text || ' horas.',
             '/solicitacoes/analisar', r.id::text, c.started_at + make_interval(hours => auth.manager_review_sla_hours())
        FROM trip.requests r
        JOIN review_cycles c ON c.request_id = r.id
        JOIN auth.users manager ON manager.id = $1::bigint AND manager.active = true
        JOIN auth.roles role ON role.id = manager.role_id AND upper(role.name) = 'GESTOR'
       WHERE r.status = 'PENDING'
         AND c.started_at <= clock_timestamp() - make_interval(hours => auth.manager_review_sla_hours())
      ON CONFLICT (user_id, event_key) DO NOTHING
    `, [userId])

    const [items, counts] = await Promise.all([
      this.pool.query<ManagerNotification>(`
        SELECT id::text, kind, title, message, href, entity_id AS "entityId",
               created_at AS "createdAt", read_at AS "readAt"
          FROM auth.notifications WHERE user_id = $1
         ORDER BY created_at DESC, id DESC LIMIT 30
      `, [userId]),
      this.pool.query<{ href: string; count: number }>(`
        SELECT href, count(*)::int AS count FROM auth.notifications
         WHERE user_id = $1 AND read_at IS NULL GROUP BY href
      `, [userId]),
    ])
    const unreadByHref = Object.fromEntries(counts.rows.map(({ href, count }) => [href, count]))
    return {
      items: items.rows,
      unreadCount: counts.rows.reduce((total, row) => total + row.count, 0),
      unreadByHref,
    }
  }

  /** Marca como lido apenas um aviso pertencente à sessão atual. */
  async markRead(id: string, userId: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE auth.notifications SET read_at = clock_timestamp()
        WHERE id = $1 AND user_id = $2 AND read_at IS NULL`, [id, userId],
    )
    return (result.rowCount ?? 0) > 0
  }

  /** Marca como lidos os avisos ainda pendentes da pessoa Gestora atual. */
  async markAllRead(userId: string): Promise<number> {
    const result = await this.pool.query(
      `UPDATE auth.notifications SET read_at = clock_timestamp()
        WHERE user_id = $1 AND read_at IS NULL`, [userId],
    )
    return result.rowCount ?? 0
  }
}
