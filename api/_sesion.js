import { createClient } from '@supabase/supabase-js'

// Quién es de la agencia. TODAS las funciones que piden sesión de Roster pasan por aquí.
// Tener una cuenta de Supabase NO basta: si alguien se registra por su cuenta (registro público de Supabase),
// igual queda afuera. Entra solo quien está en la lista:
//   ADMIN_EMAILS (Vercel)  emails separados por coma, p. ej. "lucas@kolinset.com,nico@kolinset.com"
// Si ADMIN_EMAILS no está configurada, solo entran las cuentas creadas antes de CORTE (las que ya existían).
// (El "_" al inicio evita que Vercel lo exponga como ruta.)

const supabaseAuth = createClient(process.env.VITE_SUPABASE_URL || 'http://localhost', process.env.VITE_SUPABASE_ANON_KEY || 'x')
const CORTE = '2026-12-01T00:00:00Z'
const SESION_OK_MS = 2 * 60 * 1000
const sesiones = new Map() // token → { usuario, vence }

export const listaAdmins = () => (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean)

export function esDeLaAgencia(user) {
  if (!user?.email) return false
  const lista = listaAdmins()
  if (lista.length) return lista.includes(user.email.toLowerCase())
  return !!user.created_at && new Date(user.created_at) < new Date(CORTE)
}

// Devuelve { id, email } si el token es de alguien de la agencia; si no, null.
export async function usuarioAdmin(token) {
  if (!token || typeof token !== 'string') return null
  const c = sesiones.get(token)
  if (c && c.vence > Date.now()) return c.usuario
  const { data, error } = await supabaseAuth.auth.getUser(token)
  const user = !error && data?.user
  if (!user || !esDeLaAgencia(user)) { sesiones.delete(token); return null }
  if (sesiones.size > 500) sesiones.clear()
  const usuario = { id: user.id, email: user.email }
  sesiones.set(token, { usuario, vence: Date.now() + SESION_OK_MS })
  return usuario
}

const tokenDe = req => { const h = req.headers.authorization || ''; return h.startsWith('Bearer ') ? h.slice(7) : null }
export const adminDeReq = req => usuarioAdmin(tokenDe(req))
export async function sesionValida(req) { return !!(await adminDeReq(req)) }
