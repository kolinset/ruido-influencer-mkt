import pg from 'pg'
import { adminDeReq } from './_sesion.js'
import { obtenerMetricas } from './_metricas.js'

// Métricas de una campaña o de una canción de Social Boost, leídas del reporte público de Tokchart.
// Se usa desde el portal y la propuesta (sin login) y desde Roster.
// No necesita ninguna tarea programada: cuando alguien abre la campaña, si los datos
// tienen más de 30 minutos se vuelven a leer de Tokchart; si no, se muestran los guardados.

export const config = { maxDuration: 30 }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false }, max: 1 })

const esAdmin = async req => !!(await adminDeReq(req))

// Sin sesión de Roster hay que traer el link secreto de quien mira (propuesta, reporte o portal del cliente).
async function tieneAcceso(esCancion, id, acceso) {
  if (typeof acceso !== 'string' || !acceso || acceso.length > 200) return false
  const sql = esCancion
    ? `SELECT 1 FROM client_tokens ct JOIN clients cl ON cl.id = ct.client_id
        WHERE ct.token = $2 AND ct.activo = true AND cl.eliminado_at IS NULL AND cl.social_boost_activo = true
          AND EXISTS (SELECT 1 FROM sb_canciones WHERE id = $1)`
    : `SELECT 1 FROM campaigns ac WHERE ac.id = $1 AND (
          (ac.share_token = $2 AND ac.share_active = true)
          OR EXISTS (SELECT 1 FROM client_tokens ct JOIN clients cl ON cl.id = ct.client_id
                     WHERE ct.token = $2 AND ct.activo = true AND cl.eliminado_at IS NULL AND ct.client_id = ac.client_id)
          OR EXISTS (SELECT 1 FROM report_tokens rt WHERE rt.token = $2 AND rt.activo = true AND rt.campaign_id = ac.id))`
  const { rows } = await pool.query(sql, [id, acceso])
  return rows.length > 0
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  const { campaign_id, cancion_id, forzar, acceso } = req.body || {}
  const esCancion = !!cancion_id
  const id = esCancion ? cancion_id : campaign_id
  if (!UUID_RE.test(id || '')) return res.status(400).json({ error: esCancion ? 'Canción inválida' : 'Campaña inválida' })
  try {
    // "Actualizar ahora" desde Roster: solo con sesión, y como mínimo 1 minuto entre lecturas
    const admin = await esAdmin(req)
    if (!admin && !(await tieneAcceso(esCancion, id, acceso))) return res.status(404).json({ error: esCancion ? 'Canción no encontrada' : 'Campaña no encontrada' })
    const forzado = forzar ? admin : false
    const r = await obtenerMetricas(pool, esCancion ? { cancion_id: id } : { campaign_id: id }, { forzado })
    if (!r) return res.status(404).json({ error: esCancion ? 'Canción no encontrada' : 'Campaña no encontrada' })
    return res.status(200).json(r)
  } catch (e) {
    console.error('metricas error:', e.message)
    return res.status(500).json({ error: 'Error del servidor' })
  }
}
