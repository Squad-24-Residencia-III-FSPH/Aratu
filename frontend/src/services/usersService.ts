import type { ApiRequest } from '../api/client'
import type {
  CreateUserInput,
  ManagedUser,
  SectorOption,
  UpdateUserInput,
  UserListQuery,
  UsersPage,
} from '../users/userTypes'

/** Erro HTTP retornado pelas operações administrativas de usuários. */
export class UserRequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'UserRequestError'
    this.status = status
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorMessage(value: unknown, fallback: string): string {
  if (isRecord(value) && typeof value.erro === 'string' && value.erro.trim()) {
    return value.erro
  }
  return fallback
}

function parseUser(value: unknown): ManagedUser {
  if (!isRecord(value)) throw new Error('A resposta de usuários da API está em um formato inválido.')
  if (
    typeof value.id !== 'string' || !value.id.trim()
    || typeof value.name !== 'string'
    || typeof value.email !== 'string'
    || typeof value.roleId !== 'string' || !value.roleId.trim()
    || typeof value.role !== 'string' || !value.role.trim()
    || typeof value.active !== 'boolean'
    || typeof value.revision !== 'number' || !Number.isInteger(value.revision)
  ) {
    throw new Error('A resposta de usuários da API está em um formato inválido.')
  }
  return {
    id: value.id,
    name: value.name,
    email: value.email,
    roleId: value.roleId,
    role: value.role,
    ...(value.sectorId === null || typeof value.sectorId === 'string' ? { sectorId: value.sectorId } : {}),
    ...(typeof value.roleDisplayName === 'string' ? { roleDisplayName: value.roleDisplayName } : {}),
    active: value.active,
    revision: value.revision,
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : '',
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
  }
}

function parseUsersPage(value: unknown): UsersPage {
  if (
    !isRecord(value)
    || !Array.isArray(value.users)
    || typeof value.total !== 'number' || !Number.isInteger(value.total)
    || typeof value.page !== 'number' || !Number.isInteger(value.page)
    || typeof value.pageSize !== 'number' || !Number.isInteger(value.pageSize)
    || typeof value.totalPages !== 'number' || !Number.isInteger(value.totalPages)
  ) {
    throw new Error('A resposta de usuários da API está em um formato inválido.')
  }
  return {
    users: value.users.map(parseUser),
    total: value.total,
    page: value.page,
    pageSize: value.pageSize,
    totalPages: value.totalPages,
  }
}

function parseSectorOption(value: unknown): SectorOption {
  if (!isRecord(value) || typeof value.id !== 'string' || !/^[1-9]\d*$/.test(value.id)
      || typeof value.code !== 'string' || typeof value.name !== 'string') {
    throw new Error('A resposta do catálogo de setores está em um formato inválido.')
  }
  return { id: value.id, code: value.code, name: value.name }
}

/** Consulta o catálogo que alimenta o vínculo institucional da conta. */
export async function listUserSectors(api: ApiRequest, signal?: AbortSignal): Promise<SectorOption[]> {
  const response = await api('/users/sectors', signal ? { signal } : undefined)
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new UserRequestError(response.status, errorMessage(body, 'Não foi possível consultar os setores.'))
  if (!Array.isArray(body)) throw new Error('A resposta do catálogo de setores está em um formato inválido.')
  return body.map(parseSectorOption)
}

/** Cadastra um setor institucional e retorna o identificador para vinculação. */
export async function createUserSector(api: ApiRequest, input: Pick<SectorOption, 'code' | 'name'>): Promise<SectorOption> {
  const response = await api('/users/sectors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new UserRequestError(response.status, errorMessage(body, 'Não foi possível cadastrar o setor.'))
  return parseSectorOption(body)
}

/** Constrói a query string da listagem, omitindo filtros vazios. */
export function buildUsersQuery(query: UserListQuery): string {
  const params = new URLSearchParams()
  if (query.name?.trim()) params.set('nome', query.name.trim())
  if (query.role) params.set('perfil', query.role)
  if (query.active !== undefined) params.set('ativo', String(query.active))
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize))
  const serialized = params.toString()
  return serialized ? `?${serialized}` : ''
}

/** Lista usuários aplicando filtros e paginação. */
export async function listUsers(api: ApiRequest, query: UserListQuery = {}): Promise<UsersPage> {
  const response = await api(`/users${buildUsersQuery(query)}`)
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw new UserRequestError(
      response.status,
      errorMessage(body, 'Não foi possível carregar os usuários.'),
    )
  }
  return parseUsersPage(body)
}

/** Consulta um usuário específico pelo identificador para conferência ou retomada de revisão. */
export async function getUserById(api: ApiRequest, id: string): Promise<ManagedUser> {
  const response = await api(`/users/${encodeURIComponent(id)}`)
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw new UserRequestError(
      response.status,
      errorMessage(body, 'Não foi possível consultar o usuário.'),
    )
  }
  return parseUser(body)
}

/** Cadastra uma conta e retorna o usuário persistido. */
export async function createUser(api: ApiRequest, input: CreateUserInput): Promise<ManagedUser> {
  const response = await api('/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw new UserRequestError(
      response.status,
      errorMessage(body, 'Não foi possível cadastrar o usuário.'),
    )
  }
  return parseUser(body)
}

/** Edita uma conta existente sob controle de revisão. */
export async function updateUser(
  api: ApiRequest,
  id: string,
  input: UpdateUserInput,
): Promise<ManagedUser> {
  const response = await api(`/users/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw new UserRequestError(
      response.status,
      errorMessage(body, 'Não foi possível atualizar o usuário.'),
    )
  }
  return parseUser(body)
}

async function changeStatus(
  api: ApiRequest,
  id: string,
  action: 'activate' | 'deactivate',
): Promise<ManagedUser> {
  const response = await api(`/users/${encodeURIComponent(id)}/${action}`, { method: 'PATCH' })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw new UserRequestError(
      response.status,
      errorMessage(body, 'Não foi possível alterar a situação do usuário.'),
    )
  }
  return parseUser(body)
}

/** Inativa uma conta sem exclusão física. */
export function deactivateUser(api: ApiRequest, id: string): Promise<ManagedUser> {
  return changeStatus(api, id, 'deactivate')
}

/** Reativa uma conta previamente inativada. */
export function activateUser(api: ApiRequest, id: string): Promise<ManagedUser> {
  return changeStatus(api, id, 'activate')
}
