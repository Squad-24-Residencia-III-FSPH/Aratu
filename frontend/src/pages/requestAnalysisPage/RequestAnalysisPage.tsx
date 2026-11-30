import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useInRouterContext, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Dialog, DialogTitle, DialogContent, DialogActions,
  Alert,
  Box,
  Button,
  Stack,
  TablePagination,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useAuth } from '../../auth/useAuth'
import { hasAnyPermission, hasPermission } from '../../auth/access'
import PageHeader from '../../components/ui/PageHeader'
import DataTable from '../../components/ui/DataTable'
import type { DataTableColumn } from '../../components/ui/DataTable'
import { EntityCard } from '../../components/ui/EntityCard'
import FilterBar from '../../components/ui/FilterBar'
import { FormField } from '../../components/ui/FormField'
import StateFeedback from '../../components/ui/StateFeedback'
import StatusChip from '../../components/ui/StatusChip'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { accessibleControls } from '../../components/ui/accessibleControls'
import { listRequests, getRequest } from '../../services/requestsService'
import type { RequestDetailView } from '../../services/requestsService'
import type {
  PaginatedRequests,
  RequestListFilters,
  RequestSummary,
} from '../../requests/requestTypes'
import { REQUEST_STATUS_LABELS, REQUEST_STATUS_TONES } from '../../requests/requestPresentation'
import { TRIP_SCHEDULING_PATH } from '../../trips/tripSchedulingAccess'
import { formatCalendarDate } from '../../utils/dates'
import RequestAnalysisDetails from './RequestAnalysisDetails'
import {
  buildRequestAnalysisSearchParams,
  canDecideLoadedRequest,
  decideRequestWithStatus,
  EMPTY_REQUEST_FILTER_DRAFT,
  formatPaginationRowsLabel,
  getPaginationItemAriaLabel,
  parseRequestAnalysisSearchParams,
  toPendingRequestApiFilters,
  validateRejectionReason,
  validateRequestAnalysisFilters,
} from './requestAnalysisHelpers'
import type {
  RequestAnalysisFilterDraft,
  RequestAnalysisFilterErrors,
} from './requestAnalysisHelpers'

const PAGE_SIZE_OPTIONS = [10, 20, 50]

type DialogAction = { request: RequestDetailView; decision: 'reject' | 'return' } | null

function readBrowserSearch(): string {
  if (typeof window === 'undefined') return ''
  const hashQueryIndex = window.location.hash.indexOf('?')
  if (hashQueryIndex >= 0) return window.location.hash.slice(hashQueryIndex + 1)
  return window.location.search.replace(/^\?/, '')
}

/** Lista solicitações pendentes e mantém detalhes e decisão na mesma página. */
export default function RequestAnalysisPage() {
  const inRouter = useInRouterContext()
  if (inRouter) {
    return <RequestAnalysisWithRouter />
  }
  return <RequestAnalysisContent initialSearch={readBrowserSearch()} />
}

function RequestAnalysisWithRouter() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const serialized = searchParams.toString()

  return (
    <RequestAnalysisContent
      onSchedule={id => navigate(`${TRIP_SCHEDULING_PATH}?requestId=${encodeURIComponent(id)}`)}
      initialSearch={serialized}
      onSyncSearch={(next) => {
        setSearchParams(next, { replace: true })
      }}
    />
  )
}

interface RequestAnalysisContentProps {
  onSchedule?: (id: string) => void
  initialSearch: string
  onSyncSearch?: (next: URLSearchParams) => void
}

