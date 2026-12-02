// Pruebas de la plataforma de clipping contra un Postgres real en memoria (PGlite) con supabase/clip.sql.
import { describe, it, expect, beforeEach } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { ejecutarClip, resolverSesion, viernesDePago, brutoBoleta, metaPorClipero } from './_clip.js'

const SECRETO = 'x'.repeat(40)
const ESQUEMA = readFileSync(new URL('../supabase/clip.sql', import.meta.url), 'utf8')
const T0 = new Date('2026-12-01T15:00:00Z') // martes
const dias = d => new Date(T0.getTime() + d * 86400000)
let db

const admin = (accion, datos, ahora = T0) => ejecutarClip(accion, datos, { db, sesion: { tipo: 'admin', email: 'a@k.com' }, ahora, secreto: SECRETO, tc: null })
const anon = (accion, datos, ahora = T0) => ejecutarClip(accion, datos, { db, sesion: null, ahora, secreto: SECRETO, tc: null })
async function como(token, accion, datos, ahora = T0, tc = null) {
  const sesion = await resolverSesion(db, { clipToken: token, secreto: SECRETO, ahora })
  return ejecutarClip(accion, datos, { db, sesion, ahora, secreto: SECRETO, tc })
}
const nuevaCampana = (extra = {}) => admin('guardar_campana', { nombre: '[Clipping] "Kira" - "Luna"', artista: 'Kira', cancion: 'Luna', meta_views: 1000000, slots: 4, pago_clipero: 150000, estado: 'publicada', ...extra })
const registrar = (email, extra = {}) => anon('registro', { nombre: email.split('@')[0], email, password: 'clave-segura', tiktok_usuario: '@' + email.split('@')[0], telefono: '+56 9 1234 5678', ...extra })

beforeEach(async () => { db = new PGlite(); await db.exec(ESQUEMA) })

describe('cálculos', () => {
  it('meta por clipero = meta ÷ cupos (redondeado hacia arriba)', () => {
    expect(metaPorClipero(1000000, 4)).toBe(250000)
    expect(metaPorClipero(1000000, 3)).toBe(333334)
  })
  it('se paga el viernes de la misma semana; sábado y domingo pasan al siguiente', () => {
    expect(viernesDePago('2026-12-01')).toBe('2026-12-04') // martes
    expect(viernesDePago('2026-12-04')).toBe('2026-12-04') // viernes
    expect(viernesDePago('2026-12-05')).toBe('2026-12-11') // sábado
    expect(viernesDePago('2026-12-06')).toBe('2026-12-11') // domingo
  })
  it('bruto de la boleta según la retención', () => expect(brutoBoleta(150000, 15.25)).toBe(176991))
})

