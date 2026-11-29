import type { NotificationsRepository } from '../repositories/notifications.repository'
import type { ManagerNotificationFeed } from '../types/notification.types'

const ID_PATTERN = /^[1-9]\d*$/

export class NotificationsServiceError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message)
    this.name = 'NotificationsServiceError'
  }
}

export class NotificationsService {
  /** Orquestra as consultas de avisos sem expor dados de outros usuários. */
  constructor(private readonly repository: NotificationsRepository) {}

  /** Retorna os avisos gerados para a conta do Gestor autenticado. */
  list(userId: string): Promise<ManagerNotificationFeed> {
    if (!ID_PATTERN.test(userId)) throw new NotificationsServiceError(401, 'Usuário autenticado inválido.')
    return this.repository.listForManager(userId)
  }

  /** Confirma a leitura de um aviso dentro do escopo da conta autenticada. */
  async markRead(id: string, userId: string): Promise<void> {
    if (!ID_PATTERN.test(id) || !ID_PATTERN.test(userId)) throw new NotificationsServiceError(400, 'Identificador de notificação inválido.')
    const updated = await this.repository.markRead(id, userId)
    if (!updated) throw new NotificationsServiceError(404, 'Notificação não encontrada ou já lida.')
  }

  /** Confirma a leitura de todos os avisos dentro do escopo da conta autenticada. */
  markAllRead(userId: string): Promise<number> {
    if (!ID_PATTERN.test(userId)) throw new NotificationsServiceError(401, 'Usuário autenticado inválido.')
    return this.repository.markAllRead(userId)
  }
}
