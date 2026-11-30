import { createHmac } from 'node:crypto'

// JWT assinado apenas para testes; nunca usado pela aplicação ou pelo backend.
export function tokenFor(perfil = 'GESTOR', seconds = 3600, claims = {}) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({
    id: 1, perfil, exp: Math.floor(Date.now() / 1000) + seconds, ...claims,
  })).toString('base64url')
  const signature = createHmac('sha256', 'aratu-fixture-only').update(header + '.' + payload).digest('base64url')
  return header + '.' + payload + '.' + signature
}

export function sessionFor(perfil = 'GESTOR', seconds = 3600, claims = {}) {
  return { token: tokenFor(perfil, seconds, claims), nome: 'Pessoa de teste', perfil }
}

/** Serve a página solicitada usando as entidades fictícias da listagem de cada cenário. */
export function paginatedFixture(api, resource) {
  return async (path, options) => {
    const url = new URL(path, 'http://localhost')
    if (url.pathname !== resource || !url.searchParams.has('page')) return api(path, options)
    const page = Number(url.searchParams.get('page'))
    const pageSize = Number(url.searchParams.get('pageSize'))
    const filters = new URLSearchParams(url.searchParams)
    for (const key of ['page', 'pageSize', 'view', 'vehicleType', 'active']) filters.delete(key)
    const response = await api(resource + (filters.size ? '?' + filters : ''), options)
    if (!response.ok) return response
    const items = await response.json()
    const vehicleType = url.searchParams.get('vehicleType')
    const filtered = vehicleType ? items.filter(item => item.vehicleType?.toLowerCase().includes(vehicleType.toLowerCase())) : items
    return Response.json({items: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length,
      page, pageSize, totalPages: Math.ceil(filtered.length / pageSize)})
  }
}
