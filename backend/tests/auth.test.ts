import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import type { AddressInfo } from 'node:net'
import jwt = require('jsonwebtoken')
import express from 'express'
import { createApp } from '../src/app'
import { createAuthMiddleware, createCurrentUserMiddleware } from '../src/middlewares/auth.middleware'
import { authorizeRoles } from '../src/middlewares/rbac.middleware'
import type { User } from '../src/types/auth'
import type { RoleRepositoryContract } from '../src/repositories/roles.repository'
import type { CurrentUserAuthorizationContext, Role, UserForLogin } from '../src/types/auth'
import type { UsersRepositoryContract } from '../src/repositories/users.repository'
import { LEGACY_ROLE_PERMISSIONS } from '../src/types/permission.types'
import { AuthService } from '../src/services/auth.service'
import { comparePassword, hashPassword } from '../src/services/password.service'
import { loadJwtConfig } from '../src/services/jwt-config.service'

const password = 'senha-ficticia-para-testes'
const jwtConfig = { secret: 'chave-ficticia-de-teste-com-tamanho-suficiente', expiresInSeconds: 28_800 }
let passwordHash: string

test('conta atual: ausência, inativação, id inválido, perfil vigente e falha de consulta', async () => {
  const account: User = { id: '1', name: 'Gestor Fictício QA', email: 'gestor@example.test', roleId: '2',
    role: 'GESTOR', active: true, revision: 1, createdAt: new Date(), updatedAt: new Date() }
  const cases: { id: string; account: User | null; status: number; fail?: boolean; queried?: boolean; tokenRole?: 'GESTOR' | 'SOLICITANTE' }[] = [
    { id: '1', account: null, status: 401 },
    { id: '1', account: { ...account, active: false }, status: 401 },
    { id: '0', account, status: 401, queried: false },
    { id: '9223372036854775808', account, status: 401, queried: false },
    { id: '1', account: { ...account, role: 'SOLICITANTE' }, status: 403 },
    { id: '1', account, status: 200, tokenRole: 'SOLICITANTE' },
    { id: '1', account, status: 500, fail: true },
  ]
  for (const scenario of cases) {
    let calls = 0
    let handlerCalls = 0
    const app = express()
    app.get('/protected', createAuthMiddleware(jwtConfig.secret), createCurrentUserMiddleware({ async findById(id) {
      calls++
      assert.equal(id, scenario.id)
      if (scenario.fail) throw new Error('Falha fictícia restrita à consulta de conta')
      return scenario.account
    } }), authorizeRoles(['GESTOR', 'ADMINISTRADOR']), (req, res) => {
      handlerCalls++
      res.json(req.usuario)
    })
    app.use((_error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(500).json({ erro: 'Erro interno do servidor.' })
    })
    const server = app.listen(0, '127.0.0.1')
    try {
      await new Promise<void>(resolve => server.once('listening', resolve))
      const token = jwt.sign({ id: scenario.id, perfil: scenario.tokenRole ?? 'GESTOR' }, jwtConfig.secret)
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/protected`, { headers: { Authorization: `Bearer ${token}` } })
      assert.equal(response.status, scenario.status)
      assert.equal(calls, scenario.queried === false ? 0 : 1)
      assert.equal(handlerCalls, scenario.status === 200 ? 1 : 0)
      const body: unknown = await response.json()
      if (scenario.status === 200) assert.deepEqual(body, {
        id: '1', perfil: 'GESTOR', roleId: '2', permissions: LEGACY_ROLE_PERMISSIONS.GESTOR,
      })
      else assert.doesNotMatch(JSON.stringify(body), /Falha fictícia|stack|example\.test/)
    } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) }
  }
})

before(async () => {
  passwordHash = await hashPassword(password)
})

test('bcrypt cria hash e diferencia a senha correta de uma incorreta', async () => {
  assert.notEqual(passwordHash, password)
  assert.equal(await comparePassword(password, passwordHash), true)
  assert.equal(await comparePassword('senha-incorreta', passwordHash), false)
})

test('hash de senha vazia não é criado e hash ausente não autentica', async () => {
  await assert.rejects(hashPassword(''), /senha não pode estar vazia/)
  assert.equal(await comparePassword(password, ''), false)
  await assert.rejects(hashPassword('á'.repeat(37)), /limite suportado pelo bcrypt/)
  assert.equal(await comparePassword('á'.repeat(37), passwordHash), false)
})

test('configuração JWT exige segredo e usa oito horas por padrão', () => {
  assert.throws(() => loadJwtConfig({}), /JWT_SECRET é obrigatória/)
  assert.deepEqual(loadJwtConfig({ JWT_SECRET: 'chave-ficticia' }), {
    secret: 'chave-ficticia',
    expiresInSeconds: 28_800,
  })
  assert.equal(loadJwtConfig({ JWT_SECRET: 'x', JWT_EXPIRES_IN: '15m' }).expiresInSeconds, 900)
  assert.throws(
    () => loadJwtConfig({ JWT_SECRET: 'x', JWT_EXPIRES_IN: '0 hours' }),
    /JWT_EXPIRES_IN/,
  )
})

function user(overrides: Partial<UserForLogin> = {}): UserForLogin {
  return {
    id: '1',
    name: 'Usuária Fictícia',
    email: 'motorista@example.test',
    password_hash: passwordHash,
    roleId: '4',
    role: 'MOTORISTA',
    profileActive: true,
    displayName: 'Motorista',
    is_active: true,
    ...overrides,
  }
}

test('login normaliza e-mail, valida bcrypt e emite JWT com somente o id', async () => {
  let queriedEmail = ''
  const service = new AuthService({
    findByEmail: async (email) => {
      queriedEmail = email
      return user()
    },
  }, jwtConfig)

  const result = await service.login('  MOTORISTA@EXAMPLE.TEST ', password)
  assert.equal(queriedEmail, 'motorista@example.test')
  assert.equal(result.kind, 'authenticated')
  if (result.kind !== 'authenticated') return

  assert.equal(result.user.nome, 'Usuária Fictícia')
  assert.equal(result.user.perfil, 'MOTORISTA')
  const payload = jwt.verify(result.user.token, jwtConfig.secret, { algorithms: ['HS256'] })
  assert.equal(typeof payload, 'object')
  if (typeof payload === 'string') return
  assert.equal(payload.id, '1')
  assert.equal('perfil' in payload, false)
  assert.equal('role' in payload, false)
  assert.equal('nome' in payload, false)
  assert.equal('email' in payload, false)
  assert.equal(typeof payload.exp, 'number')
  assert.equal(typeof payload.iat, 'number')
  if (typeof payload.exp !== 'number' || typeof payload.iat !== 'number') return
  assert.equal(payload.exp - payload.iat, 28_800)
})

test('login não diferencia usuário inexistente de senha incorreta; conta inativa não recebe token', async () => {
  const absent = new AuthService({ findByEmail: async () => null }, jwtConfig)
  const wrongPassword = new AuthService({ findByEmail: async () => user() }, jwtConfig)
  const inactive = new AuthService({ findByEmail: async () => user({ is_active: false }) }, jwtConfig)

  assert.deepEqual(await absent.login('missing@example.test', password), { kind: 'invalid-credentials' })
  assert.deepEqual(await wrongPassword.login('motorista@example.test', 'errada'), { kind: 'invalid-credentials' })
  assert.deepEqual(await inactive.login('motorista@example.test', password), { kind: 'inactive' })
})

async function withServer(
  users: {
    findByEmail(email: string): Promise<UserForLogin | null>
    findById?: (id: string) => Promise<User | null>
  },
  run: (baseUrl: string) => Promise<void>,
  configure?: (app: ReturnType<typeof createApp>) => void,
  roles?: RoleRepositoryContract,
  currentUsers?: Pick<UsersRepositoryContract, 'findById' | 'findAuthorizationById'>,
): Promise<void> {
  const dependencies = { users, jwtConfig, ...(roles ? { roles } : {}), ...(currentUsers ? { currentUsers } : {}) }
  const app = createApp(dependencies)
  configure?.(app)
  const server = app.listen(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  try {
    const address = server.address() as AddressInfo
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  }
}

test('POST /auth/login mantém contrato do frontend e mensagens de erro definidas', async () => {
  await withServer({
    findByEmail: async (email) => {
      if (email === 'motorista@example.test') return user()
      if (email === 'inativa@example.test') return user({ email, is_active: false })
      return null
    },
  }, async (baseUrl) => {
    const success = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'MOTORISTA@example.test', senha: password }),
    })
    assert.equal(success.status, 200)
    const successBody = await success.json() as { token: string; nome: string; perfil: string }
    assert.equal(typeof successBody.token, 'string')
    assert.deepEqual({ nome: successBody.nome, perfil: successBody.perfil }, {
      nome: 'Usuária Fictícia',
      perfil: 'MOTORISTA',
    })

    const invalid = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'missing@example.test', senha: password }),
    })
    assert.equal(invalid.status, 401)
    assert.deepEqual(await invalid.json(), { erro: 'E-mail ou senha inválidos' })

    const wrongPassword = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'motorista@example.test', senha: 'incorreta' }),
    })
    assert.equal(wrongPassword.status, 401)
    assert.deepEqual(await wrongPassword.json(), { erro: 'E-mail ou senha inválidos' })

    const inactive = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'inativa@example.test', senha: password }),
    })
    assert.equal(inactive.status, 403)
    assert.deepEqual(await inactive.json(), { erro: 'Acesso desativado' })

    const malformedBody = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'motorista@example.test' }),
    })
    assert.equal(malformedBody.status, 400)

    const malformedEmail = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'motorista-sem-arroba', senha: password }),
    })
    assert.equal(malformedEmail.status, 400)
    assert.deepEqual(await malformedEmail.json(), { erro: 'Informe um e-mail e uma senha válidos.' })
  })
})

test('GET /auth/me revalida conta ativa para qualquer perfil sem expor dados internos', async () => {
  const activeDriver: User = {
    id: '4',
    name: 'Motorista Fictício QA',
    email: 'motorista.me@example.test',
    roleId: '4',
    role: 'MOTORISTA',
    active: true,
    revision: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
  let currentAccount: User | null = activeDriver

  await withServer({
    findByEmail: async () => user(),
    findById: async (id) => (id === '4' ? currentAccount : null),
  }, async (baseUrl) => {
    const withoutToken = await fetch(`${baseUrl}/auth/me`)
    assert.equal(withoutToken.status, 401)

    const driverToken = jwt.sign({ id: '4', perfil: 'MOTORISTA' }, jwtConfig.secret)
    const activeResponse = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${driverToken}` },
    })
    assert.equal(activeResponse.status, 200)
    assert.deepEqual(await activeResponse.json(), {
      id: '4',
      nome: 'Motorista Fictício QA',
      perfil: 'MOTORISTA',
      profile: { id: '4', code: 'MOTORISTA', displayName: 'MOTORISTA', revision: 1 },
      permissions: LEGACY_ROLE_PERMISSIONS.MOTORISTA,
      homePath: null,
    })

    currentAccount = { ...activeDriver, active: false }
    const deactivatedResponse = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${driverToken}` },
    })
    assert.equal(deactivatedResponse.status, 401)
    assert.deepEqual(await deactivatedResponse.json(), {
      erro: 'Sua conta não está ativa. Entre novamente ou procure a administração.',
    })
  })
})

test('GET /profiles exige JWT de ADMINISTRADOR e retorna os perfis permitidos', async () => {
  const profiles: Role[] = [{
    id: '1',
    name: 'ADMINISTRADOR',
    displayName: 'Administrador',
    description: 'Acesso global de administração do sistema.',
    active: true,
    revision: 1,
    defaultPath: '/administracao/perfis',
    activeUserCount: 0,
    createdAt: new Date('2026-10-18T00:00:00.000Z'),
  }]
  const roles: RoleRepositoryContract = {
    findAll: async () => profiles,
    findById: async () => null,
    findByName: async () => null,
    findPermissionsByRoleId: async (roleId) => roleId === '1' ? [{
      id: '11', name: 'profiles:read', description: 'Consultar perfis de acesso.',
      createdAt: new Date('2026-10-18T00:00:00.000Z'),
    }] : [],
  }
  const currentUsers: Pick<UsersRepositoryContract, 'findById' | 'findAuthorizationById'> = {
    async findById(id) {
      const isAdmin = id === '1'
      return {
        id,
        name: isAdmin ? 'Administradora Fictícia' : 'Motorista Fictício',
        email: isAdmin ? 'admin@example.test' : 'motorista@example.test',
        roleId: isAdmin ? '1' : '2',
        role: isAdmin ? 'ADMINISTRADOR' : 'MOTORISTA',
        active: true,
        revision: 1,
        createdAt: new Date('2026-10-18T00:00:00.000Z'),
        updatedAt: new Date('2026-10-18T00:00:00.000Z'),
      }
    },
    async findAuthorizationById(id): Promise<CurrentUserAuthorizationContext> {
      const isAdmin = id === '1'
      return {
        id,
        name: isAdmin ? 'Administradora Fictícia' : 'Motorista Fictício',
        roleId: isAdmin ? '1' : '2',
        role: isAdmin ? 'ADMINISTRADOR' : 'MOTORISTA',
        displayName: isAdmin ? 'Administrador' : 'Motorista',
        roleRevision: 1,
        defaultPath: null,
        profileActive: true,
        active: true,
        permissions: isAdmin ? ['profiles:read'] : [],
      }
    },
  }

  await withServer({ findByEmail: async () => user() }, async (baseUrl) => {
    const withoutToken = await fetch(`${baseUrl}/profiles`)
    assert.equal(withoutToken.status, 401)

    const driverToken = jwt.sign({ id: '2' }, jwtConfig.secret)
    const forbidden = await fetch(`${baseUrl}/profiles`, {
      headers: { Authorization: `Bearer ${driverToken}` },
    })
    assert.equal(forbidden.status, 403)
    assert.deepEqual(await forbidden.json(), {
      erro: 'Acesso negado: seu perfil não possui a permissão necessária para esta ação.',
    })

    const adminToken = jwt.sign({ id: '1' }, jwtConfig.secret)
    const success = await fetch(`${baseUrl}/profiles`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(success.status, 200)
    assert.deepEqual(await success.json(), [{
      id: '1',
      name: 'ADMINISTRADOR',
      displayName: 'Administrador',
      description: 'Acesso global de administração do sistema.',
      active: true,
      revision: 1,
      defaultPath: '/administracao/perfis',
      activeUserCount: 0,
      createdAt: '2026-10-18T00:00:00.000Z',
    }])
  }, undefined, roles, currentUsers)
})

test('logout protegido rejeita token ausente, inválido ou expirado e ignora claims legadas de perfil', async () => {
  await withServer({ findByEmail: async () => user() }, async (baseUrl) => {
    const withoutToken = await fetch(`${baseUrl}/auth/logout`, { method: 'POST' })
    assert.equal(withoutToken.status, 401)

    const invalidToken = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: 'Bearer inválido' },
    })
    assert.equal(invalidToken.status, 401)

    const invalidRoleToken = jwt.sign({ id: user().id, perfil: 'PERFIL_DESCONHECIDO' }, jwtConfig.secret)
    const invalidRole = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${invalidRoleToken}` },
    })
    assert.equal(invalidRole.status, 200)

    const legacyRoleToken = jwt.sign({ id: user().id, role: 'MOTORISTA' }, jwtConfig.secret)
    const legacyRole = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${legacyRoleToken}` },
    })
    assert.equal(legacyRole.status, 200)

    const expiredToken = jwt.sign(
      { id: user().id, perfil: 'MOTORISTA', exp: Math.floor(Date.now() / 1000) - 1 },
      jwtConfig.secret,
    )
    const expired = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${expiredToken}` },
    })
    assert.equal(expired.status, 401)

    const login = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'motorista@example.test', senha: password }),
    })
    const { token } = await login.json() as { token: string }
    const privateRoute = await fetch(`${baseUrl}/test-private`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(privateRoute.status, 200)
    assert.deepEqual(await privateRoute.json(), {
      id: '1',
      perfil: '',
    })

    const logout = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(logout.status, 200)
    assert.match((await logout.json() as { mensagem: string }).mensagem, /Apague o token armazenado no cliente/)
  }, (app) => {
    app.get('/test-private', createAuthMiddleware(jwtConfig.secret), (req, res) => {
      res.json(req.usuario)
    })
  })
})
