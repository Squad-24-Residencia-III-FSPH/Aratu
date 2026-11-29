import type { ApiRequest } from '../api/client'

export interface ManagerNotification {
  id: string
  kind: string
  title: string
  message: string
  href: string
  entityId: string | null
  createdAt: string
  readAt: string | null
}

export interface ManagerNotificationFeed {
  items: ManagerNotification[]
  unreadCount: number
  unreadByHref: Record<string, number>
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseFeed(value: unknown): ManagerNotificationFeed {
  if (!record(value) || !Array.isArray(value.items) || typeof value.unreadCount !== 'number' || !record(value.unreadByHref)) {
    throw new Error('Resposta inválida da central de notificações.')
  }
  const items = value.items.map(item => {
    if (!record(item) || typeof item.id !== 'string' || typeof item.kind !== 'string'
      || typeof item.title !== 'string' || typeof item.message !== 'string' || typeof item.href !== 'string'
      || typeof item.createdAt !== 'string' || !(item.entityId === null || typeof item.entityId === 'string')
      || !(item.readAt === null || typeof item.readAt === 'string')) throw new Error('Resposta inválida da central de notificações.')
    return item as unknown as ManagerNotification
  })
  const unreadByHref: Record<string, number> = {}
  for (const [href, count] of Object.entries(value.unreadByHref)) {
    if (typeof count !== 'number' || count < 0) throw new Error('Resposta inválida da central de notificações.')
    unreadByHref[href] = count
  }
  return { items, unreadCount: value.unreadCount, unreadByHref }
}

async function responseError(response: Response, fallback: string): Promise<Error> {
  const body: unknown = await response.json().catch(() => null)
  return new Error(record(body) && typeof body.erro === 'string' ? body.erro : fallback)
}

export async function getManagerNotifications(api: ApiRequest): Promise<ManagerNotificationFeed> {
  const response = await api('/notifications')
  if (!response.ok) throw await responseError(response, 'Não foi possível carregar as notificações.')
  return parseFeed(await response.json())
}

export async function markManagerNotificationRead(api: ApiRequest, id: string): Promise<void> {
  const response = await api(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' })
  if (!response.ok) throw await responseError(response, 'Não foi possível atualizar a notificação.')
}

export async function markAllManagerNotificationsRead(api: ApiRequest): Promise<void> {
  const response = await api('/notifications/read-all', { method: 'POST' })
  if (!response.ok) throw await responseError(response, 'Não foi possível atualizar as notificações.')
}
