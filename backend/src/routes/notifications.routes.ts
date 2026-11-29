import { Router } from 'express'
import { createNotificationsController } from '../controllers/notifications.controller'
import { createAuthMiddleware, createCurrentUserMiddleware } from '../middlewares/auth.middleware'
import { authorizePermissions } from '../middlewares/rbac.middleware'
import type { NotificationsService } from '../services/notifications.service'
import type { JwtConfig } from '../types/auth'
import type { UsersRepositoryContract } from '../repositories/users.repository'

export function createNotificationsRouter(service: NotificationsService, jwtConfig: JwtConfig, users: Pick<UsersRepositoryContract, 'findById'>): Router {
  const router = Router()
  const controller = createNotificationsController(service)
  router.use(createAuthMiddleware(jwtConfig.secret), createCurrentUserMiddleware(users), authorizePermissions('requests:approve-and-schedule'))
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next() })
  router.get('/', controller.list)
  router.patch('/:id/read', controller.markRead)
  router.post('/read-all', controller.markAllRead)
  return router
}
