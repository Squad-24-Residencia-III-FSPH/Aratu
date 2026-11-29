import type { NextFunction, Request, Response } from 'express'
import type { NotificationsService } from '../services/notifications.service'
import { NotificationsServiceError } from '../services/notifications.service'

function actorId(request: Request, response: Response): string | null {
  if (request.usuario?.id) return request.usuario.id
  response.status(401).json({ erro: 'Autenticação necessária.' })
  return null
}

function fail(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof NotificationsServiceError) {
    response.status(error.statusCode).json({ erro: error.message })
    return
  }
  next(error)
}

export function createNotificationsController(service: NotificationsService) {
  return {
    list: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const userId = actorId(req, res)
      if (!userId) return
      try { res.json(await service.list(userId)) } catch (error) { fail(error, res, next) }
    },
    markRead: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const userId = actorId(req, res)
      if (!userId) return
      try { await service.markRead(String(req.params.id), userId); res.status(204).end() } catch (error) { fail(error, res, next) }
    },
    markAllRead: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const userId = actorId(req, res)
      if (!userId) return
      try { res.json({ updated: await service.markAllRead(userId) }) } catch (error) { fail(error, res, next) }
    },
  }
}
