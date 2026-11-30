import test, { after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { ThemeProvider } from '@mui/material/styles'
import { testing, vite, closeAuthDom } from './auth-dom.fixture.mjs'
import { sessionFor } from './fixtures.mjs'
import { makeDriverTrip } from './my-trips.fixture.mjs'

const { render, cleanup, fireEvent, screen, waitFor, within } = testing
const [{ AuthProvider }, { default: App }, { theme }] = await Promise.all([
  vite.ssrLoadModule('/src/auth/AuthProvider.tsx'),
  vite.ssrLoadModule('/src/App.tsx'),
  vite.ssrLoadModule('/src/theme.ts'),
])

const KEY = 'aratu.auth.session'
const originalFetch = globalThis.fetch

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
  globalThis.fetch = originalFetch
  window.history.replaceState(null, '', '/')
  document.title = 'Aratu — Acesso ao sistema FSPH'
})
after(closeAuthDom)

function renderApp(profile, hashPath, grants) {
  if (profile) {
    const permissions = grants ?? {
      MOTORISTA: ['trips:read:assigned', 'trips:execute:assigned'],
      SOLICITANTE: ['requests:read:own', 'requests:create'],
      ADMINISTRADOR: ['users:read', 'audit:read', 'trips:read:all', 'dashboard:read', 'svo:orders:read:all'],
      GESTOR: ['vehicle-documents:read', 'fines:read', 'trips:read:all'],
      ATENDENTE_SVO: ['svo:occurrences:read'],
    }[profile]
    window.localStorage.setItem(KEY, JSON.stringify({...sessionFor(profile), permissions}))
  }
  window.history.replaceState(null, '', `/#${hashPath}`)
  return render(
    createElement(ThemeProvider, { theme }, createElement(AuthProvider, null, createElement(App))),
  )
}

