import { useCallback, useEffect, useState } from 'react'
import type { ApiRequest } from '../api/client'
import {
  getManagerNotifications, markAllManagerNotificationsRead, markManagerNotificationRead,
} from '../services/managerNotificationService'
import type { ManagerNotification, ManagerNotificationFeed } from '../services/managerNotificationService'

const EMPTY_FEED: ManagerNotificationFeed = { items: [], unreadCount: 0, unreadByHref: {} }

export function useManagerNotifications(api: ApiRequest, enabled: boolean) {
  const [feed, setFeed] = useState(EMPTY_FEED)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    if (!enabled) return
    try { setFeed(await getManagerNotifications(api)); setError('') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar as notificações.') }
  }, [api, enabled])

  useEffect(() => {
    if (!enabled) { setFeed(EMPTY_FEED); return }
    void refresh()
    const timer = window.setInterval(() => { void refresh() }, 20_000)
    return () => window.clearInterval(timer)
  }, [enabled, refresh])

  const markRead = useCallback(async (item: ManagerNotification) => {
    setFeed(current => ({ ...current, items: current.items.map(entry => entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry), unreadCount: Math.max(0, current.unreadCount - (item.readAt ? 0 : 1)), unreadByHref: { ...current.unreadByHref, [item.href]: Math.max(0, (current.unreadByHref[item.href] ?? 0) - (item.readAt ? 0 : 1)) } }))
    try { await markManagerNotificationRead(api, item.id) }
    catch { await refresh() }
  }, [api, refresh])

  const markAllRead = useCallback(async () => {
    setFeed(current => ({ ...current, items: current.items.map(item => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })), unreadCount: 0, unreadByHref: {} }))
    try { await markAllManagerNotificationsRead(api) }
    catch { await refresh() }
  }, [api, refresh])

  return { ...feed, error, refresh, markRead, markAllRead }
}
