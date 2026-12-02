// Plataforma de Clipping (lado cliperos): reglas y acciones.
// Pestaña "Clipping" de Roster (agencia) y páginas públicas /clip (cliperos).
// No sabe de HTTP: recibe la base (pg Pool o PGlite), quién pide y qué acción. Lo usan api/clip.js
// (Vercel), el servidor local de prueba (dev/clipDev.js) y las pruebas (api/_clip.test.js).
// Tokchart (ctx.tc): leer() lee el reporte público (siempre disponible); crear()/actualizar() necesitan TOKCHART_API_TOKEN.
// (El "_" al inicio evita que Vercel lo exponga como ruta.)
import { hashPassword, verificarPassword, crearToken, leerToken, nuevoTokenInvitacion } from './_clipAuth.js'
import { isValidTikTokUrl, parseVideo } from './_tiktok.js'
import { isTokchartReportUrl } from './_tokchartReport.js'
import { uuidDeReporteTT } from './_tokchartApi.js'

export class ErrorClip extends Error {
  constructor(message, status = 400) { super(message); this.status = status }
}
const falla = (m, s) => { throw new ErrorClip(m, s) }

const q = async (db, text, params = []) => (await db.query(text, params)).rows
const uno = async (db, text, params) => (await q(db, text, params))[0]
const n = v => v == null ? null : Number(v)
// Texto limpio: sin caracteres de control (salvo saltos de línea), recortado
const texto = (v, max = 2000) => String(v ?? '').replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim().slice(0, max)
const usuarioTikTok = v => texto(v, 60).replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, '').slice(0, 30)
const linkWeb = (v, que) => { const u = texto(v, 500); if (u && !/^https:\/\/[^\s]+$/i.test(u)) falla(`${que} debe ser un link que empiece con https://`); return u }
const MAX_LINKS = 30
const telefonoLimpio = t => texto(t, 30).replace(/[^\d+ ()-]/g, '').trim()
const telefonoValido = t => t.replace(/\D/g, '').length >= 8
// Saca los links de un texto pegado (uno por línea, separados por espacios, comas o punto y coma)
const linksDelTexto = t => {
  const todos = String(t || '').split(/[\s,;"]+/).map(x => x.trim()).filter(Boolean)
  const links = todos.filter(x => /^https?:\/\//i.test(x))
  return links.length ? links : todos.slice(0, 1) // un link sin https:// igual se revisa (y se avisa si no sirve)
}
const MAX_PASS = 200
const entero = (v, { min = 0, max = 1e12 } = {}) => {
  const x = Math.round(Number(String(v ?? '').replace(/[.\s$]/g, '').replace(',', '.')))
  return Number.isFinite(x) && x >= min && x <= max ? x : null
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuid = (v, que = 'Identificador') => UUID_RE.test(String(v || '')) ? String(v) : falla(`${que} inválido`)
const DIA = 86400000

// ───── Fechas (Chile) ─────
export function fechaChile(fecha) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha)
}
// Viernes de la misma semana (lunes a domingo). Si ya pasó el viernes (sábado o domingo), el siguiente.
export function viernesDePago(fechaISO) {
  const d = new Date(fechaISO + 'T12:00:00Z')
  const dia = d.getUTCDay() // 0 domingo … 6 sábado
  const suma = dia <= 5 ? 5 - dia : 6
  return new Date(d.getTime() + suma * DIA).toISOString().slice(0, 10)
}
export const brutoBoleta = (liquido, retencionPct) => Math.round(Number(liquido) / (1 - Number(retencionPct) / 100))
export const metaPorClipero = (metaTotal, slots) => Math.ceil(Number(metaTotal) / Number(slots))

const OCUPA = `('activa','meta_lograda','pagada')`

async function notificar(db, { cuenta_id = null, participacion_id = null, tipo, texto: t, ahora }) {
  await db.query('INSERT INTO clip_notificaciones (cuenta_id, participacion_id, tipo, texto, created_at) VALUES ($1,$2,$3,$4,$5)',
    [cuenta_id, participacion_id, tipo, t, ahora.toISOString()])
}

// Guarda las views acumuladas del clipero en el día (Chile), para el gráfico de evolución
async function registrarDiario(db, participacionId, ahora) {
  await db.query(`INSERT INTO clip_views_diarias (participacion_id, fecha, views)
    VALUES ($1, $2, COALESCE((SELECT SUM(views) FROM clip_videos WHERE participacion_id = $1 AND estado = 'ok'), 0))
    ON CONFLICT (participacion_id, fecha) DO UPDATE SET views = EXCLUDED.views`, [participacionId, fechaChile(ahora)])
}

// ───── Límite de intentos (login y registro) ─────
// Cuenta intentos en clip_intentos en una ventana de tiempo; si se pasa del máximo, frena con 429.
async function limitar(db, claves, { max, minutos, ahora, mensaje }) {
  const desde = new Date(ahora.getTime() - minutos * 60000).toISOString()
  for (const clave of claves) {
    const { n: hechos } = await uno(db, 'SELECT COUNT(*)::int AS n FROM clip_intentos WHERE clave = $1 AND created_at > $2', [clave, desde])
    if (n(hechos) >= max) falla(mensaje || `Demasiados intentos. Espera ${minutos} minutos y vuelve a probar.`, 429)
  }
}
const anotarIntento = (db, claves, ahora) => Promise.all(claves.map(c => db.query('INSERT INTO clip_intentos (clave, created_at) VALUES ($1, $2)', [c, ahora.toISOString()])))

// ───── Lecturas compartidas ─────
const COLS_CAMPANA = `c.id, c.nombre, c.artista, c.cancion, c.descripcion, c.requisitos, c.audio_url, c.plataforma,
  c.meta_views, c.slots, c.pago_clipero, c.duracion_dias, c.inactividad_dias, c.estado, c.invite_token,
  c.reporte_url, c.views_sync_at, c.sync_error, c.created_at`

function campanaPublica(c) {
  return {
    id: c.id, nombre: c.nombre, artista: c.artista, cancion: c.cancion, descripcion: c.descripcion, requisitos: c.requisitos,
    audio_url: c.audio_url, plataforma: c.plataforma, meta_views: n(c.meta_views), slots: n(c.slots), pago_clipero: n(c.pago_clipero),
    meta_clipero: metaPorClipero(c.meta_views, c.slots), duracion_dias: n(c.duracion_dias), inactividad_dias: n(c.inactividad_dias),
    estado: c.estado, cupos_ocupados: n(c.cupos_ocupados ?? 0), cupos_libres: Math.max(0, n(c.slots) - n(c.cupos_ocupados ?? 0)),
  }
}

const SQL_PARTICIPACIONES = `
  SELECT p.id, p.campana_id, p.cuenta_id, p.estado, p.mensaje, p.meta_views, p.pago, p.solicitada_at, p.aceptada_at, p.vence_at,
         p.meta_lograda_at, p.pago_programado::text AS pago_programado, p.boleta_numero, p.boleta_url, p.boleta_at, p.pagado_at,
         p.incumplida_at, p.motivo_incumplimiento, p.aviso_inactividad_at,
         c.nombre AS campana_nombre, c.artista, c.cancion, c.inactividad_dias, c.duracion_dias, c.requisitos, c.audio_url, c.estado AS campana_estado,
         a.nombre AS clipero_nombre, a.email AS clipero_email, a.tiktok_usuario, a.telefono, a.rut, a.banco, a.tipo_cuenta, a.numero_cuenta, a.titular,
         COALESCE((SELECT SUM(v.views) FROM clip_videos v WHERE v.participacion_id = p.id AND v.estado = 'ok'), 0) AS views,
         (SELECT COUNT(*) FROM clip_videos v WHERE v.participacion_id = p.id AND v.estado = 'ok') AS videos,
         (SELECT COUNT(*) FROM clip_videos v WHERE v.participacion_id = p.id AND v.estado = 'eliminado') AS videos_eliminados,
         (SELECT COUNT(*) FROM clip_videos v WHERE v.participacion_id = p.id AND v.estado = 'rechazado') AS videos_rechazados,
         (SELECT MAX(v.created_at) FROM clip_videos v WHERE v.participacion_id = p.id AND v.estado <> 'rechazado') AS ultimo_video_at
  FROM clip_participaciones p
  JOIN clip_campanas c ON c.id = p.campana_id
  JOIN clip_cuentas a ON a.id = p.cuenta_id`

function armarParticipacion(r, ahora, retencion) {
  const views = n(r.views), meta = n(r.meta_views)
  const ultimaActividad = r.ultimo_video_at || r.aceptada_at
  const diasSinPublicar = ultimaActividad ? Math.floor((ahora - new Date(ultimaActividad)) / DIA) : null
  const activa = r.estado === 'activa'
  return {
    id: r.id, campana_id: r.campana_id, cuenta_id: r.cuenta_id, estado: r.estado, mensaje: r.mensaje,
    meta_views: meta, pago: n(r.pago), views, videos: n(r.videos), videos_eliminados: n(r.videos_eliminados), videos_rechazados: n(r.videos_rechazados),
    progreso: meta ? Math.min(1, views / meta) : 0,
    solicitada_at: r.solicitada_at, aceptada_at: r.aceptada_at, vence_at: r.vence_at, meta_lograda_at: r.meta_lograda_at,
    pago_programado: r.pago_programado, boleta_numero: r.boleta_numero, boleta_url: r.boleta_url, boleta_at: r.boleta_at,
    pagado_at: r.pagado_at, incumplida_at: r.incumplida_at, motivo_incumplimiento: r.motivo_incumplimiento,
    aviso_inactividad_at: r.aviso_inactividad_at, ultimo_video_at: r.ultimo_video_at,
    dias_restantes: activa && r.vence_at ? Math.max(0, Math.ceil((new Date(r.vence_at) - ahora) / DIA)) : null,
    dias_sin_publicar: activa ? diasSinPublicar : null,
    inactivo: activa && diasSinPublicar != null && diasSinPublicar >= n(r.inactividad_dias),
    boleta_bruto: r.pago != null && retencion != null ? brutoBoleta(r.pago, retencion) : null,
    campana: { nombre: r.campana_nombre, artista: r.artista, cancion: r.cancion, requisitos: r.requisitos, audio_url: r.audio_url,
      estado: r.campana_estado, inactividad_dias: n(r.inactividad_dias), duracion_dias: n(r.duracion_dias) },
    clipero: { nombre: r.clipero_nombre, email: r.clipero_email, tiktok_usuario: r.tiktok_usuario, telefono: r.telefono,
      rut: r.rut, banco: r.banco, tipo_cuenta: r.tipo_cuenta, numero_cuenta: r.numero_cuenta, titular: r.titular },
  }
}

const ajustes = db => uno(db, 'SELECT razon_social, rut, giro, direccion, email_boletas, whatsapp_boletas, retencion_pct FROM clip_ajustes WHERE id = 1')
  .then(a => a ? { ...a, retencion_pct: n(a.retencion_pct) } : { razon_social: '', rut: '', giro: '', direccion: '', email_boletas: '', whatsapp_boletas: '', retencion_pct: 15.25 })

async function videosDe(db, participacionIds) {
  if (!participacionIds.length) return {}
  const rows = await q(db, `SELECT id, participacion_id, url, video_id, handle, views, likes, comments, shares, saves, thumb, publicado, estado, eliminado_at, motivo_rechazo, rechazado_at, views_at, created_at
    FROM clip_videos WHERE participacion_id = ANY($1::uuid[]) ORDER BY created_at DESC`, [participacionIds])
  const out = {}
  for (const v of rows) (out[v.participacion_id] ??= []).push({ ...v, views: n(v.views), likes: n(v.likes), comments: n(v.comments), shares: n(v.shares), saves: n(v.saves) })
  return out
}

// ───── Reglas automáticas ─────
// ¿Llegó a su meta? Pasa a "meta lograda" y se programa el pago para el viernes de esa semana.
async function evaluarMeta(db, participacionId, ahora) {
  const p = await uno(db, `SELECT p.id, p.cuenta_id, p.estado, p.meta_views, c.nombre,
      COALESCE((SELECT SUM(views) FROM clip_videos v WHERE v.participacion_id = p.id AND v.estado = 'ok'), 0) AS views
    FROM clip_participaciones p JOIN clip_campanas c ON c.id = p.campana_id WHERE p.id = $1`, [participacionId])
  if (!p || p.estado !== 'activa' || n(p.views) < n(p.meta_views)) return false
  const viernes = viernesDePago(fechaChile(ahora))
  await db.query(`UPDATE clip_participaciones SET estado = 'meta_lograda', meta_lograda_at = $2, pago_programado = $3 WHERE id = $1 AND estado = 'activa'`,
    [p.id, ahora.toISOString(), viernes])
  await notificar(db, { cuenta_id: p.cuenta_id, participacion_id: p.id, tipo: 'meta', ahora,
    texto: `¡Lograste la meta de "${p.nombre}"! Sube tu boleta de honorarios para recibir el pago el viernes ${viernes}. Recuerda: no borres tus videos, eso es incumplimiento y se pierde el pago.` })
  await notificar(db, { participacion_id: p.id, tipo: 'meta', ahora, texto: `Un clipero llegó a la meta en "${p.nombre}". Pago programado para el viernes ${viernes}.` })
  return true
}

// Plazo vencido sin meta → incumplimiento. Sin publicar hace N días → aviso (máximo uno al día).
export async function mantenimiento(db, ahora) {
  // Los intentos de login de hace más de un día ya no sirven
  await db.query('DELETE FROM clip_intentos WHERE created_at < $1', [new Date(ahora.getTime() - DIA).toISOString()]).catch(() => {})
  const activas = await q(db, `${SQL_PARTICIPACIONES} WHERE p.estado = 'activa'`)
  for (const r of activas) {
    const p = armarParticipacion(r, ahora, null)
    if (p.views >= p.meta_views) { await evaluarMeta(db, p.id, ahora); continue }
    if (r.vence_at && new Date(r.vence_at) < ahora) {
      await db.query(`UPDATE clip_participaciones SET estado = 'incumplida', incumplida_at = $2, motivo_incumplimiento = $3 WHERE id = $1 AND estado = 'activa'`,
        [p.id, ahora.toISOString(), 'No llegó a la meta dentro del plazo'])
      await notificar(db, { cuenta_id: p.cuenta_id, participacion_id: p.id, tipo: 'incumplimiento', ahora,
        texto: `Se terminó el plazo de "${p.campana.nombre}" sin llegar a la meta (${p.views.toLocaleString('es-CL')} de ${p.meta_views.toLocaleString('es-CL')} views). La campaña queda como incumplida y no corresponde pago.` })
      await notificar(db, { participacion_id: p.id, tipo: 'incumplimiento', ahora, texto: `${p.clipero.nombre} no llegó a la meta de "${p.campana.nombre}" en el plazo.` })
      continue
    }
    const yaAvisado = r.aviso_inactividad_at && (ahora - new Date(r.aviso_inactividad_at)) < DIA
    if (p.inactivo && !yaAvisado) {
      await db.query('UPDATE clip_participaciones SET aviso_inactividad_at = $2 WHERE id = $1', [p.id, ahora.toISOString()])
      await notificar(db, { cuenta_id: p.cuenta_id, participacion_id: p.id, tipo: 'inactividad', ahora,
        texto: `Llevas ${p.dias_sin_publicar} días sin publicar en "${p.campana.nombre}". Puedes ser sacado de la campaña por inactividad, lo que es incumplimiento y no se paga nada. ¡Sube un video!` })
      await notificar(db, { participacion_id: p.id, tipo: 'inactividad', ahora, texto: `${p.clipero.nombre} lleva ${p.dias_sin_publicar} días sin publicar en "${p.campana.nombre}".` })
    }
  }
}

// Video borrado: si ya había logrado la meta, es incumplimiento (la agencia lo confirma).
async function marcarEliminado(db, videoId, ahora) {
  const v = await uno(db, `SELECT v.id, v.url, v.participacion_id, p.cuenta_id, p.estado, c.nombre, a.nombre AS clipero
    FROM clip_videos v JOIN clip_participaciones p ON p.id = v.participacion_id JOIN clip_campanas c ON c.id = p.campana_id
    JOIN clip_cuentas a ON a.id = p.cuenta_id WHERE v.id = $1 AND v.estado = 'ok'`, [videoId])
  if (!v) return
  await db.query(`UPDATE clip_videos SET estado = 'eliminado', eliminado_at = $2 WHERE id = $1`, [v.id, ahora.toISOString()])
  const trasMeta = v.estado === 'meta_lograda' || v.estado === 'pagada'
  await notificar(db, { cuenta_id: v.cuenta_id, participacion_id: v.participacion_id, tipo: 'video_eliminado', ahora,
    texto: trasMeta
      ? `Uno de tus videos de "${v.nombre}" ya no está disponible. Borrar videos después de lograr la meta es incumplimiento y se pierde el pago. Si fue un error, vuelve a subirlo y avísanos.`
      : `Uno de tus videos de "${v.nombre}" ya no está disponible y dejó de sumar views.` })
  await notificar(db, { participacion_id: v.participacion_id, tipo: trasMeta ? 'incumplimiento' : 'video_eliminado', ahora,
    texto: trasMeta ? `${v.clipero} borró un video de "${v.nombre}" después de lograr la meta (posible incumplimiento).` : `Un video de ${v.clipero} en "${v.nombre}" ya no está disponible.` })
}

// ───── Tokchart: el reporte de la campaña mide las views de todos los videos ─────
async function linksDeCampana(db, campanaId) {
  return (await q(db, `SELECT v.url FROM clip_videos v JOIN clip_participaciones p ON p.id = v.participacion_id
    WHERE p.campana_id = $1 AND v.estado = 'ok' ORDER BY v.created_at`, [campanaId])).map(r => r.url) // también los de incumplidos: siguen sumando a la campaña del artista
}

async function enviarLinksATokchart(db, tc, campanaId) {
  if (!tc?.crear) return
  const c = await uno(db, 'SELECT id, nombre, artista, cancion, tokchart_uuid FROM clip_campanas WHERE id = $1', [campanaId])
  const links = await linksDeCampana(db, campanaId)
  try {
    if (!c.tokchart_uuid) {
      if (!links.length) return
      const r = await tc.crear(`[Clipping cliperos] ${[c.artista, c.cancion].filter(Boolean).join(' - ') || c.nombre}`.slice(0, 255), links)
      await db.query(`UPDATE clip_campanas SET tokchart_uuid = $2, reporte_url = $3, sync_error = '' WHERE id = $1`, [c.id, r.uuid, r.url])
    } else {
      // Tokchart reemplaza la lista con lo que recibe: siempre se manda completa
      await tc.actualizar(c.tokchart_uuid, links)
      await db.query(`UPDATE clip_campanas SET sync_error = '' WHERE id = $1`, [c.id])
    }
  } catch (e) {
    await db.query('UPDATE clip_campanas SET sync_error = $2 WHERE id = $1', [c.id, String(e.message).slice(0, 300)])
  }
}

export async function sincronizarViews(db, tc, campanaId, ahora, { forzar = false } = {}) {
  const c = await uno(db, 'SELECT id, reporte_url, views_sync_at FROM clip_campanas WHERE id = $1', [campanaId])
  if (!c || !tc?.leer || !c.reporte_url) return { sincronizado: false }
  if (!forzar && c.views_sync_at && (ahora - new Date(c.views_sync_at)) < 30 * 60000) return { sincronizado: false, reciente: true }
  let posts
  try { posts = await tc.leer(c.reporte_url) } catch (e) {
    await db.query('UPDATE clip_campanas SET sync_error = $2 WHERE id = $1', [c.id, String(e.message).slice(0, 300)])
    return { sincronizado: false, error: e.message }
  }
  const porId = new Map(posts.map(p => [String(p.video_id), p]))
  const videos = await q(db, `SELECT v.id, v.video_id, v.visto_en_reporte, v.participacion_id FROM clip_videos v
    JOIN clip_participaciones p ON p.id = v.participacion_id WHERE p.campana_id = $1 AND v.estado = 'ok'`, [c.id])
  const tocadas = new Set()
  for (const v of videos) {
    const p = porId.get(String(v.video_id))
    if (p) {
      await db.query(`UPDATE clip_videos SET views = $2, likes = $3, comments = $4, shares = $5, saves = $6, thumb = $7, publicado = $8,
        visto_en_reporte = true, views_at = $9 WHERE id = $1`,
        [v.id, p.views || 0, p.likes || 0, p.comments || 0, p.shares || 0, p.saves || 0, p.thumb || '', p.fecha || '', ahora.toISOString()])
      tocadas.add(v.participacion_id)
    } else if (v.visto_en_reporte) {
      await marcarEliminado(db, v.id, ahora) // estaba en el reporte y desapareció
    }
  }
  await db.query(`UPDATE clip_campanas SET views_sync_at = $2, sync_error = '' WHERE id = $1`, [c.id, ahora.toISOString()])
  for (const id of tocadas) { await registrarDiario(db, id, ahora); await evaluarMeta(db, id, ahora) }
  return { sincronizado: true, videos: videos.length, encontrados: tocadas.size }
}

// ───── Sesión ─────
// La agencia entra con su sesión de Roster (adminEmail lo resuelve api/clip.js con Supabase).
// Los cliperos tienen su propia cuenta y NUNCA una de Supabase: en Roster cualquier sesión de Supabase puede hacer consultas libres.
export async function resolverSesion(db, { adminEmail, clipToken, secreto, ahora }) {
  if (adminEmail) return { tipo: 'admin', email: adminEmail }
  if (!clipToken || !secreto) return null
  const t = leerToken(clipToken, secreto, ahora.getTime())
  if (!t || !UUID_RE.test(t.id)) return null
  if (t.tipo !== 'clipero') return null
  const cuenta = await uno(db, 'SELECT id, nombre, email, bloqueada, sesion_version FROM clip_cuentas WHERE id = $1', [t.id])
  if (!cuenta || cuenta.bloqueada || n(cuenta.sesion_version) !== n(t.version)) return null
  return { tipo: 'clipero', cuenta }
}

const PERFIL = 'id, nombre, email, tiktok_usuario, telefono, rut, banco, tipo_cuenta, numero_cuenta, titular, created_at'

// ───── Acciones ─────
const PUBLICAS = {
  async invitacion(db, { token }) {
    const c = await uno(db, `SELECT ${COLS_CAMPANA}, (SELECT COUNT(*) FROM clip_participaciones p WHERE p.campana_id = c.id AND p.estado IN ${OCUPA}) AS cupos_ocupados
      FROM clip_campanas c WHERE c.invite_token = $1 AND c.estado <> 'borrador'`, [texto(token, 64)])
    if (!c) falla('Esta invitación no existe o ya no está activa.', 404)
    return { campana: campanaPublica(c) }
  },

  async registro(db, d, ctx) {
    const porIp = [`registro:ip:${ctx.ip || '?'}`]
    await limitar(db, porIp, { max: 5, minutos: 60, ahora: ctx.ahora, mensaje: 'Se crearon demasiadas cuentas desde esta conexión. Prueba en una hora.' })
    const nombre = texto(d.nombre, 120), email = texto(d.email, 200).toLowerCase(), password = String(d.password || '')
    const tiktok = usuarioTikTok(d.tiktok_usuario)
    if (!nombre) falla('Escribe tu nombre.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) falla('El email no es válido.')
    if (password.length < 8) falla('La contraseña debe tener al menos 8 caracteres.')
    if (password.length > MAX_PASS) falla('La contraseña es demasiado larga.')
    if (!tiktok) falla('Escribe tu usuario de TikTok.')
    const telefono = telefonoLimpio(d.telefono)
    if (!telefonoValido(telefono)) falla('Escribe tu número de WhatsApp (ej: +56 9 1234 5678).')
    if (await uno(db, 'SELECT 1 FROM clip_cuentas WHERE email = $1', [email])) falla('Ya existe una cuenta con ese email. Inicia sesión.', 409)
    const inv = d.invite_token ? await uno(db, `SELECT id FROM clip_campanas WHERE invite_token = $1 AND estado <> 'borrador'`, [texto(d.invite_token, 64)]) : null
    const cuenta = await uno(db, `INSERT INTO clip_cuentas (nombre, email, pass_hash, tiktok_usuario, telefono, invitado_por, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, sesion_version`,
      [nombre, email, await hashPassword(password), tiktok, telefono, inv?.id || null, ctx.ahora.toISOString()])
    await anotarIntento(db, porIp, ctx.ahora)
    let postulacion = null
    if (inv) {
      try { postulacion = await CLIPERO.postular(db, { campana_id: inv.id, mensaje: texto(d.mensaje, 1000) }, { ...ctx, sesion: { tipo: 'clipero', cuenta } }) }
      catch (e) { if (!(e instanceof ErrorClip)) throw e; postulacion = { error: e.message } }
    }
    return { token: crearToken({ id: cuenta.id, version: n(cuenta.sesion_version) }, ctx.secreto, ctx.ahora.getTime()), postulacion }
  },

  async login(db, d, ctx) {
    const email = texto(d.email, 200).toLowerCase(), password = String(d.password || '').slice(0, MAX_PASS)
    // Máximo 8 intentos fallidos por cuenta y 30 por conexión cada 15 minutos
    await limitar(db, [`login:email:${email}`], { max: 8, minutos: 15, ahora: ctx.ahora })
    await limitar(db, [`login:ip:${ctx.ip || '?'}`], { max: 30, minutos: 15, ahora: ctx.ahora })
    const c = await uno(db, 'SELECT id, pass_hash, bloqueada, sesion_version FROM clip_cuentas WHERE email = $1', [email])
    const ok = c ? await verificarPassword(password, c.pass_hash) : await verificarPassword('x', 'scrypt$AAAA$AAAA')
    if (!c || !ok) {
      await anotarIntento(db, [`login:email:${email}`, `login:ip:${ctx.ip || '?'}`], ctx.ahora)
      falla('Email o contraseña incorrectos.', 401)
    }
    if (c.bloqueada) falla('Tu cuenta está bloqueada. Escríbenos para revisarla.', 403)
    return { token: crearToken({ id: c.id, version: n(c.sesion_version) }, ctx.secreto, ctx.ahora.getTime()) }
  },
}

const CLIPERO = {
  async yo(db, _d, { sesion }) {
    const perfil = await uno(db, `SELECT ${PERFIL} FROM clip_cuentas WHERE id = $1`, [sesion.cuenta.id])
    const { sin_leer } = await uno(db, 'SELECT COUNT(*)::int AS sin_leer FROM clip_notificaciones WHERE cuenta_id = $1 AND NOT leida', [sesion.cuenta.id])
    return { perfil, sin_leer: n(sin_leer), datos_pago_completos: !!(perfil.rut && perfil.banco && perfil.numero_cuenta && perfil.titular) }
  },

  async feed(db, _d, { sesion }) {
    const rows = await q(db, `SELECT ${COLS_CAMPANA},
        (SELECT COUNT(*) FROM clip_participaciones p WHERE p.campana_id = c.id AND p.estado IN ${OCUPA}) AS cupos_ocupados,
        (SELECT estado FROM clip_participaciones p WHERE p.campana_id = c.id AND p.cuenta_id = $1) AS mi_estado
      FROM clip_campanas c WHERE c.estado = 'publicada' ORDER BY c.created_at DESC`, [sesion.cuenta.id])
    return { campanas: rows.map(c => ({ ...campanaPublica(c), mi_estado: c.mi_estado || null })) }
  },

  async postular(db, d, { sesion, ahora }) {
    const id = uuid(d.campana_id, 'Campaña')
    const c = await uno(db, `SELECT c.id, c.nombre, c.estado, c.slots,
      (SELECT COUNT(*) FROM clip_participaciones p WHERE p.campana_id = c.id AND p.estado IN ${OCUPA}) AS ocupados FROM clip_campanas c WHERE c.id = $1`, [id])
    if (!c || c.estado !== 'publicada') falla('Esta campaña no está recibiendo postulaciones.')
    if (n(c.ocupados) >= n(c.slots)) falla('La campaña ya no tiene cupos disponibles.')
    if (await uno(db, 'SELECT 1 FROM clip_participaciones WHERE campana_id = $1 AND cuenta_id = $2', [id, sesion.cuenta.id])) falla('Ya postulaste a esta campaña.', 409)
    const p = await uno(db, `INSERT INTO clip_participaciones (campana_id, cuenta_id, mensaje, solicitada_at) VALUES ($1,$2,$3,$4) RETURNING id`,
      [id, sesion.cuenta.id, texto(d.mensaje, 1000), ahora.toISOString()])
    await notificar(db, { participacion_id: p.id, tipo: 'solicitud', ahora, texto: `${sesion.cuenta.nombre} postuló a "${c.nombre}".` })
    return { ok: true, participacion_id: p.id }
  },

  async mis_campanas(db, _d, { sesion, ahora, tc }) {
    const ids = (await q(db, `SELECT DISTINCT campana_id FROM clip_participaciones WHERE cuenta_id = $1 AND estado IN ${OCUPA}`, [sesion.cuenta.id])).map(r => r.campana_id)
    for (const id of ids) await sincronizarViews(db, tc, id, ahora)
    await mantenimiento(db, ahora)
    const aj = await ajustes(db)
    const rows = await q(db, `${SQL_PARTICIPACIONES} WHERE p.cuenta_id = $1 ORDER BY p.solicitada_at DESC`, [sesion.cuenta.id])
    const vids = await videosDe(db, rows.map(r => r.id))
    return {
      participaciones: rows.map(r => {
        const { clipero, ...p } = armarParticipacion(r, ahora, aj.retencion_pct)
        return { ...p, lista_videos: vids[r.id] || [] }
      }),
      boleta: { razon_social: aj.razon_social, rut: aj.rut, giro: aj.giro, direccion: aj.direccion, email: aj.email_boletas, whatsapp: aj.whatsapp_boletas, retencion_pct: aj.retencion_pct },
    }
  },

  // Un link (se mantiene por compatibilidad): mismos mensajes de error de siempre.
  async agregar_video(db, d, ctx) {
    const r = await CLIPERO.agregar_videos(db, { participacion_id: d.participacion_id, links: [d.url], uno: true }, ctx)
    return { ok: true, video_id: r.agregados[0].id, url: r.agregados[0].url }
  },

  // Varios links de una vez (pegados en un cuadro, como en las campañas de Roster). Hasta MAX_LINKS por envío.
  // Los que fallan no frenan a los demás: se devuelve qué se agregó, qué estaba repetido y qué no era válido.
  async agregar_videos(db, d, { sesion, ahora, tc, expand }) {
    const pid = uuid(d.participacion_id, 'Campaña')
    const p = await uno(db, `SELECT p.id, p.estado, p.campana_id FROM clip_participaciones p WHERE p.id = $1 AND p.cuenta_id = $2`, [pid, sesion.cuenta.id])
    if (!p) falla('No encontramos esa campaña.', 404)
    if (p.estado !== 'activa') falla(p.estado === 'solicitada' ? 'Tu postulación todavía no fue aceptada.' : 'Esta campaña ya no recibe videos tuyos.')
    const crudos = Array.isArray(d.links) ? d.links : linksDelTexto(d.texto)
    const links = [...new Set(crudos.map(l => texto(l, 500)).filter(Boolean))]
    if (!links.length) falla('Pega el link del video.')
    if (links.length > MAX_LINKS) falla(`Puedes agregar hasta ${MAX_LINKS} links por vez.`)

    // Links cortos (vt.tiktok.com…) → link completo, de a 4 en paralelo
    const resueltos = []
    for (let i = 0; i < links.length; i += 4) {
      resueltos.push(...await Promise.all(links.slice(i, i + 4).map(async url => {
        if (!isValidTikTokUrl(url) && expand) { try { url = (await expand(url)) || url } catch { /* se valida abajo */ } }
        return url
      })))
    }

    const agregados = [], repetidos = [], invalidos = []
    const vistos = new Set()
    for (let i = 0; i < links.length; i++) {
      const url = resueltos[i]
      if (!isValidTikTokUrl(url)) {
        if (d.uno) falla('El link no es un video de TikTok válido (ej: https://www.tiktok.com/@usuario/video/123…).')
        invalidos.push(links[i]); continue
      }
      const { handle, video_id } = parseVideo(url)
      const previo = vistos.has(video_id) ? {} : await uno(db, 'SELECT estado, motivo_rechazo FROM clip_videos WHERE video_id = $1', [video_id])
      if (previo) {
        if (d.uno) falla(previo.estado === 'rechazado' ? `Ese video fue rechazado: ${previo.motivo_rechazo}` : 'Ese video ya fue subido.', 409)
        repetidos.push(links[i]); continue
      }
      vistos.add(video_id)
      const limpio = `https://www.tiktok.com/@${handle}/video/${video_id}`
      const v = await uno(db, `INSERT INTO clip_videos (participacion_id, url, video_id, handle, created_at) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT DO NOTHING RETURNING id`, [p.id, limpio, video_id, handle, ahora.toISOString()])
      if (!v) { repetidos.push(links[i]); continue }
      agregados.push({ id: v.id, url: limpio })
    }
    if (agregados.length) {
      await db.query('UPDATE clip_participaciones SET aviso_inactividad_at = NULL WHERE id = $1', [p.id])
      await enviarLinksATokchart(db, tc, p.campana_id)
    }
    return { ok: true, agregados, repetidos, invalidos }
  },

  // Solo antes de lograr la meta (p. ej. un link equivocado). Después, borrar es incumplimiento.
  async quitar_video(db, d, { sesion, tc }) {
    const v = await uno(db, `SELECT v.id, v.estado AS video_estado, p.estado, p.campana_id FROM clip_videos v JOIN clip_participaciones p ON p.id = v.participacion_id
      WHERE v.id = $1 AND p.cuenta_id = $2`, [uuid(d.video_id, 'Video'), sesion.cuenta.id])
    if (!v) falla('No encontramos ese video.', 404)
    if (v.estado !== 'activa') falla('Después de lograr la meta no se pueden quitar videos.')
    if (v.video_estado === 'rechazado') falla('Este video fue rechazado por la agencia y queda en tu lista para que veas el motivo.')
    await db.query('DELETE FROM clip_videos WHERE id = $1', [v.id])
    await enviarLinksATokchart(db, tc, v.campana_id)
    return { ok: true }
  },

  async guardar_perfil(db, d, { sesion }) {
    const campos = ['nombre', 'tiktok_usuario', 'telefono', 'rut', 'banco', 'tipo_cuenta', 'numero_cuenta', 'titular']
    const vals = campos.map(k => texto(d[k], 120))
    if (!vals[0]) falla('El nombre no puede quedar vacío.')
    vals[1] = usuarioTikTok(vals[1])
    vals[2] = telefonoLimpio(vals[2])
    if (!telefonoValido(vals[2])) falla('Tu número de WhatsApp es obligatorio (ej: +56 9 1234 5678).')
    vals[3] = vals[3].replace(/[^\dkK.-]/g, '')
    vals[6] = vals[6].replace(/[^\d-]/g, '')
    await db.query(`UPDATE clip_cuentas SET ${campos.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [sesion.cuenta.id, ...vals])
    return { ok: true }
  },

  async cambiar_password(db, d, { sesion, secreto, ahora }) {
    const clave = [`password:cuenta:${sesion.cuenta.id}`]
    await limitar(db, clave, { max: 5, minutos: 15, ahora })
    const c = await uno(db, 'SELECT pass_hash, sesion_version FROM clip_cuentas WHERE id = $1', [sesion.cuenta.id])
    if (!(await verificarPassword(String(d.actual || '').slice(0, MAX_PASS), c.pass_hash))) { await anotarIntento(db, clave, ahora); falla('La contraseña actual no es correcta.') }
    if (String(d.nueva || '').length < 8) falla('La nueva contraseña debe tener al menos 8 caracteres.')
    if (String(d.nueva).length > MAX_PASS) falla('La contraseña es demasiado larga.')
    const r = await uno(db, 'UPDATE clip_cuentas SET pass_hash = $2, sesion_version = sesion_version + 1 WHERE id = $1 RETURNING sesion_version',
      [sesion.cuenta.id, await hashPassword(String(d.nueva))])
    return { token: crearToken({ id: sesion.cuenta.id, version: n(r.sesion_version) }, secreto, ahora.getTime()) }
  },

  async subir_boleta(db, d, { sesion, ahora }) {
    const p = await uno(db, `SELECT p.id, p.estado, c.nombre FROM clip_participaciones p JOIN clip_campanas c ON c.id = p.campana_id
      WHERE p.id = $1 AND p.cuenta_id = $2`, [uuid(d.participacion_id, 'Campaña'), sesion.cuenta.id])
    if (!p) falla('No encontramos esa campaña.', 404)
    if (p.estado !== 'meta_lograda') falla(p.estado === 'pagada' ? 'Esta campaña ya fue pagada.' : 'La boleta se sube cuando logras la meta.')
    const numero = texto(d.numero, 40), url = linkWeb(d.url, 'El link de la boleta')
    if (!numero) falla('Escribe el número de la boleta.')
    const perfil = await uno(db, 'SELECT rut, banco, numero_cuenta, titular FROM clip_cuentas WHERE id = $1', [sesion.cuenta.id])
    if (!(perfil.rut && perfil.banco && perfil.numero_cuenta && perfil.titular)) falla('Completa tus datos de pago en tu perfil antes de subir la boleta.')
    await db.query('UPDATE clip_participaciones SET boleta_numero = $2, boleta_url = $3, boleta_at = $4 WHERE id = $1', [p.id, numero, url, ahora.toISOString()])
    await notificar(db, { participacion_id: p.id, tipo: 'boleta', ahora, texto: `${sesion.cuenta.nombre} subió su boleta N° ${numero} de "${p.nombre}".` })
    return { ok: true }
  },

  async notificaciones(db, _d, { sesion }) {
    return { notificaciones: await q(db, 'SELECT id, tipo, texto, leida, created_at FROM clip_notificaciones WHERE cuenta_id = $1 ORDER BY created_at DESC LIMIT 50', [sesion.cuenta.id]) }
  },

  async leer_notificaciones(db, _d, { sesion }) {
    await db.query('UPDATE clip_notificaciones SET leida = true WHERE cuenta_id = $1 AND NOT leida', [sesion.cuenta.id])
    return { ok: true }
  },
}

const ADMIN = {
  async admin_resumen(db, _d, { ahora }) {
    await mantenimiento(db, ahora)
    const campanas = await q(db, `SELECT ${COLS_CAMPANA},
        (SELECT COUNT(*) FROM clip_participaciones p WHERE p.campana_id = c.id AND p.estado IN ${OCUPA}) AS cupos_ocupados,
        (SELECT COUNT(*) FROM clip_participaciones p WHERE p.campana_id = c.id AND p.estado = 'solicitada') AS solicitudes,
        (SELECT COUNT(*) FROM clip_participaciones p WHERE p.campana_id = c.id AND p.estado = 'meta_lograda') AS por_pagar,
        COALESCE((SELECT SUM(v.views) FROM clip_videos v JOIN clip_participaciones p ON p.id = v.participacion_id
          WHERE p.campana_id = c.id AND v.estado = 'ok' AND p.estado IN ${OCUPA}), 0) AS views
      FROM clip_campanas c ORDER BY (c.estado = 'finalizada'), c.created_at DESC`)
    const avisos = await q(db, `SELECT n.id, n.tipo, n.texto, n.leida, n.created_at, p.campana_id FROM clip_notificaciones n
      LEFT JOIN clip_participaciones p ON p.id = n.participacion_id WHERE n.cuenta_id IS NULL ORDER BY n.created_at DESC LIMIT 40`)
    return {
      campanas: campanas.map(c => ({ ...campanaPublica(c), invite_token: c.invite_token, solicitudes: n(c.solicitudes), por_pagar: n(c.por_pagar), views: n(c.views), created_at: c.created_at })),
      avisos,
    }
  },

  async admin_campana(db, d, { ahora, tc }) {
    const id = uuid(d.id, 'Campaña')
    await sincronizarViews(db, tc, id, ahora)
    await mantenimiento(db, ahora)
    const c = await uno(db, `SELECT ${COLS_CAMPANA}, (SELECT COUNT(*) FROM clip_participaciones p WHERE p.campana_id = c.id AND p.estado IN ${OCUPA}) AS cupos_ocupados
      FROM clip_campanas c WHERE c.id = $1`, [id])
    if (!c) falla('Campaña no encontrada', 404)
    const aj = await ajustes(db)
    const rows = await q(db, `${SQL_PARTICIPACIONES} WHERE p.campana_id = $1 ORDER BY p.solicitada_at`, [id])
    const vids = await videosDe(db, rows.map(r => r.id))
    return {
      campana: { ...campanaPublica(c), invite_token: c.invite_token, reporte_url: c.reporte_url, views_sync_at: c.views_sync_at, sync_error: c.sync_error },
      participaciones: rows.map(r => ({ ...armarParticipacion(r, ahora, aj.retencion_pct), lista_videos: vids[r.id] || [] })),
      tokchart: { api: !!tc?.crear },
    }
  },

  async guardar_campana(db, d) {
    const nombre = texto(d.nombre, 200)
    const meta = entero(d.meta_views, { min: 1 }), slots = entero(d.slots, { min: 1, max: 500 }), pago = entero(d.pago_clipero)
    const dur = entero(d.duracion_dias ?? 30, { min: 1, max: 365 }), inac = entero(d.inactividad_dias ?? 3, { min: 1, max: 60 })
    if (!nombre) falla('Ponle nombre a la campaña.')
    if (!meta) falla('La meta de views debe ser un número mayor a 0.')
    if (!slots) falla('Los cupos deben ser entre 1 y 500.')
    if (pago == null) falla('El pago por clipero debe ser un número.')
    if (!dur || !inac) falla('Revisa el plazo y los días de inactividad.')
    const estado = ['borrador', 'publicada', 'cerrada', 'finalizada'].includes(d.estado) ? d.estado : 'borrador'
    const vals = [nombre, texto(d.artista, 120), texto(d.cancion, 120), texto(d.descripcion, 4000), texto(d.requisitos, 4000), linkWeb(d.audio_url, 'El link del sonido'), meta, slots, pago, dur, inac, estado]
    if (d.id) {
      const id = uuid(d.id, 'Campaña')
      const { ocupados } = await uno(db, `SELECT COUNT(*) AS ocupados FROM clip_participaciones WHERE campana_id = $1 AND estado IN ${OCUPA}`, [id])
      if (slots < n(ocupados)) falla(`Ya hay ${n(ocupados)} cliperos trabajando: los cupos no pueden ser menos.`)
      const r = await uno(db, `UPDATE clip_campanas SET nombre=$2, artista=$3, cancion=$4, descripcion=$5, requisitos=$6, audio_url=$7, meta_views=$8, slots=$9,
        pago_clipero=$10, duracion_dias=$11, inactividad_dias=$12, estado=$13 WHERE id = $1 RETURNING id`, [id, ...vals])
      if (!r) falla('Campaña no encontrada', 404)
      return { id: r.id }
    }
    const r = await uno(db, `INSERT INTO clip_campanas (nombre, artista, cancion, descripcion, requisitos, audio_url, meta_views, slots, pago_clipero, duracion_dias, inactividad_dias, estado, invite_token)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [...vals, nuevoTokenInvitacion()])
    return { id: r.id }
  },

  async cambiar_estado_campana(db, d) {
    const estado = ['borrador', 'publicada', 'cerrada', 'finalizada'].includes(d.estado) ? d.estado : falla('Estado inválido')
    await db.query('UPDATE clip_campanas SET estado = $2 WHERE id = $1', [uuid(d.id, 'Campaña'), estado])
    return { ok: true }
  },

  // Borra la campaña con sus postulaciones, videos y avisos. No se puede si hay cliperos esperando su pago.
  async borrar_campana(db, d) {
    const id = uuid(d.id, 'Campaña')
    const c = await uno(db, `SELECT c.id, (SELECT COUNT(*) FROM clip_participaciones p WHERE p.campana_id = c.id AND p.estado = 'meta_lograda') AS por_pagar
      FROM clip_campanas c WHERE c.id = $1`, [id])
    if (!c) falla('No encontramos esa campaña.', 404)
    const porPagar = n(c.por_pagar)
    if (porPagar) falla(`Esta campaña tiene ${porPagar} pago${porPagar > 1 ? 's' : ''} pendiente${porPagar > 1 ? 's' : ''}. Márcalo${porPagar > 1 ? 's' : ''} como pagado${porPagar > 1 ? 's' : ''} (o saca a esos cliperos) antes de borrarla.`)
    await db.query('DELETE FROM clip_campanas WHERE id = $1', [id])
    return { ok: true }
  },

  async nueva_invitacion(db, d) {
    const r = await uno(db, 'UPDATE clip_campanas SET invite_token = $2 WHERE id = $1 RETURNING invite_token', [uuid(d.id, 'Campaña'), nuevoTokenInvitacion()])
    return { invite_token: r?.invite_token }
  },

  async responder_solicitud(db, d, { ahora }) {
    const p = await uno(db, `SELECT p.id, p.estado, p.cuenta_id, c.id AS campana_id, c.nombre, c.meta_views, c.slots, c.pago_clipero, c.duracion_dias,
      (SELECT COUNT(*) FROM clip_participaciones x WHERE x.campana_id = c.id AND x.estado IN ${OCUPA}) AS ocupados
      FROM clip_participaciones p JOIN clip_campanas c ON c.id = p.campana_id WHERE p.id = $1`, [uuid(d.id, 'Solicitud')])
    if (!p || p.estado !== 'solicitada') falla('Esta solicitud ya fue respondida.', 409)
    if (!d.aceptar) {
      await db.query(`UPDATE clip_participaciones SET estado = 'rechazada' WHERE id = $1`, [p.id])
      await notificar(db, { cuenta_id: p.cuenta_id, participacion_id: p.id, tipo: 'rechazo', ahora, texto: `Esta vez no quedaste en "${p.nombre}". ¡Revisa el feed, hay más campañas!` })
      return { ok: true }
    }
    if (n(p.ocupados) >= n(p.slots)) falla('La campaña ya tiene todos sus cupos ocupados. Súbele los cupos para aceptar a más cliperos.')
    const meta = metaPorClipero(p.meta_views, p.slots)
    const vence = new Date(ahora.getTime() + n(p.duracion_dias) * DIA)
    await db.query(`UPDATE clip_participaciones SET estado = 'activa', aceptada_at = $2, vence_at = $3, meta_views = $4, pago = $5 WHERE id = $1`,
      [p.id, ahora.toISOString(), vence.toISOString(), meta, n(p.pago_clipero)])
    await notificar(db, { cuenta_id: p.cuenta_id, participacion_id: p.id, tipo: 'aceptado', ahora,
      texto: `¡Quedaste en "${p.nombre}"! Tu meta: ${meta.toLocaleString('es-CL')} views en ${n(p.duracion_dias)} días, con los videos que quieras. Pago al cumplir: $${n(p.pago_clipero).toLocaleString('es-CL')}.` })
    return { ok: true }
  },

  async marcar_incumplida(db, d, { ahora }) {
    const p = await uno(db, `SELECT p.id, p.estado, p.cuenta_id, c.nombre FROM clip_participaciones p JOIN clip_campanas c ON c.id = p.campana_id WHERE p.id = $1`, [uuid(d.id)])
    if (!p || !['activa', 'meta_lograda'].includes(p.estado)) falla('Solo se puede marcar incumplimiento a un clipero trabajando o por pagar.')
    const motivo = texto(d.motivo, 300) || 'Incumplimiento'
    await db.query(`UPDATE clip_participaciones SET estado = 'incumplida', incumplida_at = $2, motivo_incumplimiento = $3 WHERE id = $1`, [p.id, ahora.toISOString(), motivo])
    await notificar(db, { cuenta_id: p.cuenta_id, participacion_id: p.id, tipo: 'incumplimiento', ahora,
      texto: `Fuiste sacado de "${p.nombre}": ${motivo}. Por incumplimiento no corresponde pago.` })
    return { ok: true }
  },

  async marcar_pagada(db, d, { ahora }) {
    const p = await uno(db, `SELECT p.id, p.estado, p.cuenta_id, p.pago, p.boleta_numero, c.nombre FROM clip_participaciones p JOIN clip_campanas c ON c.id = p.campana_id WHERE p.id = $1`, [uuid(d.id)])
    if (!p || p.estado !== 'meta_lograda') falla('Solo se paga a cliperos que lograron la meta.')
    if (!p.boleta_numero && !d.sin_boleta) falla('El clipero todavía no sube su boleta de honorarios.')
    await db.query(`UPDATE clip_participaciones SET estado = 'pagada', pagado_at = $2 WHERE id = $1`, [p.id, ahora.toISOString()])
    await notificar(db, { cuenta_id: p.cuenta_id, participacion_id: p.id, tipo: 'pago', ahora,
      texto: `Te pagamos $${n(p.pago).toLocaleString('es-CL')} por "${p.nombre}". ¡Gracias! Recuerda mantener tus videos publicados.` })
    return { ok: true }
  },

  async set_views(db, d, { ahora }) {
    const views = entero(d.views)
    if (views == null) falla('Views inválidas')
    const v = await uno(db, 'UPDATE clip_videos SET views = $2, views_at = $3 WHERE id = $1 RETURNING participacion_id', [uuid(d.video_id, 'Video'), views, ahora.toISOString()])
    if (!v) falla('Video no encontrado', 404)
    await registrarDiario(db, v.participacion_id, ahora)
    await evaluarMeta(db, v.participacion_id, ahora)
    return { ok: true }
  },

  async marcar_video_eliminado(db, d, { ahora }) {
    await marcarEliminado(db, uuid(d.video_id, 'Video'), ahora)
    return { ok: true }
  },

  // Restaurar sirve para un video marcado como borrado y también para deshacer un rechazo
  async restaurar_video(db, d, { ahora, tc }) {
    const v = await uno(db, `UPDATE clip_videos SET estado = 'ok', eliminado_at = NULL, motivo_rechazo = '', rechazado_at = NULL WHERE id = $1
      RETURNING participacion_id, (SELECT campana_id FROM clip_participaciones WHERE id = participacion_id) AS campana_id`, [uuid(d.video_id, 'Video')])
    if (v) { await enviarLinksATokchart(db, tc, v.campana_id); await evaluarMeta(db, v.participacion_id, ahora) }
    return { ok: true }
  },

  // Rechazar: deja de sumar views, sale del reporte de Tokchart y el clipero ve el link con el motivo.
  async rechazar_video(db, d, { ahora, tc }) {
    const motivo = texto(d.motivo, 300)
    if (!motivo) falla('Escribe el motivo del rechazo (lo ve el clipero).')
    const v = await uno(db, `SELECT v.id, v.url, v.estado AS video_estado, v.participacion_id, p.cuenta_id, p.campana_id, p.estado, p.meta_views, c.nombre
      FROM clip_videos v JOIN clip_participaciones p ON p.id = v.participacion_id JOIN clip_campanas c ON c.id = p.campana_id WHERE v.id = $1`, [uuid(d.video_id, 'Video')])
    if (!v) falla('No encontramos ese video.', 404)
    if (v.video_estado === 'rechazado') falla('Ese video ya está rechazado.')
    await db.query(`UPDATE clip_videos SET estado = 'rechazado', motivo_rechazo = $2, rechazado_at = $3 WHERE id = $1`, [v.id, motivo, ahora.toISOString()])
    await enviarLinksATokchart(db, tc, v.campana_id)
    // Si con esto ya no llega a la meta (y todavía no se le paga), vuelve a "trabajando"
    let volvio = false
    if (v.estado === 'meta_lograda') {
      const { views } = await uno(db, `SELECT COALESCE(SUM(views), 0) AS views FROM clip_videos WHERE participacion_id = $1 AND estado = 'ok'`, [v.participacion_id])
      if (n(views) < n(v.meta_views)) {
        await db.query(`UPDATE clip_participaciones SET estado = 'activa', meta_lograda_at = NULL, pago_programado = NULL WHERE id = $1 AND estado = 'meta_lograda'`, [v.participacion_id])
        volvio = true
      }
    }
    await notificar(db, { cuenta_id: v.cuenta_id, participacion_id: v.participacion_id, tipo: 'video_rechazado', ahora,
      texto: `Rechazamos uno de tus videos de "${v.nombre}": ${motivo}. Ese video no suma views.${volvio ? ' Con esto todavía no llegas a tu meta: sigue subiendo videos.' : ''}` })
    return { ok: true, volvio_a_activa: volvio }
  },

  async sincronizar(db, d, { tc, ahora }) {
    const id = uuid(d.id, 'Campaña')
    await enviarLinksATokchart(db, tc, id)
    const c = await uno(db, 'SELECT reporte_url, sync_error FROM clip_campanas WHERE id = $1', [id])
    if (!c?.reporte_url) falla(c?.sync_error || (tc?.crear ? 'Todavía no hay videos para crear el reporte en Tokchart.' : 'Vincula el reporte de Tokchart de esta campaña (o configura TOKCHART_API_TOKEN para crearlo solo).'))
    const r = await sincronizarViews(db, tc, id, ahora, { forzar: true })
    if (r.error) falla(`Tokchart: ${r.error}`, 502)
    return r
  },

  // Pegar el link de un reporte de Tokchart ya creado (https://tokchart.com/campaigns/<uuid>)
  async vincular_reporte(db, d, { tc, ahora }) {
    const id = uuid(d.id, 'Campaña'), url = texto(d.url, 300).replace(/\/$/, '')
    if (!url) {
      await db.query(`UPDATE clip_campanas SET reporte_url = NULL, tokchart_uuid = NULL, views_sync_at = NULL WHERE id = $1`, [id])
      return { ok: true }
    }
    const uuidTT = uuidDeReporteTT(url)
    if (!uuidTT || !isTokchartReportUrl(url)) falla('Pega el link público del reporte de TikTok en Tokchart (https://tokchart.com/campaigns/…).')
    await db.query(`UPDATE clip_campanas SET reporte_url = $2, tokchart_uuid = $3, views_sync_at = NULL, sync_error = '' WHERE id = $1`, [id, url, uuidTT])
    // Si hay token de API, se le mandan los links de los cliperos a ese reporte
    await enviarLinksATokchart(db, tc, id)
    const r = await sincronizarViews(db, tc, id, ahora, { forzar: true })
    if (r.error) falla(`Quedó vinculado, pero Tokchart respondió: ${r.error}`, 502)
    return { ok: true, ...r }
  },

  // Métricas de la campaña: totales, evolución diaria, ranking de cliperos y mejores videos
  async admin_metricas(db, d, { ahora, tc }) {
    const id = uuid(d.id, 'Campaña')
    await sincronizarViews(db, tc, id, ahora)
    const t = await uno(db, `SELECT COALESCE(SUM(v.views),0) AS views, COALESCE(SUM(v.likes),0) AS likes, COALESCE(SUM(v.comments),0) AS comments,
        COALESCE(SUM(v.shares),0) AS shares, COALESCE(SUM(v.saves),0) AS saves, COUNT(v.id) AS videos
      FROM clip_videos v JOIN clip_participaciones p ON p.id = v.participacion_id WHERE p.campana_id = $1 AND v.estado = 'ok'`, [id])
    const total = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, n(v)]))
    total.engagement = total.views ? (total.likes + total.comments + total.shares + total.saves) / total.views : null
    // Evolución: por cada día, la suma de lo último registrado de cada clipero hasta ese día
    const dias = await q(db, `WITH f AS (SELECT DISTINCT fecha FROM clip_views_diarias d JOIN clip_participaciones p ON p.id = d.participacion_id WHERE p.campana_id = $1)
      SELECT f.fecha::text AS fecha, COALESCE(SUM((SELECT d2.views FROM clip_views_diarias d2 WHERE d2.participacion_id = p.id AND d2.fecha <= f.fecha ORDER BY d2.fecha DESC LIMIT 1)), 0) AS views
      FROM f CROSS JOIN clip_participaciones p WHERE p.campana_id = $1 GROUP BY f.fecha ORDER BY f.fecha`, [id])
    const cliperos = await q(db, `SELECT p.id, a.nombre, a.tiktok_usuario, p.estado, p.meta_views,
        COALESCE(SUM(v.views) FILTER (WHERE v.estado = 'ok'), 0) AS views, COUNT(v.id) FILTER (WHERE v.estado = 'ok') AS videos,
        COALESCE(SUM(v.likes + v.comments + v.shares + v.saves) FILTER (WHERE v.estado = 'ok'), 0) AS interacciones
      FROM clip_participaciones p JOIN clip_cuentas a ON a.id = p.cuenta_id LEFT JOIN clip_videos v ON v.participacion_id = p.id
      WHERE p.campana_id = $1 AND p.estado NOT IN ('solicitada','rechazada') GROUP BY p.id, a.id ORDER BY views DESC`, [id])
    const videos = await q(db, `SELECT v.id, v.url, v.handle, v.views, v.likes, v.comments, v.shares, v.saves, v.thumb, v.publicado, a.nombre AS clipero
      FROM clip_videos v JOIN clip_participaciones p ON p.id = v.participacion_id JOIN clip_cuentas a ON a.id = p.cuenta_id
      WHERE p.campana_id = $1 AND v.estado = 'ok' ORDER BY v.views DESC LIMIT 50`, [id])
    const c = await uno(db, 'SELECT reporte_url, views_sync_at, sync_error, meta_views FROM clip_campanas WHERE id = $1', [id])
    return {
      total, meta_views: n(c.meta_views), reporte_url: c.reporte_url, views_sync_at: c.views_sync_at, sync_error: c.sync_error,
      evolucion: dias.map(r => ({ fecha: r.fecha, views: n(r.views) })),
      cliperos: cliperos.map(r => ({ ...r, meta_views: n(r.meta_views), views: n(r.views), videos: n(r.videos), interacciones: n(r.interacciones) })),
      videos: videos.map(v => ({ ...v, views: n(v.views), likes: n(v.likes), comments: n(v.comments), shares: n(v.shares), saves: n(v.saves) })),
    }
  },


  async admin_pagos(db, _d, { ahora }) {
    await mantenimiento(db, ahora)
    const aj = await ajustes(db)
    const rows = await q(db, `${SQL_PARTICIPACIONES} WHERE p.estado IN ('meta_lograda','pagada') ORDER BY (p.estado = 'pagada'), p.pago_programado, p.meta_lograda_at`)
    return { pagos: rows.map(r => armarParticipacion(r, ahora, aj.retencion_pct)), retencion_pct: aj.retencion_pct }
  },

  async admin_cliperos(db) {
    const rows = await q(db, `SELECT a.id, a.nombre, a.email, a.tiktok_usuario, a.telefono, a.rut, a.bloqueada, a.created_at, c.nombre AS invitado_por,
        (a.rut <> '' AND a.banco <> '' AND a.numero_cuenta <> '' AND a.titular <> '') AS datos_pago_completos,
        (SELECT COUNT(*) FROM clip_participaciones p WHERE p.cuenta_id = a.id AND p.estado IN ${OCUPA}) AS campanas,
        (SELECT COUNT(*) FROM clip_participaciones p WHERE p.cuenta_id = a.id AND p.estado IN ('meta_lograda','pagada')) AS cumplidas,
        (SELECT COUNT(*) FROM clip_participaciones p WHERE p.cuenta_id = a.id AND p.estado = 'incumplida') AS incumplidas,
        COALESCE((SELECT SUM(v.views) FROM clip_videos v JOIN clip_participaciones p ON p.id = v.participacion_id WHERE p.cuenta_id = a.id AND v.estado = 'ok'), 0) AS views,
        COALESCE((SELECT SUM(p.pago) FROM clip_participaciones p WHERE p.cuenta_id = a.id AND p.estado = 'pagada'), 0) AS pagado
      FROM clip_cuentas a LEFT JOIN clip_campanas c ON c.id = a.invitado_por ORDER BY a.created_at DESC`)
    return { cliperos: rows.map(r => ({ ...r, campanas: n(r.campanas), cumplidas: n(r.cumplidas), incumplidas: n(r.incumplidas), views: n(r.views), pagado: n(r.pagado) })) }
  },

  // Perfil completo de un clipero (pestaña Cliperos): sus datos, datos de pago y sus campañas
  async admin_clipero(db, d) {
    const a = await uno(db, `SELECT ${PERFIL}, bloqueada, (SELECT nombre FROM clip_campanas WHERE id = invitado_por) AS invitado_por FROM clip_cuentas WHERE id = $1`, [uuid(d.id, 'Clipero')])
    if (!a) falla('No encontramos a ese clipero.', 404)
    const campanas = await q(db, `SELECT p.id, p.estado, p.meta_views, p.pago, p.aceptada_at, p.pagado_at, p.motivo_incumplimiento, c.nombre,
        COALESCE((SELECT SUM(v.views) FROM clip_videos v WHERE v.participacion_id = p.id AND v.estado = 'ok'), 0) AS views,
        (SELECT COUNT(*) FROM clip_videos v WHERE v.participacion_id = p.id AND v.estado = 'ok') AS videos,
        (SELECT COUNT(*) FROM clip_videos v WHERE v.participacion_id = p.id AND v.estado = 'rechazado') AS rechazados
      FROM clip_participaciones p JOIN clip_campanas c ON c.id = p.campana_id WHERE p.cuenta_id = $1 ORDER BY p.solicitada_at DESC`, [a.id])
    return {
      clipero: { ...a, datos_pago_completos: !!(a.rut && a.banco && a.numero_cuenta && a.titular) },
      campanas: campanas.map(c => ({ ...c, meta_views: n(c.meta_views), pago: n(c.pago), views: n(c.views), videos: n(c.videos), rechazados: n(c.rechazados) })),
    }
  },

  async bloquear_clipero(db, d) {
    await db.query('UPDATE clip_cuentas SET bloqueada = $2, sesion_version = sesion_version + 1 WHERE id = $1', [uuid(d.id, 'Clipero'), !!d.bloquear])
    return { ok: true }
  },

  async ajustes(db) { return { ajustes: await ajustes(db) } },

  // Estado de seguridad (pestaña Ajustes): tablas sin RLS, permisos de la clave pública y registro público de Supabase
  async seguridad(db, _d, { revisarAuth }) {
    const sinRls = (await q(db, `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity ORDER BY tablename`)).map(r => r.tablename)
    const conPermisos = (await q(db, `SELECT DISTINCT table_name FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated') ORDER BY table_name`)).map(r => r.table_name)
    const intentos = !!(await uno(db, `SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'clip_intentos'`))
    const auth = revisarAuth ? await revisarAuth().catch(e => ({ error: e.message })) : null
    return { sin_rls: sinRls, con_permisos_publicos: conPermisos, limite_intentos: intentos, auth }
  },

  async guardar_ajustes(db, d) {
    const ret = Number(String(d.retencion_pct ?? '').replace(',', '.'))
    if (!Number.isFinite(ret) || ret < 0 || ret >= 100) falla('La retención debe ser un porcentaje entre 0 y 99.')
    await db.query(`UPDATE clip_ajustes SET razon_social=$1, rut=$2, giro=$3, direccion=$4, email_boletas=$5, whatsapp_boletas=$6, retencion_pct=$7, updated_at=now() WHERE id = 1`,
      [texto(d.razon_social, 200), texto(d.rut, 20), texto(d.giro, 200), texto(d.direccion, 300), texto(d.email_boletas, 200), telefonoLimpio(d.whatsapp_boletas), ret])
    return { ok: true }
  },

  async leer_avisos(db) {
    await db.query('UPDATE clip_notificaciones SET leida = true WHERE cuenta_id IS NULL AND NOT leida')
    return { ok: true }
  },
}

// Punto de entrada: ctx = { db, sesion, ahora, secreto, tc, expand, dev }
export async function ejecutarClip(accion, datos, ctx) {
  const d = datos && typeof datos === 'object' ? datos : {}
  if (accion === 'estado') return { dev: !!ctx.dev, sesion: ctx.sesion?.tipo || null }
  if (Object.hasOwn(PUBLICAS, accion)) return PUBLICAS[accion](ctx.db, d, ctx)
  if (Object.hasOwn(CLIPERO, accion)) {
    if (ctx.sesion?.tipo !== 'clipero') falla('Inicia sesión para continuar.', 401)
    return CLIPERO[accion](ctx.db, d, ctx)
  }
  if (Object.hasOwn(ADMIN, accion)) {
    if (ctx.sesion?.tipo !== 'admin') falla('Solo la agencia puede hacer esto.', 401)
    return ADMIN[accion](ctx.db, d, ctx)
  }
  falla('Acción desconocida', 404)
}
