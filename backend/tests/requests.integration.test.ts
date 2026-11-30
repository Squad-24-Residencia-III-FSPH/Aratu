import assert from 'node:assert/strict'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, beforeEach, describe, test } from 'node:test'
import type { Pool } from 'pg'
import { createApp } from '../src/app'
import { seedRolesAndPermissions } from '../src/database/scripts/seed'
import type { UserRole } from '../src/types/auth'
import {
  closeTestPool,
  getTestPool,
  setupTestDatabase,
  truncateTestDatabase,
} from './helpers/db-test'
import {
  RBAC_JWT_CONFIG,
  RBAC_JWT_SECRET,
  seedRbacTestUsers,
} from './fixtures/rbac-users.fixture'
import type { RbacTestUser } from './fixtures/rbac-users.fixture'

/**
 * Identificadores das solicitações fictícias criadas antes de cada caso de teste.
 *
 * Os nomes remetem ao cenário coberto, não à ordem de inserção, para que as
 * asserções permaneçam legíveis mesmo se a fixture evoluir.
 */
interface RequestFixtures {
  pending: string
  approved: string
  scheduledWithTrip: string
  scheduledWithoutTrip: string
  otherRequester: string
}

interface RequestBody extends Record<string, unknown> {
  requestedDate: string
  requestedTime: string
  origin: string
  destination: string
  purpose: string
  serviceId?: string
}

const EXPECTED_NOT_FOUND_BODY = { erro: 'Solicitação não encontrada.' }

const validRequest: Omit<RequestBody, 'serviceId'> = {
  requestedDate: '2099-12-01',
  requestedTime: '08:30',
  origin: 'Unidade fictícia de origem',
  destination: 'Unidade fictícia de destino',
  purpose: 'Atendimento administrativo fictício',
}

let pool: Pool
let server: Server
let baseUrl: string
let testUsers: Map<UserRole, RbacTestUser>
let fixtures: RequestFixtures

before(async () => {
  await setupTestDatabase()
  pool = getTestPool()
  const app = createApp({ pool, jwtConfig: RBAC_JWT_CONFIG })
  server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  baseUrl = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
})

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
  await closeTestPool()
})

function getUser(role: UserRole): RbacTestUser {
  const user = testUsers.get(role)
  if (!user) throw new Error('Usuário de teste não instanciado para o perfil ' + role + '.')
  return user
}

/** Deixa o banco com perfis e usuários RBAC fictícios e sem solicitações anteriores. */
async function prepareDatabase(): Promise<void> {
  await truncateTestDatabase()
  await seedRolesAndPermissions(pool)
  testUsers = await seedRbacTestUsers(pool, RBAC_JWT_SECRET)
}