describe('flujo completo', () => {
  it('invitación → registro con postulación → aceptación → videos → meta → boleta → pago', async () => {
    const { id } = await nuevaCampana()
    const { campanas } = await admin('admin_resumen')
    const inv = await anon('invitacion', { token: campanas[0].invite_token })
    expect(inv.campana).toMatchObject({ meta_clipero: 250000, pago_clipero: 150000, cupos_libres: 4 })

    const { token, postulacion } = await registrar('cami@x.com', { invite_token: campanas[0].invite_token })
    expect(postulacion.ok).toBe(true)
    await expect(como(token, 'postular', { campana_id: id })).rejects.toThrow('Ya postulaste')

    // Todavía no aceptado: no puede subir videos
    let mis = await como(token, 'mis_campanas')
    const pid = mis.participaciones[0].id
    await expect(como(token, 'agregar_video', { participacion_id: pid, url: 'https://www.tiktok.com/@cami/video/111' })).rejects.toThrow('todavía no fue aceptada')

    await admin('responder_solicitud', { id: pid, aceptar: true })
    mis = await como(token, 'mis_campanas')
    expect(mis.participaciones[0]).toMatchObject({ estado: 'activa', meta_views: 250000, pago: 150000, dias_restantes: 30 })

    await como(token, 'agregar_video', { participacion_id: pid, url: 'https://www.tiktok.com/@cami/video/111?is_from_webapp=1' })
    await como(token, 'agregar_video', { participacion_id: pid, url: 'https://www.tiktok.com/@cami/video/222' })
    await expect(como(token, 'agregar_video', { participacion_id: pid, url: 'https://www.tiktok.com/@cami/video/222' })).rejects.toThrow('ya fue subido')
    await expect(como(token, 'agregar_video', { participacion_id: pid, url: 'https://youtube.com/x' })).rejects.toThrow('no es un video de TikTok')

    const det = await admin('admin_campana', { id })
    const [v1, v2] = det.participaciones[0].lista_videos
    await admin('set_views', { video_id: v1.id, views: 100000 })
    expect((await como(token, 'mis_campanas')).participaciones[0].estado).toBe('activa')
    await admin('set_views', { video_id: v2.id, views: 160000 }, dias(1)) // miércoles

    mis = await como(token, 'mis_campanas', {}, dias(1))
    expect(mis.participaciones[0]).toMatchObject({ estado: 'meta_lograda', views: 260000, pago_programado: '2026-12-04', boleta_bruto: 176991 })
    // Después de la meta no se pueden quitar videos
    await expect(como(token, 'quitar_video', { video_id: v1.id })).rejects.toThrow('no se pueden quitar')

    await expect(admin('marcar_pagada', { id: pid })).rejects.toThrow('boleta')
    await expect(como(token, 'subir_boleta', { participacion_id: pid, numero: '123' })).rejects.toThrow('datos de pago')
    await como(token, 'guardar_perfil', { nombre: 'Cami', tiktok_usuario: 'cami', rut: '11.111.111-1', banco: 'BancoEstado', tipo_cuenta: 'Cuenta RUT', numero_cuenta: '11111111', titular: 'Cami', telefono: '+56 9 1234 5678' })
    await como(token, 'subir_boleta', { participacion_id: pid, numero: '123', url: 'https://sii.cl/boleta/123' })
    await admin('marcar_pagada', { id: pid })
    const { pagos } = await admin('admin_pagos')
    expect(pagos[0]).toMatchObject({ estado: 'pagada', boleta_numero: '123' })
    const { notificaciones } = await como(token, 'notificaciones')
    expect(notificaciones.map(x => x.tipo)).toEqual(expect.arrayContaining(['aceptado', 'meta', 'pago']))
  })

  it('no acepta más cliperos que cupos', async () => {
    const { id } = await nuevaCampana({ slots: 1 })
    const a = await registrar('a@x.com'), b = await registrar('b@x.com')
    await como(a.token, 'postular', { campana_id: id }); await como(b.token, 'postular', { campana_id: id })
    const { participaciones: [pa, pb] } = await admin('admin_campana', { id })
    await admin('responder_solicitud', { id: pa.id, aceptar: true })
    await expect(admin('responder_solicitud', { id: pb.id, aceptar: true })).rejects.toThrow('cupos')
    const { campanas } = await como(b.token, 'feed')
    expect(campanas[0].cupos_libres).toBe(0)
  })

  it('avisa inactividad una vez al día y marca incumplida al vencer el plazo', async () => {
    const { id } = await nuevaCampana()
    const { token } = await registrar('c@x.com')
    await como(token, 'postular', { campana_id: id })
    const { participaciones: [p] } = await admin('admin_campana', { id })
    await admin('responder_solicitud', { id: p.id, aceptar: true })

    let mis = await como(token, 'mis_campanas', {}, dias(3))
    expect(mis.participaciones[0].inactivo).toBe(true)
    await como(token, 'mis_campanas', {}, dias(3.2))
    let { notificaciones } = await como(token, 'notificaciones')
    expect(notificaciones.filter(x => x.tipo === 'inactividad')).toHaveLength(1)

    mis = await como(token, 'mis_campanas', {}, dias(31))
    expect(mis.participaciones[0]).toMatchObject({ estado: 'incumplida', motivo_incumplimiento: 'No llegó a la meta dentro del plazo' })
  })

  it('detecta videos borrados en el reporte de Tokchart; tras la meta avisa incumplimiento', async () => {
    let posts = [{ video_id: '111', views: 300000, likes: 10 }]
    const tc = { crear: async () => ({ uuid: 'u1', url: 'https://tokchart.com/campaigns/u1' }), actualizar: async () => {}, leer: async () => posts }
    const { id } = await nuevaCampana()
    const { token } = await registrar('d@x.com')
    await como(token, 'postular', { campana_id: id })
    const { participaciones: [p] } = await admin('admin_campana', { id })
    await admin('responder_solicitud', { id: p.id, aceptar: true })
    await como(token, 'agregar_video', { participacion_id: p.id, url: 'https://www.tiktok.com/@d/video/111' }, T0, tc)
    let mis = await como(token, 'mis_campanas', {}, dias(1), tc)
    expect(mis.participaciones[0]).toMatchObject({ estado: 'meta_lograda', views: 300000 })

    posts = []
    mis = await como(token, 'mis_campanas', {}, dias(2), tc)
    expect(mis.participaciones[0]).toMatchObject({ videos_eliminados: 1, views: 0 })
    const { avisos } = await admin('admin_resumen', {}, dias(2))
    expect(avisos.some(a => a.tipo === 'incumplimiento' && /borró un video/.test(a.texto))).toBe(true)
    await admin('marcar_incumplida', { id: p.id, motivo: 'Borró videos después de lograr la meta' }, dias(2))
    mis = await como(token, 'mis_campanas', {}, dias(2), tc)
    expect(mis.participaciones[0].estado).toBe('incumplida')
  })
})

