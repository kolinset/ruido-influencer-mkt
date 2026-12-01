import { usuarioAdmin } from './_sesion.js'
import pg from 'pg'
import { PUBLIC_QUERIES } from './_publicQueries.js'

// Pool de conexión a Postgres. SUPABASE_DB_URL es server-only (sin
// prefijo VITE_), así que nunca se incluye en el bundle que baja al
// navegador — es la única pieza que reemplaza a la vieja VITE_DATABASE_URL.
const pool = new pg.Pool({
  connectionString: process.env.SUPABASE_DB_URL,
  ssl: { rejectUnauthorized: false },
  max: 1, // funciones serverless: una conexión corta por invocación
})

function hasMultipleStatements(text) {
  // Bloquea intentos de "apilar" varias sentencias en una sola consulta
  const withoutStrings = text.replace(/\$\$[\s\S]*?\$\$|'[^']*'/g, '')
  return withoutStrings.trim().replace(/;\s*$/, '').includes(';')
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' })
  }

  const { name, text, params } = req.body || {}
  let sqlText

  if (name !== undefined) {
    // Páginas públicas: solo pueden pedir consultas de la lista aprobada, por nombre.
    if (typeof name !== 'string' || !Object.hasOwn(PUBLIC_QUERIES, name)) {
      return res.status(400).json({ error: 'Consulta desconocida' })
    }
    sqlText = PUBLIC_QUERIES[name]
  } else {
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: 'Falta la consulta' })
    }
    if (hasMultipleStatements(text)) {
      return res.status(400).json({ error: 'No se permite más de una sentencia por consulta' })
    }
    // Cualquier consulta escrita a mano (leer, crear, editar o borrar) exige sesión de alguien de la agencia (ver _sesion.js)
    const authHeader = req.headers.authorization || ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
    if (!token) {
      return res.status(401).json({ error: 'No autorizado. Iniciá sesión de nuevo.' })
    }
    if (!(await usuarioAdmin(token))) {
      return res.status(401).json({ error: 'Sesión inválida o expirada. Iniciá sesión de nuevo.' })
    }
    sqlText = text
  }

  try {
    const result = await pool.query(sqlText, Array.isArray(params) ? params : [])
    return res.status(200).json({ rows: result.rows })
  } catch (e) {
    console.error('DB error:', name || 'sql', e.message)
    // Las páginas públicas nunca ven el mensaje de la base (daría pistas de cómo está armada).
    // Datos mal formados (código 22xxx) o parámetros que no calzan (08P01) son culpa de quien llama → 400.
    if (name !== undefined) {
      const malPedida = /^22/.test(e.code || '') || e.code === '08P01'
      return res.status(malPedida ? 400 : 500).json({ error: malPedida ? 'Consulta inválida' : 'Error del servidor' })
    }
    return res.status(500).json({ error: e.message })
  }
}
