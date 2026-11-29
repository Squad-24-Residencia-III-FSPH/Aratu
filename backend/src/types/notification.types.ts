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