describe('seguridad', () => {
  it('un clipero no puede usar acciones de la agencia ni ver campañas de otros', async () => {
    const { id } = await nuevaCampana()
    const a = await registrar('e@x.com'), b = await registrar('f@x.com')
    await como(a.token, 'postular', { campana_id: id })
    await expect(como(a.token, 'admin_resumen')).rejects.toThrow('Solo la agencia')
    const { participaciones: [p] } = await admin('admin_campana', { id })
    await admin('responder_solicitud', { id: p.id, aceptar: true })
    await expect(como(b.token, 'agregar_video', { participacion_id: p.id, url: 'https://www.tiktok.com/@f/video/9' })).rejects.toThrow('No encontramos')
    await expect(como('basura.token', 'yo')).rejects.toThrow('Inicia sesión')
  })

  it('login con contraseña; bloquear cierra la sesión', async () => {
    await registrar('g@x.com')
    await expect(anon('login', { email: 'g@x.com', password: 'mala-clave' })).rejects.toThrow('incorrectos')
    const { token } = await anon('login', { email: 'G@x.com', password: 'clave-segura' })
    const { cliperos } = await admin('admin_cliperos')
    await admin('bloquear_clipero', { id: cliperos[0].id, bloquear: true })
    await expect(como(token, 'yo')).rejects.toThrow('Inicia sesión')
    await expect(anon('login', { email: 'g@x.com', password: 'clave-segura' })).rejects.toThrow('bloqueada')
  })
})

describe('agencia y Tokchart', () => {
  it('sin token de API: se vincula un reporte existente y se leen sus métricas', async () => {
    const tc = { leer: async () => [{ video_id: '555', views: 90000, likes: 4000, comments: 120, shares: 300, saves: 80, thumb: 'https://assets.tokchart.com/t.jpg' }] }
    const { id } = await nuevaCampana()
    const { token } = await registrar('i@x.com')
    await como(token, 'postular', { campana_id: id })
    const { participaciones: [p] } = await admin('admin_campana', { id })
    await admin('responder_solicitud', { id: p.id, aceptar: true })
    await como(token, 'agregar_video', { participacion_id: p.id, url: 'https://www.tiktok.com/@i/video/555' }, T0, tc)
    await expect(ejecutarClip('vincular_reporte', { id, url: 'https://otro.com/x' }, { db, sesion: { tipo: 'admin' }, ahora: T0, tc })).rejects.toThrow('Tokchart')
    await ejecutarClip('vincular_reporte', { id, url: 'https://tokchart.com/campaigns/11111111-2222-3333-4444-555555555555' }, { db, sesion: { tipo: 'admin' }, ahora: T0, tc })
    const m = await ejecutarClip('admin_metricas', { id }, { db, sesion: { tipo: 'admin' }, ahora: T0, tc })
    expect(m.total).toMatchObject({ views: 90000, likes: 4000, comments: 120, shares: 300, saves: 80, videos: 1 })
    expect(m.evolucion).toEqual([{ fecha: '2026-12-01', views: 90000 }])
    expect(m.cliperos[0]).toMatchObject({ views: 90000, videos: 1 })
    expect(m.videos[0].thumb).toContain('tokchart')
  })
})