test('retoma hodômetro e rota após expiração para o mesmo motorista e descarta na troca de conta', async () => {
  const initial = sessionFor('MOTORISTA', 3600)
  const trip = makeDriverTrip(8, { status: 'IN_PROGRESS', startKm: 1450, startedAt: new Date().toISOString() })
  let renewed = sessionFor('MOTORISTA', 7200)
  let expire = false
  let tripLookupUnavailable = false
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url.endsWith('/auth/login')) {
      expire = false
      return Response.json(renewed)
    }
    if (url.endsWith('/trips/mine')) {
      return tripLookupUnavailable
        ? Response.json({ erro: 'Consulta de viagens indisponível.' }, { status: 503 })
        : Response.json([trip])
    }
    if (url.endsWith('/auth/me') && expire) return Response.json({ erro: 'Token inválido ou expirado.' }, { status: 401 })
    if (url.endsWith('/auth/me')) {
      const claims = JSON.parse(Buffer.from(renewed.token.split('.')[1], 'base64url'))
      return Response.json({id: String(claims.id), nome: renewed.nome, perfil: renewed.perfil, permissions: ['trips:read:assigned', 'trips:execute:assigned']})
    }
    return Response.json({})
  }

  window.localStorage.setItem(KEY, JSON.stringify(initial))
  renderApp(null, '/viagens/minhas?origem=teste')
  fireEvent.click(await screen.findByRole('button', { name: /Finalizar viagem #8/ }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Quilometragem final/ }), { target: { value: '1570' } })

  async function expireAndSignIn() {
    expire = true
    fireEvent.focus(window)
    await waitFor(() => assert.equal(window.location.hash, '#/login'))
    fireEvent.change(await screen.findByLabelText(/e-mail/i), { target: { value: 'motorista@example.test' } })
    fireEvent.change(screen.getByLabelText(/senha/i, { selector: 'input' }), { target: { value: 'senha-ficticia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
  }

  tripLookupUnavailable = true
  await expireAndSignIn()
  await waitFor(() => assert.equal(window.location.hash, '#/viagens/minhas?origem=teste'))
  const resumed = await screen.findByRole('dialog', { name: /Finalizar viagem #8/ })
  assert.equal(within(resumed).getByRole('textbox', { name: /Quilometragem final/ }).value, '1570')
  const refreshTrip = await within(resumed).findByRole('button', { name: 'Atualizar situação' })
  tripLookupUnavailable = false
  fireEvent.click(refreshTrip)
  await waitFor(() => assert.ok(within(resumed).getByText(/Viagem #8 para Unidade fictícia 8/)))
  assert.equal(within(resumed).getByRole('textbox', { name: /Quilometragem final/ }).value, '1570')

  renewed = sessionFor('MOTORISTA', 7200, { id: 2 })
  await expireAndSignIn()
  await waitFor(() => assert.equal(window.location.hash, '#/viagens/minhas'))
  await screen.findByRole('button', { name: /Finalizar viagem #8/ })
  assert.equal(screen.queryByRole('dialog'), null)
})

test('App aplica guarda no alias /minhas-solicitacoes e abre Nova Solicitação com ?nova=1', async () => {
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url.includes('/requests')) return Response.json({ items: [], total: 0, page: 1, pageSize: 20 })
    if (url.includes('/services')) return Response.json([])
    return Response.json({ items: [] })
  }

  renderApp('MOTORISTA', '/minhas-solicitacoes')
  await waitFor(() => assert.equal(window.location.hash, '#/viagens/minhas'))
  await waitFor(() => assert.equal(document.querySelectorAll('main').length, 1))
  assert.equal(document.title, 'Minhas viagens — Aratu')

  cleanup()
  window.localStorage.clear()
  renderApp('SOLICITANTE', '/minhas-solicitacoes?status=PENDING')
  await waitFor(() => assert.equal(window.location.hash, '#/solicitacoes/minhas?status=PENDING'))
  await waitFor(() => assert.equal(document.querySelectorAll('main').length, 1))
  assert.equal(document.title, 'Minhas solicitações — Aratu')

  cleanup()
  window.localStorage.clear()
  renderApp('SOLICITANTE', '/solicitacoes/minhas?nova=1')
  const dialog = await screen.findByRole('dialog')
  assert.ok(within(dialog).getByRole('heading', { name: 'Nova Solicitação de Viagem' }))
})

test('App integra as 4 novas telas (L10, L11, L16, L20), alias /audit-logs e mantém único main e título', async () => {
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url.includes('/vehicle-documents')) return Response.json({ referenceDate: '2026-11-24', alertDays: 30, items: [] })
    if (url.includes('/audit-logs')) return Response.json({ logs: [], total: 0, page: 1, pageSize: 20, totalPages: 0 })
    if (url.includes('/svo/occurrences')) return Response.json([])
    if (url.includes('/svo/orders')) return Response.json([])
    return Response.json([])
  }

  renderApp('ADMINISTRADOR', '/audit-logs?operation=UPDATE')
  await waitFor(() => assert.equal(window.location.hash, '#/auditoria?operation=UPDATE'))
  await waitFor(() => assert.equal(document.querySelectorAll('main').length, 1))
  await waitFor(() => assert.equal(document.title, 'Registros de auditoria — Aratu'))

  cleanup()
  window.localStorage.clear()
  renderApp('ATENDENTE_SVO', '/svo/solicitacoes')
  await waitFor(() => assert.equal(document.querySelectorAll('main').length, 1))
  await waitFor(() => assert.equal(document.title, 'Solicitações | Aratu'))

  cleanup()
  window.localStorage.clear()
  renderApp('GESTOR', '/vehicle-documents')
  await waitFor(() => assert.equal(document.querySelectorAll('main').length, 1))
  await waitFor(() => assert.equal(document.title, 'Documentos de Veículos — Aratu'))

  cleanup()
  window.localStorage.clear()
  renderApp('GESTOR', '/multas')
  await waitFor(() => assert.equal(document.querySelectorAll('main').length, 1))
  await waitFor(() => assert.equal(document.title, 'Multas e Infrações — Aratu'))

  cleanup()
  window.localStorage.clear()
  renderApp('GESTOR', '/viagens/agenda?from=2026-11-24&to=2026-11-24')
  await waitFor(() => assert.equal(document.querySelectorAll('main').length, 1))
  await waitFor(() => assert.equal(document.title, 'Agenda de viagens — Aratu'))

  cleanup()
  window.localStorage.clear()
  renderApp('ADMINISTRADOR', '/viagens/agenda')
  await waitFor(() => assert.equal(document.title, 'Agenda de viagens — Aratu'))

  cleanup()
  window.localStorage.clear()
  renderApp('ADMINISTRADOR', '/frota/dashboard')
  await waitFor(() => assert.equal(document.querySelectorAll('main').length, 1))
  await waitFor(() => assert.equal(document.title, 'Dashboard da frota — Aratu'))

  cleanup()
  window.localStorage.clear()
  renderApp('ADMINISTRADOR', '/svo/acompanhamento')
  await waitFor(() => assert.equal(document.querySelectorAll('main').length, 1))
  await waitFor(() => assert.equal(document.title, 'Acompanhamento de ordens — Aratu'))
})

test('rota publicada da agenda usa o período salvo e exibe viagens diretas', async () => {
  const trips = []
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url.includes('/trips?')) {
      trips.push(url)
      return Response.json([{
        id: '42', requestId: null, status: 'SCHEDULED',
        scheduledStart: '2026-11-24T14:00:00Z', scheduledEnd: '2026-11-24T15:00:00Z',
        startedAt: null, finishedAt: null, vehicleLicensePlate: 'FIC0A42',
        driverName: 'Motorista Fictício', origin: 'Origem fictícia', destination: 'Destino fictício',
      }])
    }
    return Response.json({})
  }
  renderApp('GESTOR', '/viagens/agenda?from=2026-11-24&to=2026-11-25')
  assert.ok(await screen.findByText('Criada pelo gestor'))
  assert.match(trips[0], /from=2026-11-24&to=2026-11-25/)
  fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-11-28' } })
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar filtros' }))
  await waitFor(() => assert.match(window.location.hash, /to=2026-11-28/))
  await waitFor(() => assert.match(trips.at(-1), /from=2026-11-24&to=2026-11-28/))
})

test('auditoria roteada separa operações de histórico e protege o detalhe SVO', async () => {
  const auditCalls = []
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (!url.includes('/audit-logs')) return Response.json({})
    auditCalls.push(url)
    if (url.includes('/history')) return Response.json({
      entityType: 'driver', recordId: '9', items: [], total: 0, page: 1, pageSize: 20, totalPages: 0,
    })
    return Response.json({
      logs: [{
        id: '42', registeredAt: '2026-11-24T12:00:00Z', operation: 'UPDATE', table: 'svo.occurrences',
        userId: '1', actorName: 'Ator fictício', recordId: '7', reason: null,
        before: null, after: null, actorSnapshot: null, sensitiveDataHidden: true,
      }], total: 1, page: 1, pageSize: 20, totalPages: 1,
    })
  }

  renderApp('ADMINISTRADOR', '/auditoria', ['audit:read'])
  const trigger = await screen.findByRole('button', { name: 'Ver detalhes do registro 42' })
  assert.equal(screen.queryByRole('tab', { name: 'Histórico do registro' }), null)
  trigger.focus()
  fireEvent.click(trigger)
  const detail = await screen.findByRole('dialog', { name: 'Detalhes do registro 42' })
  assert.ok(within(detail).getByText(/Dados sensíveis do SVO ocultados/))
  fireEvent.click(within(detail).getByRole('button', { name: 'Fechar' }))
  await waitFor(() => assert.equal(document.activeElement, trigger))
  assert.equal(auditCalls.length, 1)

  cleanup()
  auditCalls.length = 0
  renderApp('ADMINISTRADOR', '/auditoria?tab=record&entityType=driver&recordId=9', ['audit:history:read'])
  await waitFor(() => assert.match(auditCalls[0], /\/records\/driver\/9\/history/))
  assert.equal(screen.queryByRole('tab', { name: 'Operações' }), null)
  assert.equal(auditCalls.length, 1)
})

test('Central SVO roteada oferece seleção manual só ao perfil autorizado na fila', async () => {
  const occurrence = {
    id: '8', requesterType: 'FAMILY', location: 'Local SVO fictício', status: 'CONFIRMED', revision: 2,
    receivedAt: '2026-11-24T11:00:00Z', createdAt: '2026-11-24T11:00:00Z',
    dispatchRequestedAt: '2026-11-24T11:30:00Z', dispatchWaitReason: 'NO_TEAM', executionOrderId: null,
  }
  const calls = []
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    calls.push(url)
    if (url.endsWith('/svo/orders') && init?.method === 'POST') {
      assert.deepEqual(JSON.parse(init.body), { occurrenceId: '8', teamId: '2', vehicleId: '3', expectedRevision: 2 })
      occurrence.executionOrderId = '77'
      return Response.json({ id: '77', status: 'OPEN' }, { status: 201 })
    }
    if (url.includes('/svo/occurrences')) return Response.json([occurrence])
    if (url.endsWith('/svo/dispatch-candidates')) return Response.json({
      teams: [{ id: '2', name: 'Equipe fictícia em plantão' }],
      vehicles: [{ id: '3', plate: 'FIC0A42', brand: null, model: null, bodyLimit: 1, occupyingOrders: 0, availableSlots: 1 }],
    })
    return Response.json([])
  }
  renderApp('ATENDENTE_SVO', '/svo/solicitacoes')
  assert.ok(await screen.findByRole('button', { name: 'Ver detalhes da solicitação 8' }))
  assert.equal(screen.queryByRole('button', { name: /Selecionar recursos/ }), null)
  assert.ok(!calls.some((url) => url.endsWith('/svo/dispatch-candidates')))

  cleanup()
  renderApp('GESTOR', '/svo/solicitacoes', ['svo:occurrences:read', 'svo:orders:read:all', 'svo:orders:manage'])
  const buttons = await screen.findAllByRole('button', { name: 'Selecionar recursos para solicitação #8' })
  fireEvent.click(buttons[0])
  const dialog = await screen.findByRole('dialog', { name: /Gerar ordem SVO/ })
  const { default: userEvent } = await import('@testing-library/user-event')
  const user = userEvent.setup()
  await user.click(await within(dialog).findByRole('combobox', { name: /Equipe SVO ativa/ }))
  await user.click(await screen.findByRole('option', { name: 'Equipe fictícia em plantão' }))
  await user.click(within(dialog).getByRole('combobox', { name: /Viatura SVO disponível/ }))
  await user.click(await screen.findByRole('option', { name: /FIC0A42/ }))
  await user.click(within(dialog).getByRole('button', { name: 'Gerar ordem' }))
  assert.ok(await screen.findByText(/Ordem SVO #77 gerada.*solicitação #8/))
  assert.ok(calls.some((url) => url.endsWith('/svo/dispatch-candidates')))
})

test('fechar solicitação com alterações permite continuar ou confirmar o descarte', async () => {
  globalThis.fetch = async () => Response.json({ requests: [], total: 0, page: 1, pageSize: 20, totalPages: 0 })
  renderApp('SOLICITANTE', '/solicitacoes/minhas?nova=1')

  const form = await screen.findByRole('dialog', { name: 'Nova Solicitação de Viagem' })
  const field = within(form).getByRole('textbox', { name: /origem/i })
  fireEvent.change(field, { target: { value: 'Origem fictícia' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Cancelar' }))
  const first = await screen.findByRole('dialog', { name: 'Descartar alterações não salvas?' })
  fireEvent.click(within(first).getByRole('button', { name: 'Continuar editando' }))
  await waitFor(() => assert.ok(!screen.queryByRole('dialog', { name: 'Descartar alterações não salvas?' })))
  assert.equal(field.value, 'Origem fictícia')

  fireEvent.click(within(form).getByRole('button', { name: 'Cancelar' }))
  const second = await screen.findByRole('dialog', { name: 'Descartar alterações não salvas?' })
  fireEvent.click(within(second).getByRole('button', { name: 'Descartar alterações' }))
  await waitFor(() => assert.ok(!screen.queryByRole('dialog', { name: 'Nova Solicitação de Viagem' })))
})
