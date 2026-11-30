/** Categorias de CNH aceitas pela API de motoristas (espelha o CHECK de `fleet.drivers`). */
export const CNH_CATEGORIES = ['A', 'B', 'C', 'D', 'E', 'AB', 'AC', 'AD', 'AE'] as const
export type CnhCategory = typeof CNH_CATEGORIES[number]

/** Situações vigentes de um motorista: ativo, afastado ou inativo. */
export const DRIVER_STATUSES = ['ACTIVE', 'AWAY', 'INACTIVE'] as const
export type DriverStatus = typeof DRIVER_STATUSES[number]

/** Tipos de eventos imutáveis da linha do tempo do motorista (`fleet.driver_events`). */
export type DriverEventType = 'CREATED' | 'UPDATED' | 'STATUS_CHANGED'

/** Operações de auditoria associadas às mutações de motorista. */
export const DRIVER_AUDIT_OPERATIONS = {
  create: 'CREATE',
  edit: 'UPDATE',
  statusChange: 'STATUS_CHANGE',
} as const

/** Estado atual de um motorista; `cnhExpiresAt` é a data de validade no formato `YYYY-MM-DD`. */
export interface Driver {
  id: string
  name: string
  cpf: string
  cnhNumber: string
  cnhCategory: CnhCategory
  cnhExpiresAt: string
  phone: string | null
  status: DriverStatus
  userId: string | null
  revision: number
  createdAt: Date
  updatedAt: Date
}

/** Projeção sanitizada de evento histórico do motorista (sem snapshots de CPF/CNH). */
export interface DriverHistoryEvent {
  id: string
  eventType: DriverEventType
  occurredAt: Date
  reportedBy: string
  reason: string
  actorName: string | null
  actorRole: string | null
}

/** Detalhe do motorista enriquecido com sua linha do tempo operacional sanitizada. */
export interface DriverDetails extends Driver {
  events?: DriverHistoryEvent[]
}

/** Permissões exigidas para consultar a trilha de um motorista. */
export const DRIVER_HISTORY_PERMISSIONS = ['audit:history:read', 'drivers:history:read', 'drivers:read'] as const

/** Projeção mínima de conta `MOTORISTA` ativa e elegível para vínculo operacional. */
export interface EligibleDriverAccount {
  id: string
  name: string
  email: string
}

/** Origem e justificativa obrigatórias em toda mutação registrada no histórico. */
export interface DriverChangeMetadata {
  reportedBy: string
  reason: string
}

/** Campos editáveis do cadastro de motorista. */
export interface DriverAttributes {
  name: string
  cpf: string
  cnhNumber: string
  cnhCategory: CnhCategory
  cnhExpiresAt: string
  phone?: string | null
  userId?: string | null
}

/** Entrada para cadastro; a situação inicial é opcional e o padrão é `ACTIVE`. */
export interface CreateDriverInput extends DriverAttributes, DriverChangeMetadata {
  status?: DriverStatus
}

/** Entrada para edição completa protegida por revisão otimista. */
export interface UpdateDriverInput extends DriverAttributes, DriverChangeMetadata {
  expectedRevision: number
}

/** Entrada para alteração de situação protegida por revisão otimista. */
export interface ChangeDriverStatusInput extends DriverChangeMetadata {
  status: DriverStatus
  expectedRevision: number
}

/** Filtros opcionais aceitos pela listagem de motoristas. */
export interface DriverFilters {
  name?: string
  status?: DriverStatus
  cnhCategory?: CnhCategory
  search?: string
  view?: ActivityView
  page?: number
  pageSize?: number
}

export type DriverListResult = Driver[] | PaginatedResult<Driver>

/** Atributos já validados e normalizados, prontos para persistência. */
export interface NormalizedDriverAttributes {
  name: string
  cpf: string
  cnhNumber: string
  cnhCategory: CnhCategory
  cnhExpiresAt: string
  phone: string | null
  userId: string | null
}

/** Conta de usuário candidata ao vínculo com o motorista. */
export interface DriverUserAccount {
  id: string
  active: boolean
  canExecuteTrips: boolean
}

/** Snapshot público do ator autenticado preservado no histórico. */
export interface DriverActorSnapshot {
  id: string
  name: string
  email: string
  role: string
}

/** Evento append-only da história de um motorista (`fleet.driver_events`). */
export interface CreateDriverEventInput {
  driverId: string
  eventType: DriverEventType
  reportedBy: string
  registeredBy: string
  actorSnapshot: DriverActorSnapshot
  reason: string
  beforeState: Driver | null
  afterState: Driver
}

/** Resultado discriminado de uma alteração concorrente protegida por revision. */
export type DriverMutationResult =
  | { kind: 'updated'; driver: Driver }
  | { kind: 'not-found' }
  | { kind: 'revision-conflict' }

/** Erro de domínio convertido pela camada HTTP em resposta REST apropriada. */
export class DriverServiceError extends Error {
  readonly statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.name = 'DriverServiceError'
    this.statusCode = statusCode
  }
}
import type { ActivityView, PaginatedResult } from './pagination.types'