describe('seguridad reforzada', () => {
  const conIp = (accion, datos, ip, ahora = T0) => ejecutarClip(accion, datos, { db, sesion: null, ahora, secreto: SECRETO, tc: null, ip })

  it('frena a quien prueba contraseñas (por cuenta y por conexión)', async () => {
    await registrar('j@x.com')
    for (let i = 0; i < 8; i++) await expect(conIp('login', { email: 'j@x.com', password: 'mala-' + i }, '1.1.1.1')).rejects.toThrow('incorrectos')
    // Ni con la contraseña buena, ni desde otra conexión, hasta que pasen 15 minutos
    await expect(conIp('login', { email: 'j@x.com', password: 'clave-segura' }, '2.2.2.2')).rejects.toThrow('Demasiados intentos')
    const { token } = await conIp('login', { email: 'j@x.com', password: 'clave-segura' }, '2.2.2.2', dias(0.02))
    expect(token).toBeTruthy()
  })

  it('limita las cuentas nuevas por conexión', async () => {
    for (let i = 0; i < 5; i++) await conIp('registro', { nombre: 'n', email: `r${i}@x.com`, password: 'clave-segura', tiktok_usuario: 'r' + i, telefono: '+56911112222' }, '3.3.3.3')
    await expect(conIp('registro', { nombre: 'n', email: 'r9@x.com', password: 'clave-segura', tiktok_usuario: 'r9', telefono: '+56911112222' }, '3.3.3.3')).rejects.toThrow('demasiadas cuentas')
  })

  it('limpia lo que escriben los cliperos y rechaza links peligrosos', async () => {
    const { token } = await anon('registro', { nombre: 'Ana‮\u0000', email: 'k@x.com', password: 'clave-segura', tiktok_usuario: '@ana"><script>', telefono: '+56911112222' })
    const { perfil } = await como(token, 'yo')
    expect(perfil).toMatchObject({ nombre: 'Ana', tiktok_usuario: 'anascript' })
    await expect(anon('registro', { nombre: 'x', email: 'l@x.com', password: 'a'.repeat(201), tiktok_usuario: 'l', telefono: '+56911112222' })).rejects.toThrow('demasiado larga')
    await expect(nuevaCampana({ audio_url: 'javascript:alert(1)' })).rejects.toThrow('https://')
  })

  it('el feed no entrega datos internos de la campaña', async () => {
    await nuevaCampana()
    const { token } = await registrar('m@x.com')
    const { campanas: [c] } = await como(token, 'feed')
    expect(c.invite_token).toBeUndefined()
    expect(Object.keys(c)).not.toEqual(expect.arrayContaining(['reporte_url', 'tokchart_uuid', 'sync_error']))
  })

  it('un token de clipero alterado o de otro tipo no sirve', async () => {
    const { token } = await registrar('o@x.com')
    const [datos, firma] = token.split('.')
    const falso = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(datos, 'base64url')), t: 'admin' })).toString('base64url')
    await expect(como(`${falso}.${firma}`, 'yo')).rejects.toThrow('Inicia sesión')
    await expect(como(`${falso}.${firma}`, 'admin_resumen')).rejects.toThrow('Solo la agencia')
  })
})

describe('varios links a la vez', () => {
  it('agrega los válidos, avisa repetidos e inválidos, resuelve links cortos y respeta el máximo', async () => {
    const { id } = await nuevaCampana()
    const { token } = await registrar('vale@x.com')
    await como(token, 'postular', { campana_id: id })
    const { participaciones: [p] } = await admin('admin_campana', { id })
    await admin('responder_solicitud', { id: p.id, aceptar: true })
    await como(token, 'agregar_video', { participacion_id: p.id, url: 'https://www.tiktok.com/@vale/video/100' })

    const sesion = await resolverSesion(db, { clipToken: token, secreto: SECRETO, ahora: T0 })
    const expand = async u => (u === 'https://vt.tiktok.com/corto/' ? 'https://www.tiktok.com/@vale/video/300' : null)
    const varios = texto => ejecutarClip('agregar_videos', { participacion_id: p.id, texto }, { db, sesion, ahora: T0, secreto: SECRETO, tc: null, expand })

    const r = await varios(`https://www.tiktok.com/@vale/video/200
      https://vt.tiktok.com/corto/, https://www.tiktok.com/@vale/video/100
      https://www.tiktok.com/@vale/video/200?lang=es
      https://youtube.com/watch?v=1`)
    expect(r.agregados.map(a => a.url)).toEqual(['https://www.tiktok.com/@vale/video/200', 'https://www.tiktok.com/@vale/video/300'])
    expect(r.repetidos).toHaveLength(2) // el 100 ya estaba y el 200 venía dos veces
    expect(r.invalidos).toEqual(['https://youtube.com/watch?v=1'])
    expect((await como(token, 'mis_campanas')).participaciones[0].videos).toBe(3)

    const muchos = Array.from({ length: 31 }, (_, i) => `https://www.tiktok.com/@vale/video/9${i}`).join('\n')
    await expect(varios(muchos)).rejects.toThrow('hasta 30')
    await expect(varios('   ')).rejects.toThrow('Pega el link')
  })
})

