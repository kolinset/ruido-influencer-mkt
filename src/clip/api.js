// Llamadas a /api/clip.
// - Cliperos (/clip): su propia sesión (clip_token), que solo sirve aquí. Nunca una cuenta de Supabase.
// - Agencia (pestaña Clipping de Roster): la sesión de Roster. En el modo local de prueba (sin Supabase), un encabezado de prueba.
const CLAVE_CLIPERO = 'clip_token'
const leer = k => { try { return localStorage.getItem(k) } catch { return null } }
const guardar = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { /* sin almacenamiento */ } }
export const tokenClipero = () => leer(CLAVE_CLIPERO)
export const setTokenClipero = t => guardar(CLAVE_CLIPERO, t)
export const modoLocal = import.meta.env.DEV && !import.meta.env.VITE_SUPABASE_URL

export async function llamar(accion, datos = {}, { como = 'clipero' } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (como === 'clipero' && tokenClipero()) headers['X-Clip-Token'] = tokenClipero()
  if (como === 'admin') {
    if (modoLocal) headers['X-Clip-Dev-Admin'] = '1'
    else {
      const supabase = (await import('../lib/supabaseClient')).default
      const s = (await supabase.auth.getSession()).data.session
      if (s) headers.Authorization = `Bearer ${s.access_token}`
    }
  }
  const r = await fetch('/api/clip', { method: 'POST', headers, body: JSON.stringify({ accion, datos }) })
  const j = await r.json().catch(() => ({ error: 'El servidor no respondió bien. Intenta de nuevo.' }))
  if (!r.ok) throw Object.assign(new Error(j.error || 'Error'), { status: r.status })
  return j
}
export const admin = (accion, datos) => llamar(accion, datos, { como: 'admin' })

// ───── Formatos ─────
export const num = v => Number(v || 0).toLocaleString('es-CL')
export const clp = v => '$' + num(v)
export const compacto = v => {
  const x = Number(v || 0)
  if (x >= 1e6) return (x / 1e6).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + 'M'
  if (x >= 1e3) return (x / 1e3).toLocaleString('es-CL', { maximumFractionDigits: 0 }) + 'K'
  return String(x)
}
export const fecha = v => v ? new Date(String(v).length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }) : '—'
export const fechaLarga = v => v ? new Date(String(v).length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }) : '—'
export const hace = v => {
  if (!v) return ''
  const m = Math.round((Date.now() - new Date(v)) / 60000)
  if (m < 1) return 'recién'
  if (m < 60) return `hace ${m} min`
  if (m < 1440) return `hace ${Math.round(m / 60)} h`
  return `hace ${Math.round(m / 1440)} d`
}
export const linkInvitacion = token => `${window.location.origin}/clip/i/${token}`
