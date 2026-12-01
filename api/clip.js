import pg from 'pg'
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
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

const supabaseAuth = createClient(process.env.VITE_SUPABASE_URL || 'http://localhost', process.env.VITE_SUPABASE_ANON_KEY || 'x')
let poolCache = null
const pool = () => poolCache ??= new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false }, max: 1 })
const secreto = () => process.env.CLIP_SESSION_SECRET?.length >= 32 ? process.env.CLIP_SESSION_SECRET
  : createHash('sha256').update('kolinset-clip:' + (process.env.SUPABASE_DB_URL || '')).digest('base64url')

const ADMIN_OK_MS = 2 * 60 * 1000
const admins = new Map() // token → { email, vence }
async function emailAdmin(req) {
  const h = req.headers.authorization || ''
  if (!h.startsWith('Bearer ')) return null
  const token = h.slice(7)
  const c = admins.get(token)
  if (c && c.vence > Date.now()) return c.email
  const { data, error } = await supabaseAuth.auth.getUser(token)
  if (error || !data?.user) return null
  if (admins.size > 200) admins.clear()
  admins.set(token, { email: data.user.email, vence: Date.now() + ADMIN_OK_MS })
  return data.user.email
}

// Para la tarea diaria de api/resumen-diario.js: views de Tokchart de las campañas activas, avisos y plazos
export async function cronClip(db) {
  const ahora = new Date(), tc = crearTokchart(process.env.TOKCHART_API_TOKEN)
  const ids = (await db.query(`SELECT id FROM clip_campanas WHERE estado IN ('publicada','cerrada') AND reporte_url IS NOT NULL`)).rows.map(r => r.id)
  for (const id of ids) await sincronizarViews(db, tc, id, ahora, { forzar: true })
  await mantenimiento(db, ahora)
  return ids.length
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!process.env.SUPABASE_DB_URL) return res.status(503).json({ error: 'Falta SUPABASE_DB_URL en Vercel.' })
  const { accion, datos } = req.body || {}
  if (typeof accion !== 'string') return res.status(400).json({ error: 'Falta la acción' })
  const db = pool(), ahora = new Date(), clave = secreto()
  try {
    const sesion = await resolverSesion(db, { adminEmail: await emailAdmin(req), clipToken: req.headers['x-clip-token'], secreto: clave, ahora })
    const tc = crearTokchart(process.env.TOKCHART_API_TOKEN)
    return res.status(200).json(await ejecutarClip(accion, datos, { db, sesion, ahora, secreto: clave, tc, expand: expandTikTok, dev: false }))
  } catch (e) {
    if (e instanceof ErrorClip) return res.status(e.status).json({ error: e.message })
    if (/clip_\w+" does not exist/.test(e.message)) return res.status(503).json({ error: 'Falta correr supabase/clip.sql en Supabase.' })
    console.error('clip', accion, e)
    return res.status(500).json({ error: 'Error del servidor. Intenta de nuevo.' })
  }
}