describe('Solicitações de viagem — abertura (FROTA-80)', () => {
  beforeEach(prepareDatabase)

  async function createService(active = true): Promise<string> {
    const result = await pool.query<{ id: string }>(
      `INSERT INTO fleet.services (name)
       VALUES ('Serviço fictício de integração FROTA-80')
       RETURNING id::text AS id`,
    )
    const id = result.rows[0]?.id
    if (!id) throw new Error('Falha ao criar o serviço fictício de teste.')
    if (!active) {
      await pool.query('UPDATE fleet.services SET active = false WHERE id = $1', [id])
    }
    return id
  }

  function submitRequest(body: unknown, role: UserRole | null = 'SOLICITANTE'): Promise<Response> {
    return fetch(baseUrl + '/requests', {
      method: 'POST',
      headers: {
        ...(role ? { Authorization: 'Bearer ' + getUser(role).token } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  }

  async function assertNoRequestEffects(): Promise<void> {
    const [requests, events, audits] = await Promise.all([
      pool.query<{ total: number }>('SELECT count(*)::int AS total FROM trip.requests'),
      pool.query<{ total: number }>('SELECT count(*)::int AS total FROM trip.request_events'),
      pool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM audit.logs WHERE table_name = 'trip.requests'`,
      ),
    ])
    assert.equal(requests.rows[0]?.total, 0)
    assert.equal(events.rows[0]?.total, 0)
    assert.equal(audits.rows[0]?.total, 0)
  }

  test('setor do cadastro acompanha o usuário e fica congelado no pedido original', async () => {
    const admin = getUser('ADMINISTRADOR')
    const requester = getUser('SOLICITANTE')
    async function createSector(code: string, name: string): Promise<string> {
      const response = await fetch(baseUrl + '/users/sectors', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + admin.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, name }),
      })
      assert.equal(response.status, 201)
      return (await response.json() as { id: string }).id
    }
    async function assignSector(sectorId: string, revision: number): Promise<void> {
      const response = await fetch(baseUrl + '/users/' + requester.id, {
        method: 'PUT',
        headers: { Authorization: 'Bearer ' + admin.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: requester.name, email: requester.email, roleId: requester.roleId, revision, sectorId }),
      })
      assert.equal(response.status, 200)
      assert.equal((await response.json() as { sectorId: string }).sectorId, sectorId)
    }
    async function submit(): Promise<string> {
      const response = await submitRequest(validRequest)
      assert.equal(response.status, 201)
      return (await response.json() as { id: string }).id
    }
    async function getSector(id: string): Promise<string | null> {
      const response = await fetch(baseUrl + '/requests/' + id, {
        headers: { Authorization: 'Bearer ' + requester.token },
      })
      assert.equal(response.status, 200)
      return (await response.json() as { requesterSector: string | null }).requesterSector
    }

    const legacyId = await submit()
    const first = await createSector('QA-01', 'Unidade Fictícia A')
    const second = await createSector('QA-02', 'Unidade Fictícia B')
    await assignSector(first, 1)
    const firstRequest = await submit()
    await assignSector(second, 2)
    const secondRequest = await submit()

    assert.equal(await getSector(legacyId), null)
    assert.equal(await getSector(firstRequest), 'Unidade Fictícia A')
    assert.equal(await getSector(secondRequest), 'Unidade Fictícia B')
    const snapshot = await pool.query<{ sectorId: string }>(
      "SELECT requester_snapshot->>'sectorId' AS \"sectorId\" FROM trip.requests WHERE id = $1",
      [firstRequest],
    )
    assert.equal(snapshot.rows[0]?.sectorId, first)
  })

  test('IT-REQUEST-01: criação válida ignora status/autoria forjados e grava solicitação, evento e auditoria', async () => {
    const serviceId = await createService()
    const requester = getUser('SOLICITANTE')
    const response = await submitRequest({
      ...validRequest,
      serviceId,
      status: 'APPROVED',
      requesterId: '999999',
    })

    assert.equal(response.status, 201)
    const body = await response.json() as { id: string; status: string }
    assert.match(body.id, /^[1-9]\d*$/)
    assert.equal(body.status, 'PENDING')

    const requestResult = await pool.query<{
      requesterId: string
      serviceId: string | null
      status: string
      requesterIdSnapshot: string
    }>(
      `SELECT requester_id::text AS "requesterId",
              service_id::text AS "serviceId",
              status,
              requester_snapshot->>'id' AS "requesterIdSnapshot"
         FROM trip.requests
        WHERE id = $1`,
      [body.id],
    )
    assert.deepEqual(requestResult.rows[0], {
      requesterId: requester.id,
      serviceId: null,
      status: 'PENDING',
      requesterIdSnapshot: requester.id,
    })

    const eventResult = await pool.query<{
      eventType: string
      registeredBy: string
      afterStatus: string
    }>(
      `SELECT event_type AS "eventType",
              registered_by::text AS "registeredBy",
              after_state->>'status' AS "afterStatus"
         FROM trip.request_events
        WHERE request_id = $1`,
      [body.id],
    )
    assert.deepEqual(eventResult.rows, [{
      eventType: 'CREATED',
      registeredBy: requester.id,
      afterStatus: 'PENDING',
    }])

    const auditResult = await pool.query<{ total: number }>(
      `SELECT count(*)::int AS total
         FROM audit.logs
        WHERE table_name = 'trip.requests'
          AND record_id = $1
          AND user_id = $2
          AND operation = 'CREATE'`,
      [body.id, requester.id],
    )
    assert.equal(auditResult.rows[0]?.total, 1)
  })

  test('IT-REQUEST-02: entradas ausentes, malformadas ou passadas não deixam efeitos no banco', async () => {
    const serviceId = await createService()
    const cases: Array<{ body: unknown; status: number }> = [
      { body: {}, status: 400 },
      { body: { ...validRequest, serviceId, origin: '   ' }, status: 400 },
      { body: { ...validRequest, serviceId, requestedDate: '2025-02-30' }, status: 400 },
      { body: { ...validRequest, serviceId, requestedTime: '24:00' }, status: 400 },
      { body: { ...validRequest, serviceId, requestedDate: '2000-01-01' }, status: 422 },
    ]

    for (const scenario of cases) {
      const response = await submitRequest(scenario.body)
      assert.equal(response.status, scenario.status)
      const body = await response.json() as { erro?: string }
      assert.equal(typeof body.erro, 'string')
      await assertNoRequestEffects()
    }
  })

  test('IT-REQUEST-03: tipo de serviço enviado pelo Solicitante é ignorado para classificação no agendamento', async () => {
    const inactiveServiceId = await createService(false)
    for (const serviceId of ['999999', inactiveServiceId]) {
      const response = await submitRequest({ ...validRequest, serviceId })
      assert.equal(response.status, 201)
      const body = await response.json() as { id: string; status: string }
      assert.equal(body.status, 'PENDING')
      const request = await pool.query<{ serviceId: string | null }>(
        `SELECT service_id::text AS "serviceId" FROM trip.requests WHERE id = $1`,
        [body.id],
      )
      assert.equal(request.rows[0]?.serviceId, null)
    }
  })

  test('IT-REQUEST-04: somente SOLICITANTE autenticado pode criar solicitações', async () => {
    const serviceId = await createService()
    const body = { ...validRequest, serviceId }

    assert.equal((await submitRequest(body, null)).status, 401)
    for (const role of ['GESTOR', 'ADMINISTRADOR', 'MOTORISTA', 'ATENDENTE_SVO', 'EQUIPE_SVO'] as const) {
      assert.equal((await submitRequest(body, role)).status, 403, role)
      await assertNoRequestEffects()
    }
  })

  test('IT-REQUEST-05: perfil revogado no cadastro atual invalida o perfil SOLICITANTE do token antigo', async () => {
    const serviceId = await createService()
    const requester = getUser('SOLICITANTE')
    const manager = getUser('GESTOR')
    await pool.query('UPDATE auth.users SET role_id = $1 WHERE id = $2', [manager.roleId, requester.id])

    const response = await submitRequest({ ...validRequest, serviceId }, 'SOLICITANTE')
    assert.equal(response.status, 403)
    await assertNoRequestEffects()
  })
})

describe('Solicitações de viagem — consulta (FROTA-82)', () => {
  beforeEach(async () => {
    await prepareDatabase()
    fixtures = await seedRequestFixtures(pool, testUsers)
  })

  test('IT-REQ-01: sem token retorna 401', async () => {
    const response = await request('/requests')

    assert.equal(response.status, 401)
  })

  test('IT-REQ-02: MOTORISTA recebe 403 ao consultar solicitações', async () => {
    const motorista = getUser('MOTORISTA')
    const response = await request('/requests', motorista.token)

    assert.equal(response.status, 403)
  })

  test('IT-REQ-03: SOLICITANTE lista apenas as próprias solicitações', async () => {
    const solicitante = getUser('SOLICITANTE')
    const response = await request('/requests', solicitante.token)

    assert.equal(response.status, 200)
    const body = await response.json() as {
      requests: Array<{ requesterId: string }>
      total: number
      page: number
      pageSize: number
      totalPages: number
    }
    assert.equal(body.total, 4)
    assert.equal(body.requests.length, 4)
    assert.equal(body.page, 1)
    assert.equal(body.pageSize, 20)
    assert.equal(body.totalPages, 1)
    assert.ok(body.requests.every((item) => item.requesterId === solicitante.id))
  })

  test('IT-REQ-04: GESTOR e ADMINISTRADOR listam todas as solicitações', async () => {
    for (const role of ['GESTOR', 'ADMINISTRADOR'] as const) {
      const user = getUser(role)
      const response = await request('/requests', user.token)

      assert.equal(response.status, 200)
      const body = await response.json() as { total: number }
      assert.equal(body.total, 5, `Perfil ${role} deve enxergar todas as solicitações.`)
    }
  })

  test('IT-REQ-05: filtro por situação retorna somente o status pedido', async () => {
    const gestor = getUser('GESTOR')
    const response = await request('/requests?status=APPROVED', gestor.token)

    assert.equal(response.status, 200)
    const body = await response.json() as {
      requests: Array<{ id: string; status: string }>
      total: number
    }
    assert.equal(body.total, 1)
    assert.equal(body.requests[0]?.id, fixtures.approved)
    assert.equal(body.requests[0]?.status, 'APPROVED')
  })

  test('IT-REQ-06: filtro por período é inclusivo nos dois limites', async () => {
    const gestor = getUser('GESTOR')
    const response = await request('/requests?from=2026-11-01&to=2026-11-15', gestor.token)

    assert.equal(response.status, 200)
    const body = await response.json() as { requests: Array<{ id: string }>; total: number }
    assert.equal(body.total, 3)
    const returnedIds = body.requests.map((item) => item.id)
    assert.deepEqual(
      new Set(returnedIds),
      new Set([fixtures.pending, fixtures.approved, fixtures.otherRequester]),
    )
  })

  test('IT-REQ-07: período invertido retorna 400', async () => {
    const gestor = getUser('GESTOR')
    const response = await request('/requests?from=2026-11-30&to=2026-11-01', gestor.token)

    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), {
      erro: 'A data inicial não pode ser posterior à data final.',
    })
  })

  test('IT-REQ-08: situação desconhecida retorna 400', async () => {
    const gestor = getUser('GESTOR')
    const response = await request('/requests?status=APROVADA', gestor.token)

    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { erro: 'Situação da solicitação inválida.' })
  })

  test('IT-REQ-09: paginação inválida retorna 400', async () => {
    const gestor = getUser('GESTOR')

    const invalidPage = await request('/requests?page=0', gestor.token)
    assert.equal(invalidPage.status, 400)
    assert.deepEqual(await invalidPage.json(), { erro: 'Página inválida.' })

    const invalidPageSize = await request('/requests?pageSize=101', gestor.token)
    assert.equal(invalidPageSize.status, 400)
    assert.deepEqual(await invalidPageSize.json(), {
      erro: 'O tamanho da página deve estar entre 1 e 100.',
    })
  })

  test('IT-REQ-10: paginação retorna a página e os metadados corretos', async () => {
    const gestor = getUser('GESTOR')
    const response = await request('/requests?page=2&pageSize=2', gestor.token)

    assert.equal(response.status, 200)
    const body = await response.json() as {
      requests: Array<{ id: string }>
      total: number
      page: number
      pageSize: number
      totalPages: number
    }
    assert.equal(body.total, 5)
    assert.equal(body.page, 2)
    assert.equal(body.pageSize, 2)
    assert.equal(body.totalPages, 3)
    assert.equal(body.requests.length, 2)
    assert.deepEqual(
      body.requests.map((item) => item.id),
      [fixtures.otherRequester, fixtures.approved],
    )
  })

  test('IT-REQ-11: lista vazia retorna 200 com requests vazio e total zero', async () => {
    const gestor = getUser('GESTOR')
    const response = await request('/requests?status=REJECTED', gestor.token)

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      requests: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 0,
    })
  })

  test('IT-REQ-12: SOLICITANTE consulta o detalhe da própria solicitação', async () => {
    const solicitante = getUser('SOLICITANTE')
    const response = await request(`/requests/${fixtures.pending}`, solicitante.token)

    assert.equal(response.status, 200)
    const body = await response.json() as {
      id: string
      requesterId: string
      requestedDate: string
      requestedTime: string
      status: string
      trip: unknown
    }
    assert.equal(body.id, fixtures.pending)
    assert.equal(body.requesterId, solicitante.id)
    assert.equal(body.requestedDate, '2026-11-01')
    assert.equal(body.requestedTime, '08:00')
    assert.equal(body.status, 'PENDING')
    assert.equal(body.trip, null)
  })

  test('IT-REQ-13: detalhe de solicitação de outra pessoa retorna 404 sem revelar existência', async () => {
    const solicitante = getUser('SOLICITANTE')
    const response = await request(`/requests/${fixtures.otherRequester}`, solicitante.token)

    assert.equal(response.status, 404)
    assert.deepEqual(await response.json(), EXPECTED_NOT_FOUND_BODY)
  })

  test('IT-REQ-14: GESTOR consulta o detalhe de qualquer solicitação', async () => {
    const gestor = getUser('GESTOR')
    const response = await request(`/requests/${fixtures.pending}`, gestor.token)

    assert.equal(response.status, 200)
    const body = await response.json() as { id: string; requesterId: string }
    assert.equal(body.id, fixtures.pending)
  })

  test('IT-REQ-15: identificador inválido retorna 400', async () => {
    const gestor = getUser('GESTOR')
    const response = await request('/requests/abc', gestor.token)

    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), {
      erro: 'Identificador de solicitação inválido.',
    })
  })

  test('IT-REQ-16: detalhe de solicitação agendada inclui veículo, motorista e horários', async () => {
    const solicitante = getUser('SOLICITANTE')
    const response = await request(`/requests/${fixtures.scheduledWithTrip}`, solicitante.token)

    assert.equal(response.status, 200)
    const body = await response.json() as {
      status: string
      trip: {
        status: string
        scheduledStart: string
        scheduledEnd: string
        vehicle: { licensePlate: string; brand: string; model: string }
        driver: { name: string }
      } | null
    }
    assert.equal(body.status, 'SCHEDULED')
    assert.ok(body.trip)
    assert.equal(body.trip.status, 'SCHEDULED')
    assert.equal(body.trip.scheduledStart, '2026-11-30T11:00:00.000Z')
    assert.equal(body.trip.scheduledEnd, '2026-11-30T15:00:00.000Z')
    assert.equal(body.trip.vehicle.licensePlate, 'HIST1D23')
    assert.equal(body.trip.vehicle.brand, 'Marca Histórica Fictícia')
    assert.equal(body.trip.vehicle.model, 'Modelo Histórico Fictício')
    assert.equal(body.trip.driver.name, 'Motorista Histórico Fictício QA')
  })

  test('IT-REQ-22: detalhe usa os cadastros atuais quando os snapshots históricos não existem', async () => {
    await pool.query(
      `UPDATE trip.trips
          SET vehicle_snapshot = NULL,
              driver_snapshot = NULL
        WHERE request_id = $1`,
      [fixtures.scheduledWithTrip],
    )

    const solicitante = getUser('SOLICITANTE')
    const response = await request(`/requests/${fixtures.scheduledWithTrip}`, solicitante.token)

    assert.equal(response.status, 200)
    const body = await response.json() as {
      trip: {
        vehicle: { licensePlate: string; brand: string; model: string }
        driver: { name: string }
      } | null
    }
    assert.ok(body.trip)
    assert.equal(body.trip.vehicle.licensePlate, 'ABC1D23')
    assert.equal(body.trip.vehicle.brand, 'Chevrolet')
    assert.equal(body.trip.vehicle.model, 'S10')
    assert.equal(body.trip.driver.name, 'Motorista Fictício QA')
  })

  test('IT-REQ-17: solicitação agendada sem viagem retorna trip null', async () => {
    const solicitante = getUser('SOLICITANTE')
    const response = await request(`/requests/${fixtures.scheduledWithoutTrip}`, solicitante.token)

    assert.equal(response.status, 200)
    const body = await response.json() as { status: string; trip: unknown }
    assert.equal(body.status, 'SCHEDULED')
    assert.equal(body.trip, null)
  })

  test('IT-REQ-18: filtro por trecho do solicitante ignora caixa e acento', async () => {
    const gestor = getUser('GESTOR')
    const response = await request(`/requests?requester=${encodeURIComponent('gestor fictício')}`, gestor.token)

    assert.equal(response.status, 200)
    const body = await response.json() as { requests: Array<{ id: string }>; total: number }
    assert.equal(body.total, 1)
    assert.deepEqual(body.requests.map((item) => item.id), [fixtures.otherRequester])
  })

  test('IT-REQ-19: filtro por tipo de serviço combina com situação e devolve lista vazia quando não há par', async () => {
    const gestor = getUser('GESTOR')
    const combined = await request('/requests?service=administrativo&status=PENDING', gestor.token)

    assert.equal(combined.status, 200)
    const combinedBody = await combined.json() as { requests: Array<{ id: string }>; total: number }
    assert.equal(combinedBody.total, 2)
    assert.deepEqual(
      new Set(combinedBody.requests.map((item) => item.id)),
      new Set([fixtures.pending, fixtures.otherRequester]),
    )

    const missing = await request('/requests?service=Servi%C3%A7o%20Inexistente', gestor.token)
    assert.equal(missing.status, 200)
    assert.deepEqual(await missing.json(), {
      requests: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 0,
    })
  })

  test('IT-REQ-20: filtro de texto acima de 120 caracteres retorna 400', async () => {
    const gestor = getUser('GESTOR')
    const longText = 'a'.repeat(121)

    const requester = await request(`/requests?requester=${longText}`, gestor.token)
    assert.equal(requester.status, 400)
    assert.deepEqual(await requester.json(), {
      erro: 'O filtro de solicitante deve ter até 120 caracteres.',
    })

    const service = await request(`/requests?service=${longText}`, gestor.token)
    assert.equal(service.status, 400)
    assert.deepEqual(await service.json(), {
      erro: 'O filtro de tipo de serviço deve ter até 120 caracteres.',
    })
  })

  test('IT-REQ-21: filtro por solicitante não amplia o escopo do SOLICITANTE', async () => {
    const solicitante = getUser('SOLICITANTE')
    const response = await request(`/requests?requester=${encodeURIComponent('Gestor Fictício QA')}`, solicitante.token)

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      requests: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 0,
    })
  })
})

function request(path: string, token?: string): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
}

async function insertReturningId(sql: string, values: unknown[]): Promise<string> {
  const result = await pool.query<{ id: string }>(sql, values)
  const id = result.rows[0]?.id
  if (!id) {
    throw new Error('Falha ao inserir fixture de teste: identificador não retornado.')
  }
  return id
}

async function insertRequest(input: {
  requesterId: string
  serviceId: string
  requestedDate: string
  requestedTime: string
  status: 'PENDING' | 'APPROVED' | 'SCHEDULED' | 'REJECTED' | 'CANCELED'
  decidedById?: string
}): Promise<string> {
  return insertReturningId(
    `INSERT INTO trip.requests
       (requester_id, service_id, requested_date, requested_time,
        origin, destination, purpose, passengers, status, decided_by, decided_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id::text AS id`,
    [
      input.requesterId,
      input.serviceId,
      input.requestedDate,
      input.requestedTime,
      'Sede FSPH',
      'Unidade Centro',
      'Reunião institucional fictícia',
      2,
      input.status,
      input.decidedById ?? null,
      input.decidedById ? '2026-11-05T13:00:00.000Z' : null,
    ],
  )
}

/**
 * Cria o cenário compartilhado pelos testes de consulta: um serviço, um veículo,
 * um motorista, quatro solicitações do SOLICITANTE (incluindo uma agendada com
 * viagem e outra agendada sem viagem) e uma solicitação de outro usuário.
 *
 * Todos os dados são 100% fictícios, conforme a LGPD e o sigilo do SVO.
 */
async function seedRequestFixtures(
  databasePool: Pool,
  users: Map<UserRole, RbacTestUser>,
): Promise<RequestFixtures> {
  const solicitante = users.get('SOLICITANTE')
  const gestor = users.get('GESTOR')
  if (!solicitante || !gestor) {
    throw new Error('Fixture RBAC incompleta para os perfis SOLICITANTE e GESTOR.')
  }

  const serviceId = await insertReturningId(
    `INSERT INTO fleet.services (name, description)
     VALUES ('Transporte Administrativo', 'Serviço fictício para testes de integração.')
     RETURNING id::text AS id`,
    [],
  )

  const vehicleId = await insertReturningId(
    `INSERT INTO fleet.vehicles
       (license_plate, categories, seats, body_limit, operation_type, status, brand, model)
     VALUES ('ABC1D23', ARRAY['PASSENGER']::TEXT[], 5, 0, 'ADMINISTRATIVE', 'AVAILABLE', 'Chevrolet', 'S10')
     RETURNING id::text AS id`,
    [],
  )

  const driverId = await insertReturningId(
    `INSERT INTO fleet.drivers (name, cpf, cnh_number, cnh_category, cnh_expires_at)
     VALUES ('Motorista Fictício QA', '12345678901', 'CNH-FICT-0001', 'D', '2030-12-31')
     RETURNING id::text AS id`,
    [],
  )

  const pending = await insertRequest({
    requesterId: solicitante.id,
    serviceId,
    requestedDate: '2026-11-01',
    requestedTime: '08:00:00',
    status: 'PENDING',
  })

  const approved = await insertRequest({
    requesterId: solicitante.id,
    serviceId,
    requestedDate: '2026-11-15',
    requestedTime: '09:00:00',
    status: 'APPROVED',
    decidedById: gestor.id,
  })

  const scheduledWithTrip = await insertRequest({
    requesterId: solicitante.id,
    serviceId,
    requestedDate: '2026-11-30',
    requestedTime: '10:00:00',
    status: 'SCHEDULED',
    decidedById: gestor.id,
  })

  const scheduledWithoutTrip = await insertRequest({
    requesterId: solicitante.id,
    serviceId,
    requestedDate: '2026-11-30',
    requestedTime: '11:00:00',
    status: 'SCHEDULED',
    decidedById: gestor.id,
  })

  const otherRequester = await insertRequest({
    requesterId: gestor.id,
    serviceId,
    requestedDate: '2026-11-15',
    requestedTime: '12:00:00',
    status: 'PENDING',
  })

  await databasePool.query(
    `INSERT INTO trip.trips
       (request_id, vehicle_id, driver_id, scheduled_start, scheduled_end, status,
        vehicle_snapshot, driver_snapshot)
     VALUES ($1, $2, $3, '2026-11-30T11:00:00.000Z', '2026-11-30T15:00:00.000Z', 'SCHEDULED', $4::jsonb, $5::jsonb)`,
    [
      scheduledWithTrip,
      vehicleId,
      driverId,
      JSON.stringify({ licensePlate: 'HIST1D23', brand: 'Marca Histórica Fictícia', model: 'Modelo Histórico Fictício' }),
      JSON.stringify({ name: 'Motorista Histórico Fictício QA' }),
    ],
  )

  return { pending, approved, scheduledWithTrip, scheduledWithoutTrip, otherRequester }
}
