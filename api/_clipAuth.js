// Cuentas (cliperos y agencia): contraseñas con scrypt y sesiones firmadas (HMAC).
// (El "_" al inicio evita que Vercel lo exponga como ruta.)
import { scrypt, randomBytes, timingSafeEqual, createHmac } from 'node:crypto'

const scryptAsync = (pass, salt) => new Promise((ok, mal) => scrypt(pass, salt, 64, (e, k) => e ? mal(e) : ok(k)))

export async function hashPassword(pass) {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64')}$${(await scryptAsync(pass, salt)).toString('base64')}`
}

export async function verificarPassword(pass, guardado) {
  const [tipo, salt, hash] = String(guardado || '').split('$')
  if (tipo !== 'scrypt' || !salt || !hash) return false
  const a = await scryptAsync(pass, Buffer.from(salt, 'base64')), b = Buffer.from(hash, 'base64')
  return a.length === b.length && timingSafeEqual(a, b)
}

const DIAS_SESION = 60
const b64 = s => Buffer.from(s).toString('base64url')
const firma = (datos, secreto) => createHmac('sha256', secreto).update(datos).digest('base64url')

// Token: base64url({id, v, t, exp}).firma   (t = 'clipero' | 'admin')
export function crearToken({ id, version, tipo = 'clipero' }, secreto, ahora = Date.now()) {
  const datos = b64(JSON.stringify({ id, v: version, t: tipo, exp: ahora + DIAS_SESION * 86400000 }))
  return `${datos}.${firma(datos, secreto)}`
}

export function leerToken(token, secreto, ahora = Date.now()) {
  const [datos, f] = String(token || '').split('.')
  if (!datos || !f) return null
  const esperado = Buffer.from(firma(datos, secreto)), recibido = Buffer.from(f)
  if (esperado.length !== recibido.length || !timingSafeEqual(esperado, recibido)) return null
  try {
    const p = JSON.parse(Buffer.from(datos, 'base64url').toString())
    return p.exp > ahora && p.id ? { id: p.id, version: p.v, tipo: p.t || 'clipero' } : null
  } catch { return null }
}

export const nuevoTokenInvitacion = () => randomBytes(9).toString('base64url')