describe('rechazos, perfil del clipero y boleta', () => {
  async function trabajando(email = 'rocio@x.com') {
    const { id } = await nuevaCampana()
    const { token } = await registrar(email)
    await como(token, 'postular', { campana_id: id })
    const { participaciones: [p] } = await admin('admin_campana', { id })
    await admin('responder_solicitud', { id: p.id, aceptar: true })
    return { id, token, pid: p.id }
  }

  it('WhatsApp obligatorio al registrarse y en el perfil', async () => {
    await expect(registrar('sin@x.com', { telefono: '' })).rejects.toThrow('WhatsApp')
    await expect(registrar('corto@x.com', { telefono: '123' })).rejects.toThrow('WhatsApp')
    const { token } = await registrar('con@x.com')
    await expect(como(token, 'guardar_perfil', { nombre: 'Con', telefono: '' })).rejects.toThrow('WhatsApp')
  })

  it('rechazar un video: deja de sumar, sale de Tokchart, el clipero ve el motivo y no lo puede quitar ni volver a subir', async () => {
    const { id, token, pid } = await trabajando()
    const enviados = []
    const tc = { crear: async (_n, links) => { enviados.push(links); return { uuid: 'u1', url: 'https://tokchart.com/campaigns/u1' } }, actualizar: async (_u, links) => { enviados.push(links) }, leer: null }
    const ctx = (sesion, extra = {}) => ({ db, sesion, ahora: T0, secreto: SECRETO, tc, ...extra })
    const sesionClip = await resolverSesion(db, { clipToken: token, secreto: SECRETO, ahora: T0 })
    await ejecutarClip('agregar_videos', { participacion_id: pid, texto: 'https://www.tiktok.com/@r/video/1 https://www.tiktok.com/@r/video/2' }, ctx(sesionClip))
    const [v1, v2] = (await admin('admin_campana', { id })).participaciones[0].lista_videos.sort((a, b) => a.url.localeCompare(b.url))
    await admin('set_views', { video_id: v1.id, views: 1000 }); await admin('set_views', { video_id: v2.id, views: 500 })

    await expect(ejecutarClip('rechazar_video', { video_id: v1.id, motivo: '' }, ctx({ tipo: 'admin', email: 'a@k.com' }))).rejects.toThrow('motivo')
    await ejecutarClip('rechazar_video', { video_id: v1.id, motivo: 'No usa el audio' }, ctx({ tipo: 'admin', email: 'a@k.com' }))
    expect(enviados.at(-1)).toEqual(['https://www.tiktok.com/@r/video/2'])

    const mis = (await como(token, 'mis_campanas')).participaciones[0]
    expect(mis).toMatchObject({ views: 500, videos: 1, videos_rechazados: 1 })
    expect(mis.lista_videos.find(v => v.id === v1.id)).toMatchObject({ estado: 'rechazado', motivo_rechazo: 'No usa el audio', url: 'https://www.tiktok.com/@r/video/1' })
    await expect(como(token, 'quitar_video', { video_id: v1.id })).rejects.toThrow('rechazado')
    await expect(como(token, 'agregar_video', { participacion_id: pid, url: 'https://www.tiktok.com/@r/video/1' })).rejects.toThrow('rechazado: No usa el audio')
    const { notificaciones } = await como(token, 'notificaciones')
    expect(notificaciones.some(n => n.tipo === 'video_rechazado' && n.texto.includes('No usa el audio'))).toBe(true)

    await ejecutarClip('restaurar_video', { video_id: v1.id }, ctx({ tipo: 'admin', email: 'a@k.com' }))
    expect((await como(token, 'mis_campanas')).participaciones[0]).toMatchObject({ views: 1500, videos_rechazados: 0 })
    expect(enviados.at(-1)).toHaveLength(2)
  })

  it('si el rechazo lo deja bajo la meta, vuelve a trabajando y se cancela el pago programado', async () => {
    const { id, token, pid } = await trabajando()
    await como(token, 'agregar_video', { participacion_id: pid, url: 'https://www.tiktok.com/@r/video/9' })
    const [v] = (await admin('admin_campana', { id })).participaciones[0].lista_videos
    await admin('set_views', { video_id: v.id, views: 300000 })
    expect((await como(token, 'mis_campanas')).participaciones[0].estado).toBe('meta_lograda')
    const r = await admin('rechazar_video', { video_id: v.id, motivo: 'Video reciclado' })
    expect(r.volvio_a_activa).toBe(true)
    expect((await como(token, 'mis_campanas')).participaciones[0]).toMatchObject({ estado: 'activa', pago_programado: null })
  })

  it('la agencia ve el perfil completo con datos de pago; un clipero no puede', async () => {
    const { token } = await trabajando('paz@x.com')
    const { cliperos: [c] } = await admin('admin_cliperos')
    expect(c.datos_pago_completos).toBe(false)
    await como(token, 'guardar_perfil', { nombre: 'Paz', tiktok_usuario: 'paz', telefono: '+56 9 8888 7777', rut: '12.345.678-9', banco: 'Banco de Chile', tipo_cuenta: 'Cuenta vista', numero_cuenta: '000123', titular: 'Paz Rojas' })
    const perfil = await admin('admin_clipero', { id: c.id })
    expect(perfil.clipero).toMatchObject({ email: 'paz@x.com', telefono: '+56 9 8888 7777', rut: '12.345.678-9', banco: 'Banco de Chile', numero_cuenta: '000123', titular: 'Paz Rojas', datos_pago_completos: true })
    expect(perfil.campanas).toHaveLength(1)
    expect(perfil.clipero.pass_hash).toBeUndefined()
    await expect(como(token, 'admin_clipero', { id: c.id })).rejects.toThrow('Solo la agencia')
  })

  it('la boleta trae el mail y el WhatsApp para enviarla', async () => {
    const { token } = await trabajando()
    const { boleta } = await como(token, 'mis_campanas')
    expect(boleta).toMatchObject({ email: 'contacto@kolinset.com', whatsapp: '+56 9 5702 4328' })
    await admin('guardar_ajustes', { ...(await admin('ajustes')).ajustes, whatsapp_boletas: '+56 9 1111 2222' })
    expect((await como(token, 'mis_campanas')).boleta.whatsapp).toBe('+56 9 1111 2222')
  })
})

