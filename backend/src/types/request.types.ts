import type { UserRole } from './auth'

/**
 * Situações canônicas de uma solicitação de transporte institucional.
 *
 * Os valores espelham a constraint `trip_requests_status_valid` de
 * `trip.requests` e são traduzidos para português apenas na interface.
 */
export const REQUEST_STATUSES = [
  'PENDING',
  'RETURNED',
  'APPROVED',
  'REJECTED',
  'SCHEDULED',
  'CANCELED',
] as const

/** Situação vigente de uma solicitação de transporte. */
export type RequestStatus = typeof REQUEST_STATUSES[number]

/** Situação atribuída no momento em que o Solicitante abre a requisição. */
export const INITIAL_REQUEST_STATUS: RequestStatus = 'PENDING'

/** Campos recebidos do corpo HTTP antes da validação de domínio. */
export interface CreateRequestBody {
  requestedDate?: unknown
  requestedTime?: unknown
  origin?: unknown
  destination?: unknown
  purpose?: unknown
  serviceId?: unknown
  passengers?: unknown
  specialRequirements?: unknown
  notes?: unknown
}

/** Campos recebidos no reenvio versionado de solicitação devolvida para correção. */
export interface ResubmitRequestBody extends CreateRequestBody {
  expectedRevision?: unknown
  reason?: unknown
}

/** Dados normalizados da solicitação, prontos para persistência. */
export interface CreateRequestInput {
  requestedDate: string
  requestedTime: string
  origin: string
  destination: string
  purpose: string
  serviceId: string | null
  passengers: number
  specialRequirements: string | null
  notes: string | null
}

/** Dados normalizados para reenvio versionado da solicitação. */
export interface ResubmitRequestInput extends CreateRequestInput {
  expectedRevision: number
  reason: string
}

/** Ator autenticado preservado no contexto histórico da solicitação. */
export interface RequestActorSnapshot {
  id: string
  name: string
  email: string
  role: UserRole
  sector?: string | null
  sectorId?: string | null
}

/** Serviço ativo copiado para o contexto vigente no momento da solicitação. */
export interface RequestServiceSnapshot {
  id: string
  name: string
  requiresTriage: boolean
  requiresWeight: boolean
  requiresIdentification: boolean
}

/** Solicitação persistida e projetada para o service de domínio. */
export interface TripRequest {
  id: string
  requesterId: string
  serviceId: string | null
  requestedDate: string
  requestedTime: string
  origin: string
  destination: string
  purpose: string
  passengers: number
  specialRequirements: string | null
  notes: string | null
  status: RequestStatus
  revision: number
  requesterSector: string | null
  requesterSnapshot: RequestActorSnapshot
  serviceSnapshot: RequestServiceSnapshot | null
}

/** Evento imutável registrado na trilha da solicitação. */
export interface CreateRequestEventInput {
  requestId: string
  eventType?: 'CREATED' | 'RESUBMITTED'
  reportedBy: string
  registeredBy: string
  actorSnapshot: RequestActorSnapshot
  reason: string
  beforeState?: TripRequest | null
  afterState: TripRequest
}

/** Evento histórico resumido retornado no detalhe da solicitação. */
export interface RequestEventSummary {
  id: string
  eventType: string
  occurredAt: string
  reportedBy: string
  reason: string
}

/** Resultado retornado após reenvio versionado da solicitação. */
export interface ResubmitRequestResult {
  id: string
  status: RequestStatus
  revision: number
}

/** Evento imutável que preserva os estados anterior e posterior de uma retificação. */
export interface CreateRequestLifecycleEventInput extends CreateRequestEventInput {
  eventType: 'RESUBMITTED'
  beforeState: TripRequest
}

/** Estado persistido da solicitação usado para bloquear e versionar reenvios. */
export interface RequestVersionState extends TripRequest {}

/** Filtros aceitos pela consulta paginada de solicitações. */
export interface RequestListFilters {
  /** Situação desejada; quando ausente, todas são consideradas. */
  status?: RequestStatus
  /** Situações combinadas para filas que também atendem registros legados. */
  statuses?: RequestStatus[]
  /** Data inicial inclusiva no formato `YYYY-MM-DD`. */
  from?: string
  /** Data final inclusiva no formato `YYYY-MM-DD`. */
  to?: string
  /** Trecho do nome da pessoa solicitante. */
  requester?: string
  /** Trecho do nome do tipo de serviço. */
  service?: string
  /** Página solicitada, iniciando em 1. */
  page?: number
  /** Quantidade de registros por página, entre 1 e 100. */
  pageSize?: number
}

/** Dados do usuário autenticado usados para aplicar o escopo de consulta. */
export interface RequestActor {
  /** Identificador do usuário logado (`auth.users.id`). */
  id: string
  /** Perfil RBAC vigente na sessão. */
  role: UserRole
  /** Grants carregados pelo middleware para aplicar o mesmo escopo dentro do domínio. */
  permissions?: readonly string[]
}

/** Resumo de uma solicitação exibido na listagem. */
export interface RequestSummary {
  id: string
  requesterId: string
  requesterName: string
  serviceId: string | null
  serviceName: string | null
  requestedDate: string
  requestedTime: string
  origin: string
  destination: string
  purpose: string
  passengers: number
  specialRequirements: string | null
  notes: string | null
  status: RequestStatus
  revision: number
  createdAt: string
  updatedAt: string
}

/** Dados da viagem vinculada a uma solicitação agendada. */
export interface RequestTrip {
  id: string
  status: string
  scheduledStart: string
  scheduledEnd: string
  vehicle: {
    id: string
    licensePlate: string
    /** Marca pode ser desconhecida no cadastro do veículo (coluna anulável). */
    brand: string | null
    /** Modelo pode ser desconhecido no cadastro do veículo (coluna anulável). */
    model: string | null
  }
  driver: {
    id: string
    name: string
  }
}

/** Detalhe completo de uma solicitação, incluindo setor histórico, decisão, revisão, eventos e viagem. */
export interface RequestDetail extends RequestSummary {
  requesterSector: string | null
  decidedBy: string | null
  decidedByName: string | null
  decidedAt: string | null
  decisionReason: string | null
  events?: RequestEventSummary[]
  trip: RequestTrip | null
}

/** Evento histórico imutável da solicitação. */
export interface RequestHistoryItem {
  id: string
  eventType: string
  occurredAt: string
  registeredAt: string
  reportedBy: string
  registeredBy: string
  actorSnapshot: RequestActorSnapshot
  reason: string
  beforeState: Record<string, unknown> | null
  afterState: Record<string, unknown>
}

/** Página de eventos históricos em ordem cronológica de ocorrência. */
export interface PaginatedRequestHistory {
  items: RequestHistoryItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

/** Resultado paginado da consulta de solicitações. */
export interface PaginatedRequests {
  requests: RequestSummary[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

/** Erro de domínio convertido pelo controller em resposta HTTP. */
export class RequestServiceError extends Error {
  readonly statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.name = 'RequestServiceError'
    this.statusCode = statusCode
  }
}
