import pg from 'pg'
import { createHash } from 'node:crypto'
import { adminDeReq, listaAdmins } from './_sesion.js'
import { ejecutarClip, resolverSesion, mantenimiento, sincronizarViews, ErrorClip } from './_clip.js'
import { crearTokchart } from './_tokchartClip.js'
import { expandTikTok } from './_tiktok.js'

// Clipping con cliperos. POST { accion, datos }
// - La agencia (pestaña "Clipping" de Roster) manda su sesión de Roster: Authorization: Bearer <token de Supabase>.
// - Los cliperos (/clip) mandan su propia sesión en X-Clip-Token; solo sirve para las acciones de aquí.
// Usa las variables que Roster ya tiene: SUPABASE_DB_URL y TOKCHART_API_TOKEN.
// Opcional: CLIP_SESSION_SECRET (si no está, la clave para firmar sesiones se deriva de SUPABASE_DB_URL).
// La tarea diaria (avisos, plazos y views) corre dentro de api/resumen-diario.js con cronClip().

export const config = { maxDuration: 60 }

let poolCache = null
const pool = () => poolCache ??= new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false }, max: 1 })
const secreto = () => process.env.CLIP_SESSION_SECRET?.length >= 32 ? process.env.CLIP_SESSION_SECRET
  : createHash('sha256').update('kolinset-clip:' + (process.env.SUPABASE_DB_URL || '')).digest('base64url')

// Para la tarea diaria de api/resumen-diario.js: views de Tokchart de las campañas activas, avisos y plazos
export async function cronClip(db) {
  const ahora = new Date(), tc = crearTokchart(process.env.TOKCHART_API_TOKEN)
  const ids = (await db.query(`SELECT id FROM clip_campanas WHERE estado IN ('publicada','cerrada') AND reporte_url IS NOT NULL`)).rows.map(r => r.id)
  for (const id of ids) await sincronizarViews(db, tc, id, ahora, { forzar: true })
  await mantenimiento(db, ahora)
  return ids.length
}

// IP de quien llama (Vercel pone la real en x-forwarded-for / x-real-ip), para el límite de intentos
const ipDe = req => String(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || '').trim().slice(0, 64)

// Configuración de Supabase Auth (pública): ¿está abierto el registro? ¿se confirma el email?
async function revisarAuth() {
  const url = process.env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_ANON_KEY
  const r = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`Supabase respondió ${r.status}`)
  const j = await r.json()
  const proveedores = Object.entries(j.external || {}).filter(([k, v]) => v === true && k !== 'email').map(([k]) => k)
  return { registro_abierto: !j.disable_signup, confirma_email: !j.mailer_autoconfirm, proveedores, admin_emails: listaAdmins().length }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!process.env.SUPABASE_DB_URL) return res.status(503).json({ error: 'Falta SUPABASE_DB_URL en Vercel.' })
  const { accion, datos } = req.body || {}
  if (typeof accion !== 'string') return res.status(400).json({ error: 'Falta la acción' })
  const db = pool(), ahora = new Date(), clave = secreto()
  try {
    const sesion = await resolverSesion(db, { adminEmail: (await adminDeReq(req))?.email, clipToken: req.headers['x-clip-token'], secreto: clave, ahora })
    const tc = crearTokchart(process.env.TOKCHART_API_TOKEN)
    return res.status(200).json(await ejecutarClip(accion, datos, { db, sesion, ahora, secreto: clave, tc, expand: expandTikTok, dev: false, ip: ipDe(req), revisarAuth }))
  } catch (e) {
    if (e instanceof ErrorClip) return res.status(e.status).json({ error: e.message })
    if (/clip_intentos" does not exist/.test(e.message)) return res.status(503).json({ error: 'Falta correr supabase/seguridad.sql en Supabase.' })
    if (/column "(motivo_rechazo|rechazado_at|whatsapp_boletas)" does not exist/.test(e.message)) return res.status(503).json({ error: 'Falta correr supabase/clip-v2.sql en Supabase.' })
    if (/clip_\w+" does not exist/.test(e.message)) return res.status(503).json({ error: 'Falta correr supabase/clip.sql en Supabase.' })
    console.error('clip', accion, e)
    return res.status(500).json({ error: 'Error del servidor. Intenta de nuevo.' })
  }
}
