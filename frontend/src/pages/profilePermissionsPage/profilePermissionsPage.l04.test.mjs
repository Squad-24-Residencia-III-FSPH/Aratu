import test, { after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createElement } from 'react'
import { JSDOM } from 'jsdom'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { sessionFor } from '../../../tests/fixtures.mjs'

const viteCacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aratu-vite-l04-profiles-'))

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
})
Object.defineProperties(globalThis, {
  window: { configurable: true, value: dom.window },
  document: { configurable: true, value: dom.window.document },
  navigator: { configurable: true, value: dom.window.navigator },
  HTMLElement: { configurable: true, value: dom.window.HTMLElement },
  Node: { configurable: true, value: dom.window.Node },
  DocumentFragment: { configurable: true, value: dom.window.DocumentFragment },
  ShadowRoot: { configurable: true, value: dom.window.ShadowRoot },
  MutationObserver: { configurable: true, value: dom.window.MutationObserver },
  Event: { configurable: true, value: dom.window.Event },
  getComputedStyle: { configurable: true, value: dom.window.getComputedStyle.bind(dom.window) },
})
globalThis.IS_REACT_ACT_ENVIRONMENT = true
dom.window.matchMedia ??= () => ({
  matches: false,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() { return false },
})
dom.window.requestAnimationFrame ??= (callback) => setTimeout(callback, 0)
dom.window.cancelAnimationFrame ??= (id) => clearTimeout(id)
globalThis.requestAnimationFrame ??= dom.window.requestAnimationFrame.bind(dom.window)
globalThis.cancelAnimationFrame ??= dom.window.cancelAnimationFrame.bind(dom.window)

const { cleanup, render, screen } = await import('@testing-library/react')
const vite = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('../../..', import.meta.url)),
  cacheDir: viteCacheDir,
  plugins: [react()],
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom',
})
const [{ default: ProfilePermissionsPage }, { AuthContext }] = await Promise.all([
  vite.ssrLoadModule('/src/pages/profilePermissionsPage/ProfilePermissionsPage.tsx'),
  vite.ssrLoadModule('/src/auth/AuthContext.ts'),
])

afterEach(() => cleanup())
after(async () => {
  await vite.close()
  fs.rmSync(viteCacheDir, { recursive: true, force: true })
  dom.window.close()
})

function renderProfilesPage(api) {
  const auth = {
    session: { ...sessionFor('GESTOR'), permissions: ['profiles:read', 'users:read'] },
    signIn: async () => {},
    logout() {},
    api,
    notice: '',
  }
  return render(createElement(
    AuthContext.Provider,
    { value: auth },
    createElement(ProfilePermissionsPage),
  ))
}


test('T03-P01: consulta de perfis sem permissão de gestão encaminha a atribuição para Usuários', async () => {
  renderProfilesPage(async (requestPath) => {
    assert.equal(new URL(requestPath, 'http://localhost').pathname, '/profiles')
    const profile = { id: '2', name: 'GESTOR', displayName: 'Gestor de Frota', description: 'Gestão',
      active: true, revision: 1, defaultPath: '/solicitacoes/analisar', activeUserCount: 1, createdAt: '2026-01-01T00:00:00Z' }
    return Response.json({ profiles: [profile], total: 1, page: 1, pageSize: 10, totalPages: 1 })
  })
  assert.ok(await screen.findByText('Gestor de Frota'))
  assert.equal(screen.queryByRole('button', { name: 'Novo perfil' }), null)
  assert.equal(screen.queryByRole('button', { name: /Editar/ }), null)
  assert.equal(screen.getByRole('link', { name: 'Atribuir perfil em Usuários' }).getAttribute('href'), '#/administracao/usuarios')
})
