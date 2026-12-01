import { describe, it, expect, vi } from 'vitest'

// La base falla a propósito según lo que se le pide
vi.mock('pg', () => ({ default: { Pool: class { query(_t, params) {
  const e = new Error(params.length < 2 ? 'bind message supplies 1 parameters, but prepared statement "" requires 2' : 'relation "secreta" does not exist')
  e.code = params.length < 2 ? '08P01' : '42P01'
  return Promise.reject(e)
} } } }))
vi.mock('./_sesion.js', () => ({ usuarioAdmin: async t => (t === 'admin' ? { id: 1, email: 'a@b.c' } : null) }))

const { default: handler } = await import('./query.js')
const llamar = async (body, token) => {
  let status, json
  const res = { status: s => { status = s; return res }, json: j => { json = j; return res } }
  await handler({ method: 'POST', body, headers: token ? { authorization: `Bearer ${token}` } : {} }, res)
  return { status, json }
}

describe('/api/query no filtra errores de la base a las páginas públicas', () => {
  it('parámetros que no calzan → 400 genérico', async () => {
    expect(await llamar({ name: 'linksDeCampana', params: ['x'] })).toEqual({ status: 400, json: { error: 'Consulta inválida' } })
  })
  it('cualquier otro error → 500 genérico', async () => {
    expect(await llamar({ name: 'linksDeCampana', params: ['x', 'y'] })).toEqual({ status: 500, json: { error: 'Error del servidor' } })
  })
  it('la agencia sí ve el detalle para poder depurar', async () => {
    const r = await llamar({ text: 'SELECT 1', params: ['a', 'b'] }, 'admin')
    expect(r.status).toBe(500)
    expect(r.json.error).toMatch(/secreta/)
  })
})