function RequestAnalysisContent({ initialSearch, onSchedule, onSyncSearch }: RequestAnalysisContentProps) {
  const { api, session } = useAuth()
  const canSchedule = hasPermission(session, 'requests:approve-and-schedule')
  const canReturn = hasPermission(session, 'requests:return')
  const canReject = hasPermission(session, 'requests:reject')
  const canDecideActions = canSchedule || canReturn || canReject
  const allowed = hasAnyPermission(session, ['requests:read:all', 'requests:approve-and-schedule', 'requests:return', 'requests:reject'])
  const isCompactView = useMediaQuery('(max-width:899.95px)')

  const initialDraft = parseRequestAnalysisSearchParams(initialSearch)
  const [draftFilters, setDraftFilters] = useState<RequestAnalysisFilterDraft>(initialDraft)
  const [filters, setFilters] = useState<RequestListFilters>(() => toPendingRequestApiFilters(initialDraft))
  const [filterErrors, setFilterErrors] = useState<RequestAnalysisFilterErrors>({})
  const [syncedSearch, setSyncedSearch] = useState(initialSearch)

  const [listResult, setListResult] = useState<{ key: string; data?: PaginatedRequests; error?: string } | null>(null)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(20)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  const [detailResult, setDetailResult] = useState<{ key: string; detail?: RequestDetailView; error?: string } | null>(null)
  const [detailReload, setDetailReload] = useState(0)

  const [dialogAction, setDialogAction] = useState<DialogAction>(null)
  const [reason, setReason] = useState('')
  const [reasonTouched, setReasonTouched] = useState(false)
  const [reasonServerError, setReasonServerError] = useState('')
  const [decisionBusy, setDecisionBusy] = useState(false)
  const [decisionError, setDecisionError] = useState('')
  const [decisionConflict, setDecisionConflict] = useState(false)
  const [conflictedRequestId, setConflictedRequestId] = useState<string | null>(null)

  const [notice, setNotice] = useState('')
  const [conflictNotice, setConflictNotice] = useState('')

  const noticeRef = useRef<HTMLDivElement>(null)
  const conflictNoticeRef = useRef<HTMLDivElement>(null)
  const detailsHeadingRef = useRef<HTMLHeadingElement>(null)
  const detailsSectionRef = useRef<HTMLDivElement>(null)
  const fromInputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null)
  const toInputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null)
  const reasonInputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null)
  const lastExitFocusTarget = useRef<'notice' | 'conflict' | 'trigger'>('trigger')

  if (initialSearch !== syncedSearch) {
    const parsedFromUrl = parseRequestAnalysisSearchParams(initialSearch)
    setSyncedSearch(initialSearch)
    setDraftFilters(parsedFromUrl)
    setFilters(toPendingRequestApiFilters(parsedFromUrl))
    setFilterErrors({})
    setPage(0)
    setSelectedId(null)
  }

  const queryKey = JSON.stringify({ filters, page, pageSize, reload })
  const detailKey = selectedId ? `${selectedId}:${detailReload}` : ''
  const [initialDocumentTitle] = useState(() => (typeof document !== 'undefined' ? document.title : ''))

  useEffect(() => {
    document.title = 'Análise de solicitações — Aratu'
    return () => {
      document.title = initialDocumentTitle
    }
  }, [initialDocumentTitle])

  useEffect(() => {
    if (!allowed) return
    let current = true
    void listRequests(api, { ...filters, statuses: ['PENDING', 'APPROVED'], page: page + 1, pageSize })
      .then((data) => {
        if (!current) return
        setListResult({ key: queryKey, data })
        if (data.requests.length === 0 && data.total > 0 && page > 0) {
          setPage(Math.max(0, data.totalPages - 1))
        }
      })
      .catch((failure: unknown) => {
        if (current) {
          setListResult({
            key: queryKey,
            error: failure instanceof Error ? failure.message : 'Não foi possível carregar as solicitações.',
          })
        }
      })
    return () => {
      current = false
    }
  }, [allowed, api, filters, page, pageSize, queryKey])

  useEffect(() => {
    if (!allowed || !selectedId) return
    let current = true
    void getRequest(api, selectedId)
      .then((detail) => {
        if (current) setDetailResult({ key: detailKey, detail })
      })
      .catch((failure: unknown) => {
        if (current) {
          setDetailResult({
            key: detailKey,
            error: failure instanceof Error ? failure.message : 'Não foi possível carregar a solicitação.',
          })
        }
      })
    return () => {
      current = false
    }
  }, [allowed, api, detailKey, selectedId])

  const isCurrentResult = listResult?.key === queryKey
  const data = isCurrentResult ? listResult.data ?? null : null
  const error = isCurrentResult ? listResult.error ?? '' : ''
  const loading = allowed && !isCurrentResult
  const rows = data?.requests ?? []

  const isCurrentDetail = Boolean(selectedId) && detailResult?.key === detailKey
  const detailLoading = Boolean(selectedId) && !isCurrentDetail
  const currentDetail = isCurrentDetail ? detailResult?.detail ?? null : null
  const detailError = isCurrentDetail ? detailResult?.error ?? '' : ''

  const canDecide = canDecideLoadedRequest({
    selectedId,
    detail: currentDetail,
    detailLoading,
    detailError,
    conflictedRequestId,
  })

  const hasActiveFilters = Boolean(
    filters.from || filters.to || filters.requester || filters.service,
  )

  function updateDraftField<K extends keyof RequestAnalysisFilterDraft>(
    field: K,
    value: RequestAnalysisFilterDraft[K],
  ) {
    setDraftFilters((current) => ({ ...current, [field]: value }))
    if (field === 'from' || field === 'to') {
      const errorKey: keyof RequestAnalysisFilterErrors = field
      setFilterErrors((current) => {
        if (!current.from && !current.to) return current
        const next = { ...current }
        delete next[errorKey]
        if (errorKey === 'from') delete next.to
        return next
      })
    }
  }

  function applyFilters(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    const validationErrors = validateRequestAnalysisFilters(draftFilters)
    setFilterErrors(validationErrors)
    if (validationErrors.from) {
      fromInputRef.current?.focus()
      return
    }
    if (validationErrors.to) {
      toInputRef.current?.focus()
      return
    }

    const nextParams = buildRequestAnalysisSearchParams(draftFilters)
    setSyncedSearch(nextParams.toString())
    onSyncSearch?.(nextParams)
    setSelectedId(null)
    setConflictedRequestId(null)
    setNotice('')
    setConflictNotice('')
    setPage(0)
    setFilters(toPendingRequestApiFilters(draftFilters))
  }

  function clearFilters() {
    setDraftFilters(EMPTY_REQUEST_FILTER_DRAFT)
    setFilterErrors({})
    setSyncedSearch('')
    onSyncSearch?.(new URLSearchParams())
    setSelectedId(null)
    setConflictedRequestId(null)
    setPage(0)
    setFilters({ statuses: ['PENDING', 'APPROVED'], page: 1, pageSize: 20 })
    setNotice('')
    setConflictNotice('')
    setReload((value) => value + 1)
  }

  function selectRequest(id: string) {
    setSelectedId(id)
    setConflictedRequestId((current) => (current === id ? current : null))
    setConflictNotice('')
    if (isCompactView) {
      detailsSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
    }
  }

  function openDecision(request: RequestDetailView, decision: 'reject' | 'return') {
    setDialogAction({ request, decision })
    setReason('')
    setReasonTouched(false)
    setReasonServerError('')
    setDecisionError('')
    setDecisionConflict(false)
    setNotice('')
    setConflictNotice('')
    lastExitFocusTarget.current = 'trigger'
  }

  function handleReasonChange(value: string) {
    setReason(value)
    if (reasonServerError) setReasonServerError('')
    if (value.length > 0 && value.trim().length === 0) {
      setReasonTouched(true)
    }
  }

  const requiresReason = dialogAction?.decision === 'reject' || dialogAction?.decision === 'return'
  const localReasonError = requiresReason && reasonTouched
    ? (dialogAction?.decision === 'return'
        ? (reason.trim().length === 0 ? 'Informe a observação para correção.' : undefined)
        : validateRejectionReason(reason))
    : undefined
  const activeReasonError = reasonServerError || localReasonError

  async function submitDecision() {
    if (!dialogAction || decisionConflict) return
    if (requiresReason) {
      const reasonValidation = dialogAction.decision === 'return'
        ? (reason.trim().length === 0 ? 'Informe a observação para correção.' : undefined)
        : validateRejectionReason(reason)
      if (reasonValidation) {
        setReasonTouched(true)
        setReasonServerError(reasonValidation)
        reasonInputRef.current?.focus()
        return
      }
    }

    setDecisionBusy(true)
    setDecisionError('')
    const result = await decideRequestWithStatus(
      api,
      dialogAction.request.id,
      dialogAction.decision,
      requiresReason ? reason.trim() : undefined,
      dialogAction.request.revision,
    )
    setDecisionBusy(false)

    if (result.ok) {
      lastExitFocusTarget.current = 'notice'
      setNotice(
        dialogAction.decision === 'return'
            ? `Solicitação #${dialogAction.request.id} devolvida para correção.`
            : `Solicitação #${dialogAction.request.id} rejeitada.`,
      )
      setDialogAction(null)
      setSelectedId(null)
      setConflictedRequestId(null)
      setReload((value) => value + 1)
      return
    }

    if (result.status === 409) {
      lastExitFocusTarget.current = 'conflict'
      setDecisionConflict(true)
      setConflictedRequestId(dialogAction.request.id)
      setDecisionError(
        `${result.message} A fila e o detalhe estão sendo atualizados. Feche este diálogo para continuar.`,
      )
      setConflictNotice(
        `A solicitação #${dialogAction.request.id} já recebeu decisão e os dados exibidos foram atualizados.`,
      )
      setDetailReload((value) => value + 1)
      setReload((value) => value + 1)
      return
    }

    if (result.status === 400 && requiresReason) {
      setReasonTouched(true)
      setReasonServerError(result.message)
      reasonInputRef.current?.focus()
      return
    }

    setDecisionError(result.message)
  }

  function handleDialogExited() {
    if (lastExitFocusTarget.current === 'notice') {
      noticeRef.current?.focus()
      return
    }
    if (lastExitFocusTarget.current === 'conflict') {
      if (conflictNoticeRef.current) {
        conflictNoticeRef.current.focus()
      } else {
        detailsHeadingRef.current?.focus()
      }
    }
  }

  const columns: readonly DataTableColumn<RequestSummary>[] = [
    {
      key: 'requester',
      header: 'Solicitante e serviço',
      render: (request) => (
        <Stack spacing={0.25}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {request.requesterName}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {request.serviceName ?? 'A definir no agendamento'}
          </Typography>
        </Stack>
      ),
    },
    {
      key: 'scheduleRoute',
      header: 'Data e trajeto',
      render: (request) => (
        <Stack spacing={0.25}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {`${formatCalendarDate(request.requestedDate)} às ${request.requestedTime}`}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {`${request.origin} → ${request.destination}`}
          </Typography>
        </Stack>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (request) => (
        <StatusChip
          label={REQUEST_STATUS_LABELS[request.status]}
          tone={REQUEST_STATUS_TONES[request.status]}
        />
      ),
    },
  ]

  function renderSelectButton(request: RequestSummary, fullWidth = false) {
    const selected = selectedId === request.id
    return (
      <Button
        variant={selected ? 'contained' : 'outlined'}
        aria-pressed={selected}
        aria-label={selected ? `Solicitação selecionada ${request.id}` : `Ver detalhes da solicitação ${request.id}, de ${request.requesterName}`}
        onClick={() => selectRequest(request.id)}
        sx={{
          minHeight: 44,
          minWidth: 44,
          whiteSpace: 'nowrap',
          ...(fullWidth ? { width: '100%' } : {}),
        }}
      >
        {selected ? 'Selecionada' : 'Ver detalhes'}
      </Button>
    )
  }

  return (
    <Box sx={{ maxWidth: 1440, mx: 'auto', px: { xs: 2, sm: 3 }, pb: 4, minWidth: 0, ...accessibleControls }}>
      <PageHeader
        title="Análise de solicitações"
        description={canDecideActions
          ? 'Revise os dados antes de aprovar, devolver para correção ou recusar uma viagem.'
          : 'Consulta de supervisão dos pedidos pendentes.'}
      />

      {!allowed && (
        <StateFeedback
          kind="forbidden"
          title="Acesso restrito"
          description="Somente o perfil Gestor de Frota pode analisar solicitações de viagem."
        />
      )}

      {allowed && !canDecideActions && (
        <Alert severity="info" role="note" sx={{ mb: 2 }}>
          A consulta está disponível para manutenção e supervisão. Decisões operacionais são registradas pelo Gestor.
        </Alert>
      )}

      {allowed && (
        <>
          <Box component="form" onSubmit={applyFilters} noValidate>
            <FilterBar label="Filtros das solicitações pendentes">
              <FormField
                label="Data inicial"
                type="date"
                value={draftFilters.from}
                onChange={(value) => updateDraftField('from', value)}
                error={filterErrors.from}
                inputRef={fromInputRef}
                sx={{ flex: 1, minWidth: { xs: '100%', sm: 180 } }}
              />
              <FormField
                label="Data final"
                type="date"
                value={draftFilters.to}
                onChange={(value) => updateDraftField('to', value)}
                error={filterErrors.to}
                inputRef={toInputRef}
                sx={{ flex: 1, minWidth: { xs: '100%', sm: 180 } }}
              />
              <FormField
                label="Solicitante"
                value={draftFilters.requester}
                onChange={(value) => updateDraftField('requester', value)}
                sx={{ flex: 1, minWidth: { xs: '100%', sm: 200 } }}
              />
              <FormField
                label="Tipo de serviço"
                value={draftFilters.service}
                onChange={(value) => updateDraftField('service', value)}
                sx={{ flex: 1, minWidth: { xs: '100%', sm: 200 } }}
              />
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', minWidth: 0 }}>
                <Button type="submit" variant="contained" sx={{ minHeight: 44 }}>
                  Aplicar filtros
                </Button>
                <Button type="button" variant="outlined" onClick={clearFilters} sx={{ minHeight: 44 }}>
                  Limpar
                </Button>
              </Stack>
            </FilterBar>
          </Box>

          {notice && (
            <Alert
              ref={noticeRef}
              tabIndex={-1}
              severity="success"
              role="status"
              sx={{ mb: 2 }}
            >
              {notice}
            </Alert>
          )}

          {conflictNotice && (
            <Alert
              ref={conflictNoticeRef}
              tabIndex={-1}
              severity="warning"
              role="status"
              sx={{ mb: 2 }}
            >
              {conflictNotice}
            </Alert>
          )}

          {error && (
            <StateFeedback
              kind={notice || conflictNotice ? 'partial' : 'error'}
              title={
                notice
                  ? 'A decisão foi registrada, mas a lista pode estar desatualizada.'
                  : conflictNotice
                    ? 'A solicitação já foi decidida por outro gestor, mas a fila pode estar desatualizada.'
                    : 'Não foi possível carregar as solicitações pendentes.'
              }
              description={error}
              actionLabel="Tentar novamente"
              onAction={() => setReload((value) => value + 1)}
            />
          )}

          {!error && (
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr)',
                gap: 2.5,
                alignItems: 'start',
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                {isCompactView ? (
                  loading ? (
                    <StateFeedback kind="loading" title="Carregando solicitações pendentes..." />
                  ) : rows.length === 0 ? (
                    <StateFeedback
                      kind="empty"
                      title="Nenhuma solicitação pendente encontrada."
                      description={hasActiveFilters
                        ? 'Ajuste ou limpe os filtros para consultar outras pendências.'
                        : 'Ajuste os filtros ou volte mais tarde.'}
                      actionLabel={hasActiveFilters ? 'Limpar' : undefined}
                      onAction={hasActiveFilters ? clearFilters : undefined}
                      centered
                    />
                  ) : (
                    <Stack component="ul" spacing={1.5} aria-label="Solicitações pendentes" sx={{ listStyle: 'none', p: 0, m: 0 }}>
                      {rows.map((request) => (
                        <Box component="li" key={request.id}>
                          <EntityCard>
                            <EntityCard.Header title={`Solicitação #${request.id} · ${request.requesterName}`}>
                              <EntityCard.Status>
                                <StatusChip
                                  label={REQUEST_STATUS_LABELS[request.status]}
                                  tone={REQUEST_STATUS_TONES[request.status]}
                                />
                              </EntityCard.Status>
                            </EntityCard.Header>
                            <EntityCard.Body>
                              <Stack spacing={0.5}>
                                <Typography variant="body2">
                                  <strong>Serviço:</strong> {request.serviceName ?? 'A definir no agendamento'}
                                </Typography>
                                <Typography variant="body2">
                                  <strong>Data e horário:</strong>{' '}
                                  {`${formatCalendarDate(request.requestedDate)} às ${request.requestedTime}`}
                                </Typography>
                                <Typography variant="body2">
                                  <strong>Trajeto:</strong> {`${request.origin} → ${request.destination}`}
                                </Typography>
                              </Stack>
                            </EntityCard.Body>
                            <EntityCard.Actions>
                              {renderSelectButton(request, true)}
                            </EntityCard.Actions>
                          </EntityCard>
                        </Box>
                      ))}
                    </Stack>
                  )
                ) : (
                  <DataTable
                    caption="Solicitações pendentes"
                    columns={columns}
                    rows={rows}
                    rowKey={(request) => request.id}
                    busy={loading}
                    minWidth={0}
                    headerCellSx={{ whiteSpace: 'normal' }}
                    cellSx={{ overflowWrap: 'anywhere' }}
                    loadingContent={<StateFeedback kind="loading" title="Carregando solicitações pendentes..." />}
                    emptyContent={(
                      <StateFeedback
                        kind="empty"
                        title="Nenhuma solicitação pendente encontrada."
                        description="Ajuste os filtros ou volte mais tarde."
                        centered
                      />
                    )}
                    renderActions={(request) => renderSelectButton(request)}
                  />
                )}

                <TablePagination
                  component="div"
                  count={data?.total ?? 0}
                  page={page}
                  onPageChange={(_event, nextPage) => {
                    setSelectedId(null)
                    setConflictedRequestId(null)
                    setPage(nextPage)
                  }}
                  rowsPerPage={pageSize}
                  onRowsPerPageChange={(event) => {
                    setSelectedId(null)
                    setConflictedRequestId(null)
                    setPageSize(Number(event.target.value))
                    setPage(0)
                  }}
                  rowsPerPageOptions={PAGE_SIZE_OPTIONS}
                  labelRowsPerPage="Solicitações por página:"
                  labelDisplayedRows={formatPaginationRowsLabel}
                  getItemAriaLabel={getPaginationItemAriaLabel}
                  slotProps={{
                    actions: {
                      previousButton: {
                        title: 'Página anterior',
                        sx: { minWidth: 44, minHeight: 44 },
                      },
                      nextButton: {
                        title: 'Próxima página',
                        sx: { minWidth: 44, minHeight: 44 },
                      },
                    },
                    select: {
                      'aria-label': 'Solicitações por página',
                    },
                  }}
                  sx={{
                    '& .MuiTablePagination-toolbar': {
                      flexWrap: 'wrap',
                      gap: 1,
                      px: 1,
                    },
                  }}
                />
              </Box>

              <Dialog open={selectedId !== null && dialogAction === null} onClose={() => setSelectedId(null)} fullWidth maxWidth="md" aria-labelledby="analysis-detail-title">
                <DialogTitle id="analysis-detail-title">Detalhes da solicitação #{selectedId}</DialogTitle>
                <DialogContent dividers><Stack ref={detailsSectionRef} spacing={2} sx={{ minWidth: 0 }}>
                <RequestAnalysisDetails
                  selectedId={selectedId}
                  detail={currentDetail}
                  loading={detailLoading}
                  error={detailError}
                  onRetry={() => setDetailReload((value) => value + 1)}
                  headingRef={detailsHeadingRef}
                />

                {canDecideActions && selectedId && (
                  <Stack spacing={1}>
                    {detailError && (
                      <Typography variant="body2" color="text.secondary">
                        Carregue o detalhe vigente da solicitação para habilitar a decisão.
                      </Typography>
                    )}
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ flexWrap: 'wrap' }}>
                      {canSchedule && <Button
                        variant="contained"
                        color="success"
                        disabled={!currentDetail || (!canDecide && currentDetail.status !== 'APPROVED')}
                        onClick={() => currentDetail && onSchedule?.(currentDetail.id)}
                        sx={{ minHeight: 44, flex: 1 }}
                      >
                        Aprovar e agendar
                      </Button>}
                      {canReturn && <Button
                        variant="outlined"
                        disabled={!canDecide}
                        onClick={() => {
                          if (currentDetail && canDecide) openDecision(currentDetail, 'return')
                        }}
                        sx={{ minHeight: 44, flex: 1 }}
                      >
                        Devolver para correção
                      </Button>}
                      {canReject && <Button
                        variant="outlined"
                        color="error"
                        disabled={!canDecide}
                        onClick={() => {
                          if (currentDetail && canDecide) openDecision(currentDetail, 'reject')
                        }}
                        sx={{ minHeight: 44, flex: 1 }}
                      >
                        Recusar definitivamente
                      </Button>}
                    </Stack>
                  </Stack>
                )}
              </Stack></DialogContent>
                <DialogActions><Button onClick={() => setSelectedId(null)}>Fechar</Button></DialogActions>
              </Dialog>
            </Box>
          )}

          <ConfirmDialog
            sx={accessibleControls}
            open={dialogAction !== null}
            title={dialogAction?.decision === 'reject' ? 'Recusar definitivamente' : 'Devolver para correção'}
            description={dialogAction?.decision === 'reject' ? 'Informe a justificativa da recusa definitiva.' : 'Informe o que o solicitante precisa corrigir.'}
            cancelLabel={decisionConflict ? 'Fechar' : 'Cancelar'}
            confirmLabel={dialogAction?.decision === 'reject' ? 'Recusar definitivamente' : 'Devolver para correção'}
            danger={dialogAction?.decision === 'reject'}
            loading={decisionBusy}
            confirmDisabled={
              decisionConflict
              || (requiresReason && reason.trim().length === 0)
            }
            onConfirm={() => {
              void submitDecision()
            }}
            onCancel={() => {
              if (!decisionBusy) setDialogAction(null)
            }}
            onEntered={() => {
              if (requiresReason) {
                reasonInputRef.current?.focus()
              }
            }}
            onExited={handleDialogExited}
          >
            {requiresReason && (
              <FormField
                label={dialogAction?.decision === 'return' ? 'Observação para correção' : 'Justificativa da recusa definitiva'}
                value={reason}
                onChange={handleReasonChange}
                error={activeReasonError}
                required
                disabled={decisionBusy || decisionConflict}
                multiline
                minRows={3}
                maxLength={500}
                inputRef={reasonInputRef}
                sx={{ mt: 2 }}
              />
            )}
            {decisionError && (
              <Typography role="alert" color="error" sx={{ mt: 1 }}>
                {decisionError}
              </Typography>
            )}
          </ConfirmDialog>
        </>
      )}
    </Box>
  )
}