describe('borrar campañas', () => {
  it('borra la campaña con sus postulaciones y videos; no deja si hay pagos pendientes; solo la agencia', async () => {
    const { id } = await nuevaCampana()
    const { token } = await registrar('borra@x.com', { invite_token: (await admin('admin_resumen')).campanas[0].invite_token })
    const { participaciones: [p] } = await admin('admin_campana', { id })
    await admin('responder_solicitud', { id: p.id, aceptar: true })
    await como(token, 'agregar_video', { participacion_id: p.id, url: 'https://www.tiktok.com/@b/video/77' })
    const [v] = (await admin('admin_campana', { id })).participaciones[0].lista_videos

    await expect(como(token, 'borrar_campana', { id })).rejects.toThrow('Solo la agencia')
    await admin('set_views', { video_id: v.id, views: 300000 }) // logra la meta → pago pendiente
    await expect(admin('borrar_campana', { id })).rejects.toThrow('1 pago pendiente')

    await db.query(`UPDATE clip_participaciones SET estado = 'pagada', pagado_at = now() WHERE id = $1`, [p.id])
    await admin('borrar_campana', { id })
    expect((await admin('admin_resumen')).campanas).toHaveLength(0)
    expect((await db.query('SELECT count(*)::int AS n FROM clip_videos')).rows[0].n).toBe(0)
    expect((await como(token, 'mis_campanas')).participaciones).toHaveLength(0)
    expect((await admin('admin_cliperos')).cliperos).toHaveLength(1) // la cuenta del clipero sigue
    await expect(admin('borrar_campana', { id })).rejects.toThrow('No encontramos')
  })
})
