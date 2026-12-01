import { adminDeReq } from './_sesion.js'
import { expandTikTok, isTikTokHost } from './_tiktok.js'

// Convierte links móviles de TikTok al link de escritorio. Solo para usuarios logueados.

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })

  if (!(await adminDeReq(req))) return res.status(401).json({ error: 'Sesión inválida o expirada. Iniciá sesión de nuevo.' })

  const url = req.body?.url
  if (!url || typeof url !== 'string') return res.status(400).json({ error: 'Falta el link' })
  const clean = url.trim()
  if (!isTikTokHost(clean)) return res.status(400).json({ error: 'Solo se aceptan links de TikTok' })

  try {
    const result = await expandTikTok(clean)
    if (!result) return res.status(422).json({ error: 'No se pudo resolver el link' })
    return res.status(200).json({ result })
  } catch (err) {
    return res.status(500).json({ error: err.name === 'AbortError' || err.name === 'TimeoutError' ? 'TikTok tardó demasiado' : err.message })
  }
}
