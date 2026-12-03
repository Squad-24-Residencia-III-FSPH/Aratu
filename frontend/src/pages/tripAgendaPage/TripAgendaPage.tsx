import { useEffect, useMemo, useState } from 'react'
import { Link as RouterLink, useSearchParams } from 'react-router-dom'
import { Box, Button, Paper, Stack, Typography, useMediaQuery, useTheme } from '@mui/material'
import { useAuth } from '../../auth/useAuth'
import { hasPermission } from '../../auth/access'
import { EntityCard } from '../../components/ui/EntityCard'
import DataTable from '../../components/ui/DataTable'
import type { DataTableColumn } from '../../components/ui/DataTable'
import FilterBar from '../../components/ui/FilterBar'
import { FormField, FormSelect } from '../../components/ui/FormField'
import PageHeader from '../../components/ui/PageHeader'
import StateFeedback from '../../components/ui/StateFeedback'
import StatusChip from '../../components/ui/StatusChip'
import { operationalDateTimeInput } from '../../time/operationalTime'
import { listTripAgenda } from '../../services/tripAgendaService'
import { TRIP_AGENDA_STATUSES, TRIP_AGENDA_STATUS_LABELS, TRIP_AGENDA_STATUS_TONES } from '../../trips/tripAgendaTypes'
import type { TripAgendaItem } from '../../trips/tripAgendaTypes'
import { TRIP_CONFIRMATION_PATH } from '../../trips/tripConfirmationTypes'
import { TRIP_SCHEDULING_PATH } from '../../trips/tripSchedulingAccess'
import { formatDateTime } from '../../utils/dates'

const STATUS_OPTIONS = TRIP_AGENDA_STATUSES.map((value) => ({ value, label: TRIP_AGENDA_STATUS_LABELS[value] }))

const COLUMNS: readonly DataTableColumn<TripAgendaItem>[] = [
  { key: 'start', header: 'Início previsto', width: 160, render: (trip) => formatDateTime(trip.scheduledStart) },
  { key: 'request', header: 'Origem', width: 170, render: (trip) => trip.requestId === null ? 'Criada pelo gestor' : `Solicitação #${trip.requestId}` },
  { key: 'route', header: 'Origem e destino', render: (trip) => `${trip.origin} → ${trip.destination}` },
  { key: 'vehicle', header: 'Veículo', width: 130, render: (trip) => trip.vehicleLicensePlate },
  { key: 'driver', header: 'Motorista', width: 180, render: (trip) => trip.driverName },
  { key: 'status', header: 'Situação', width: 190, render: (trip) => <StatusChip label={TRIP_AGENDA_STATUS_LABELS[trip.status]} tone={TRIP_AGENDA_STATUS_TONES[trip.status]} /> },
]

function todayInOperationalZone(): string {
  return operationalDateTimeInput(new Date().toISOString()).slice(0, 10)
}

function AgendaCard({ trip, canConfirm }: { trip: TripAgendaItem; canConfirm: boolean }) {
  return (
    <EntityCard>
      <EntityCard.Header title={`${trip.origin} → ${trip.destination}`}>
        <EntityCard.Status><StatusChip label={TRIP_AGENDA_STATUS_LABELS[trip.status]} tone={TRIP_AGENDA_STATUS_TONES[trip.status]} /></EntityCard.Status>
      </EntityCard.Header>
      <EntityCard.Body>
        <Typography variant="body2">{trip.requestId === null ? 'Criada pelo gestor' : `Solicitação #${trip.requestId}`}</Typography>
        <Typography variant="body2">Início previsto: {formatDateTime(trip.scheduledStart)}</Typography>
        <Typography variant="body2">Veículo: {trip.vehicleLicensePlate}</Typography>
        <Typography variant="body2">Motorista: {trip.driverName}</Typography>
        {trip.startedAt && <Typography variant="body2">Iniciada: {formatDateTime(trip.startedAt)}</Typography>}
        {trip.finishedAt && <Typography variant="body2">Finalizada: {formatDateTime(trip.finishedAt)}</Typography>}
      </EntityCard.Body>
      {canConfirm && trip.status === 'FINISHED' && <EntityCard.Actions>
        <Button component={RouterLink} to={TRIP_CONFIRMATION_PATH} variant="outlined" sx={{ minHeight: 48, width: { xs: '100%', sm: 'auto' } }}>
          Abrir fila de conferência
        </Button>
      </EntityCard.Actions>}
    </EntityCard>
  )
}

