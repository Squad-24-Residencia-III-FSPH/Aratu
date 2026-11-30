/** Conta de usuário retornada pela API administrativa, sem credenciais. */
export interface ManagedUser {
  id: string
  name: string
  email: string
  roleId: string
  role: string
  roleDisplayName?: string
  sectorId?: string | null
  active: boolean
  revision: number
  createdAt: string
  updatedAt: string
}

/** Setor disponível para vínculo no cadastro de usuários. */
export interface SectorOption {
  id: string
  code: string
  name: string
}

/** Página de usuários com metadados de paginação. */
export interface UsersPage {
  users: ManagedUser[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

/** Filtros aceitos pela listagem administrativa. */
export interface UserListQuery {
  name?: string
  role?: string
  active?: boolean
  page?: number
  pageSize?: number
}

/** Corpo enviado ao cadastrar uma conta. */
export interface CreateUserInput {
  name: string
  email: string
  roleId: string
  sectorId?: string | null
  password: string
  active: boolean
}

/** Corpo enviado ao editar uma conta sob controle de revisão. */
export interface UpdateUserInput {
  name: string
  email: string
  roleId: string
  sectorId?: string | null
  revision: number
}