/** Agenda operacional do gestor com todos os estados de viagem já persistidos. */
export default function TripAgendaPage() {
  const { api, session } = useAuth()
  const canCreate = hasPermission(session, 'trips:create-direct')
  const canConfirm = hasPermission(session, 'trips:confirm')
  const theme = useTheme()
  const compact = useMediaQuery(theme.breakpoints.down('sm'))
  const [params, setParams] = useSearchParams()
  const [today] = useState(todayInOperationalZone)
  const from = params.get('from') ?? today
  const to = params.get('to') ?? today
  const status = TRIP_AGENDA_STATUSES.find((value) => value === params.get('status')) ?? ''
  const query = useMemo(() => ({ from, to, status }), [from, to, status])
  const [editedFilters, setEditedFilters] = useState<{ query: typeof query; filters: typeof query }>()
  const draft = editedFilters?.query === query ? editedFilters.filters : query
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ query: typeof query; retry: number; items: TripAgendaItem[] | null; error: string }>()

  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Agenda de viagens — Aratu'
    return () => { document.title = previousTitle }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void listTripAgenda(api, query, controller.signal).then(
      (items) => {
        if (!controller.signal.aborted) setResult({ query, retry, items, error: '' })
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return
        const error = cause instanceof Error ? cause.message : 'Não foi possível carregar a agenda de viagens.'
        setResult((previous) => ({ query, retry, items: previous?.query === query ? previous.items : null, error }))
      },
    )
    return () => controller.abort()
  }, [api, query, retry])

  const current = result?.query === query ? result : undefined
  const items = current?.items ?? null
  const loading = current?.retry !== retry
  const error = loading ? '' : current?.error ?? ''
  const statusLabel = status ? TRIP_AGENDA_STATUS_LABELS[status] : 'Todas as situações'
  const hasFilters = Boolean(draft.from || draft.to || draft.status)
  const refresh = () => setRetry((count) => count + 1)

  function updateDraft(filters: Partial<typeof query>) {
    setEditedFilters({ query, filters: { ...draft, ...filters } })
  }

  function applyFilters(filters: typeof query) {
    const next = new URLSearchParams(params)
    next.set('from', filters.from)
    next.set('to', filters.to)
    if (filters.status) next.set('status', filters.status)
    else next.delete('status')
    setEditedFilters(undefined)
    if (next.toString() === params.toString()) refresh()
    else setParams(next)
  }

  function clearFilters() {
    applyFilters({ from: '', to: '', status: '' })
  }

  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader title="Agenda" description="Consulte viagens agendadas, em execução, concluídas, conferidas ou canceladas." actions={(canCreate || canConfirm) && (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          {canCreate && <Button component={RouterLink} to={`${TRIP_SCHEDULING_PATH}?mode=direct`} variant="contained" sx={{ minHeight: 48, width: { xs: '100%', sm: 'auto' } }}>Criar viagem</Button>}
          {canConfirm && <Button component={RouterLink} to={TRIP_CONFIRMATION_PATH} variant="outlined" sx={{ minHeight: 48, width: { xs: '100%', sm: 'auto' } }}>Conferir finalizadas</Button>}
        </Stack>
      )} />
      <FilterBar label="Filtros da agenda">
        <Box sx={{ flex: '1 1 160px', minWidth: { xs: '100%', sm: 160 } }}><FormField label="De" type="date" value={draft.from} onChange={(value) => updateDraft({ from: value })} /></Box>
        <Box sx={{ flex: '1 1 160px', minWidth: { xs: '100%', sm: 160 } }}><FormField label="Até" type="date" value={draft.to} onChange={(value) => updateDraft({ to: value })} /></Box>
        <Box sx={{ flex: '1 1 210px', minWidth: { xs: '100%', sm: 210 } }}><FormSelect label="Situação" value={draft.status} onChange={(value) => updateDraft({ status: TRIP_AGENDA_STATUSES.find((item) => item === value) ?? '' })} options={STATUS_OPTIONS} emptyLabel="Todas as situações" /></Box>
        <Button variant="contained" onClick={() => applyFilters(draft)} disabled={loading} sx={{ minHeight: 48, width: { xs: '100%', sm: 'auto' } }}>Aplicar filtros</Button>
        <Button onClick={() => { const date = todayInOperationalZone(); applyFilters({ from: date, to: date, status: '' }) }} disabled={loading} sx={{ minHeight: 48, width: { xs: '100%', sm: 'auto' } }}>Hoje</Button>
        <Button onClick={clearFilters} disabled={loading || !hasFilters} sx={{ minHeight: 48, width: { xs: '100%', sm: 'auto' } }}>Limpar</Button>
      </FilterBar>

      {error && items !== null && <StateFeedback kind="partial" title="A agenda pode estar desatualizada." description={error} actionLabel="Tentar novamente" onAction={refresh} />}
      {error && items === null && <StateFeedback kind="error" title="Não foi possível carregar a agenda." description={error} actionLabel="Tentar novamente" onAction={refresh} />}
      {items === null && !error && <StateFeedback kind="loading" title="Carregando agenda de viagens..." />}
      {items !== null && !error && loading && <StateFeedback kind="loading" title="Atualizando agenda de viagens..." />}
      {items !== null && !loading && !error && items.length === 0 && <StateFeedback kind="empty" title="Nenhuma viagem encontrada." description={`Filtro aplicado: ${statusLabel.toLocaleLowerCase('pt-BR')}.`} actionLabel={hasFilters ? 'Limpar filtros' : undefined} onAction={hasFilters ? clearFilters : undefined} />}
      {items !== null && !loading && items.length > 0 && (compact
        ? <Stack spacing={1.5} component="section" aria-label="Viagens encontradas">{items.map((trip) => <AgendaCard key={trip.id} trip={trip} canConfirm={canConfirm} />)}</Stack>
        : <Paper component="section" variant="outlined" sx={{ borderRadius: 2 }}>
            <DataTable caption="Agenda de viagens" columns={COLUMNS} rows={items} rowKey={(trip) => trip.id} minWidth={980} />
          </Paper>)}
    </Box>
  )
}
