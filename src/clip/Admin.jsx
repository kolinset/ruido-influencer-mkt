import { useState, useEffect } from 'react'
import { navegar } from '../lib/ruta'
import { admin, clp, num, compacto, fecha, fechaLarga, hace, linkInvitacion } from './api'
import { Progreso, ViewsDeMeta, Badge, ESTADOS_CAMP, useCarga, Cargando, Fallo, Accion, Campo, Modal, Toasts, toast } from './ui'
import './clip.css'

const TABS = [['', 'Campañas'], ['pagos', 'Pagos'], ['cliperos', 'Cliperos'], ['ajustes', 'Ajustes']]

// Pestaña "Clipping" de Roster: /clipping, /clipping/c/<id>, /clipping/pagos, /clipping/cliperos, /clipping/ajustes
export default function ClippingAdmin({ ruta }) {
  const [seccion, id] = ruta
  const resumen = useCarga(() => admin('admin_resumen'), [seccion, id])
  const [verAvisos, setVerAvisos] = useState(false)
  const tab = seccion === 'c' ? '' : (seccion || '')
  const avisos = resumen.datos?.avisos || []
  const sinLeer = avisos.filter(a => !a.leida).length

  return (
    <div className="clip-shell">
      <div className="clip-top envuelve">
        <div className="clip-tabs tabs-scroll">
          {TABS.map(([k, t]) => <button key={k} className={`clip-tab ${tab === k ? 'on' : ''}`} onClick={() => navegar('/clipping' + (k ? '/' + k : ''))}>{t}</button>)}
        </div>
        <div className="fila">
          <a className="btn-ghost btn-sm" href="/clip" target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>Vista clipero ↗</a>
          <button className="btn-icon" style={{ position: 'relative', width: 38, height: 38, borderRadius: 999 }} title="Avisos" onClick={() => { setVerAvisos(true); if (sinLeer) admin('leer_avisos').then(() => resumen.recargar(true)) }}>
            🔔{sinLeer > 0 && <span className="pill" style={{ position: 'absolute', top: -4, right: -4 }}>{sinLeer}</span>}
          </button>
        </div>
      </div>

      {seccion === 'c' && id ? <DetalleCampana id={id} onCambio={() => resumen.recargar(true)} />
        : tab === 'pagos' ? <PagosAdmin />
        : tab === 'cliperos' ? <CliperosAdmin />
        : tab === 'ajustes' ? <AjustesAdmin />
        : <ListaCampanas resumen={resumen} />}

      <Modal open={verAvisos} onClose={() => setVerAvisos(false)} title="Avisos de clipping">
        {!avisos.length && <div className="vacio">Sin avisos.</div>}
        {avisos.map(a => (
          <div key={a.id} className="video-row" style={{ cursor: a.campana_id ? 'pointer' : 'default', alignItems: 'flex-start' }}
            onClick={() => { if (a.campana_id) { setVerAvisos(false); navegar(`/clipping/c/${a.campana_id}`) } }}>
            <span className={`badge ${a.tipo === 'incumplimiento' || a.tipo === 'video_eliminado' ? 'rojo' : a.tipo === 'inactividad' ? 'naranjo' : a.tipo === 'meta' ? 'verde' : 'azul'}`} style={{ marginTop: 1 }}>{a.tipo.replace('_', ' ')}</span>
            <div style={{ flex: 1 }}>{a.texto}<div className="muted" style={{ fontSize: 11 }}>{hace(a.created_at)}</div></div>
          </div>
        ))}
      </Modal>
      <Toasts />
    </div>
  )
}

// ───── Campañas ─────
function ListaCampanas({ resumen }) {
  const [editar, setEditar] = useState(null)
  if (resumen.cargando && !resumen.datos) return <Cargando />
  if (resumen.error) return <Fallo error={resumen.error} reintentar={resumen.recargar} />
  const cs = resumen.datos?.campanas || []
  const solicitudes = cs.reduce((s, c) => s + c.solicitudes, 0), porPagar = cs.reduce((s, c) => s + c.por_pagar, 0)
  const activas = cs.filter(c => ['publicada', 'cerrada'].includes(c.estado))

  return (
    <>
      <div className="entre envuelve" style={{ marginBottom: 16 }}>
        <div><h1>Clipping</h1><p className="muted" style={{ fontSize: 13, marginTop: 4 }}>Campañas para cliperos: lo que publiques aquí aparece en su feed (/clip).</p></div>
        <button className="btn-red" onClick={() => setEditar({})}>+ Nueva campaña</button>
      </div>
      <div className="card" style={{ padding: 18, marginBottom: 14 }}>
        <div className="stats">
          <div className="stat"><b>{activas.length}</b><span>Campañas activas</span></div>
          <div className="stat"><b>{activas.reduce((s, c) => s + c.cupos_ocupados, 0)}</b><span>Cliperos trabajando</span></div>
          <div className="stat"><b style={{ color: solicitudes ? 'var(--k-orange)' : undefined }}>{solicitudes}</b><span>Solicitudes por revisar</span></div>
          <div className="stat"><b>{porPagar}</b><span>Por pagar</span></div>
        </div>
      </div>
      {!cs.length && <div className="card vacio">Todavía no hay campañas. Crea la primera y publícala en el feed.</div>}
      <div style={{ display: 'grid', gap: 10 }}>
        {cs.map(c => (
          <div key={c.id} className="card" style={{ padding: 16, cursor: 'pointer' }} onClick={() => navegar(`/clipping/c/${c.id}`)}>
            <div className="entre envuelve" style={{ alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <div className="fila envuelve" style={{ gap: 8 }}><b style={{ fontSize: 15 }}>{c.nombre}</b><Badge estado={c.estado} mapa={ESTADOS_CAMP} />
                  {c.solicitudes > 0 && <span className="badge naranjo">{c.solicitudes} solicitud{c.solicitudes > 1 ? 'es' : ''}</span>}
                  {c.por_pagar > 0 && <span className="badge verde">{c.por_pagar} por pagar</span>}
                </div>
                <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>
                  {compacto(c.meta_views)} views · {c.slots} cupos de {compacto(c.meta_clipero)} · {clp(c.pago_clipero)} por clipero · {c.duracion_dias} días
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="num" style={{ fontSize: 13 }}><b>{c.cupos_ocupados}</b><span className="muted">/{c.slots} cupos</span></div>
              </div>
            </div>
            <div style={{ marginTop: 12 }} className="entre"><ViewsDeMeta views={c.views} meta={c.meta_views} /><span className="muted num" style={{ fontSize: 12 }}>{Math.floor(Math.min(1, c.views / c.meta_views) * 100)}%</span></div>
            <div style={{ marginTop: 6 }}><Progreso views={c.views} meta={c.meta_views} fina /></div>
          </div>
        ))}
      </div>
      <FormCampana abierta={!!editar} campana={editar} onClose={() => setEditar(null)} onGuardada={id => { setEditar(null); navegar(`/clipping/c/${id}`) }} />
    </>
  )
}

function FormCampana({ abierta, campana, onClose, onGuardada }) {
  const vacia = { nombre: '', artista: '', cancion: '', descripcion: '', requisitos: '', audio_url: '', meta_views: 1000000, slots: 4, pago_clipero: '', duracion_dias: 30, inactividad_dias: 3, estado: 'publicada' }
  const [f, setF] = useState(vacia)
  useEffect(() => { if (abierta) setF({ ...vacia, ...(campana || {}) }) }, [abierta])
  const set = k => e => {
    const v = e.target.value, nuevo = { ...f, [k]: v }
    if ((k === 'artista' || k === 'cancion') && (!f.nombre || f.nombre === nombreAuto(f))) nuevo.nombre = nombreAuto(nuevo)
    setF(nuevo)
  }
  const nombreAuto = x => x.artista || x.cancion ? `[Clipping] "${x.artista}" - "${x.cancion}"` : ''
  const meta = Number(f.meta_views) || 0, slots = Number(f.slots) || 0
  return (
    <Modal open={abierta} onClose={onClose} title={campana?.id ? 'Editar campaña' : 'Nueva campaña'}>
      <div className="form-row-2">
        <Campo label="Artista"><input className="input" value={f.artista} onChange={set('artista')} /></Campo>
        <Campo label="Canción"><input className="input" value={f.cancion} onChange={set('cancion')} /></Campo>
      </div>
      <Campo label="Nombre"><input className="input" value={f.nombre} onChange={set('nombre')} /></Campo>
      <div className="form-row-2">
        <Campo label="Meta total de views"><input className="input" inputMode="numeric" value={f.meta_views} onChange={set('meta_views')} /></Campo>
        <Campo label="Cupos (cliperos)"><input className="input" inputMode="numeric" value={f.slots} onChange={set('slots')} /></Campo>
      </div>
      {meta > 0 && slots > 0 && <div className="aviso gris" style={{ marginBottom: 12 }}>Cada clipero tiene que llegar a <b>{num(Math.ceil(meta / slots))} views</b> con los videos que quiera.</div>}
      <div className="form-row-2">
        <Campo label="Pago por clipero (CLP líquido)"><input className="input" inputMode="numeric" placeholder="150000" value={f.pago_clipero} onChange={set('pago_clipero')} /></Campo>
        <Campo label="Plazo (días)"><input className="input" inputMode="numeric" value={f.duracion_dias} onChange={set('duracion_dias')} /></Campo>
      </div>
      <Campo label="Avisar inactividad tras (días sin publicar)"><input className="input" inputMode="numeric" value={f.inactividad_dias} onChange={set('inactividad_dias')} /></Campo>
      <Campo label="Descripción (lo que ven los cliperos)"><textarea className="input" rows={3} value={f.descripcion} onChange={set('descripcion')} /></Campo>
      <Campo label="Requisitos"><textarea className="input" rows={4} placeholder={'- Usar el sonido oficial\n- Mínimo 10 segundos del coro\n- Mencionar @artista'} value={f.requisitos} onChange={set('requisitos')} /></Campo>
      <Campo label="Link del sonido / audio (opcional)"><input className="input" placeholder="https://www.tiktok.com/music/…" value={f.audio_url} onChange={set('audio_url')} /></Campo>
      <Campo label="Estado">
        <select className="input" value={f.estado} onChange={set('estado')}>
          {Object.entries(ESTADOS_CAMP).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </Campo>
      <Accion className="btn-red" ok="Campaña guardada" hacer={async () => { const { id } = await admin('guardar_campana', f); onGuardada(id) }}>Guardar</Accion>
    </Modal>
  )
}

// ───── Detalle de una campaña ─────
// Lo que se pierde al borrar, dicho antes de confirmar
function textoBorrar(c, ps) {
  const cliperos = ps.filter(p => !['solicitada', 'rechazada'].includes(p.estado)).length
  const solicitudes = ps.filter(p => p.estado === 'solicitada').length
  const videos = ps.reduce((s, p) => s + (p.lista_videos?.length || 0), 0)
  const pagados = ps.filter(p => p.estado === 'pagada').length
  const partes = [
    cliperos && `${cliperos} clipero${cliperos > 1 ? 's' : ''} trabajando o que ya trabajaron`,
    solicitudes && `${solicitudes} solicitud${solicitudes > 1 ? 'es' : ''} sin responder`,
    videos && `${videos} video${videos > 1 ? 's' : ''}`,
    pagados && `el registro de ${pagados} pago${pagados > 1 ? 's' : ''} ya hecho${pagados > 1 ? 's' : ''}`,
  ].filter(Boolean)
  return `¿Borrar la campaña ${c.nombre}?\n\n${partes.length ? `Se borra también: ${partes.join(', ')}.\n` : ''}Desaparece del feed y su link de invitación deja de funcionar. Esto no se puede deshacer.${c.reporte_url ? '\n\nEl reporte en Tokchart no se borra (bórralo allá si quieres).' : ''}`
}

function DetalleCampana({ id, onCambio }) {
  const { cargando, datos, error, recargar } = useCarga(() => admin('admin_campana', { id }), [id])
  const [editar, setEditar] = useState(null)
  const [vista, setVista] = useState('cliperos')
  if (cargando && !datos) return <Cargando />
  if (error) return <Fallo error={error} reintentar={recargar} />
  const { campana: c, participaciones: ps, tokchart } = datos
  const refrescar = () => { recargar(true); onCambio() }
  const solicitudes = ps.filter(p => p.estado === 'solicitada')
  const trabajando = ps.filter(p => ['activa', 'meta_lograda', 'pagada'].includes(p.estado))
  const otros = ps.filter(p => ['incumplida', 'rechazada'].includes(p.estado))
  const views = trabajando.reduce((s, p) => s + p.views, 0)
  const link = linkInvitacion(c.invite_token)

  return (
    <>
      <button className="link" style={{ fontSize: 13, marginBottom: 10 }} onClick={() => navegar('/clipping')}>← Campañas</button>
      <div className="entre envuelve" style={{ alignItems: 'flex-start', marginBottom: 14 }}>
        <div><div className="fila envuelve" style={{ gap: 8 }}><h1>{c.nombre}</h1><Badge estado={c.estado} mapa={ESTADOS_CAMP} /></div>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>{num(c.meta_views)} views · {c.slots} cupos de {num(c.meta_clipero)} · {clp(c.pago_clipero)} por clipero · {c.duracion_dias} días</div></div>
        <div className="fila envuelve">
          <select className="input" style={{ width: 'auto' }} value={c.estado} onChange={async e => { try { await admin('cambiar_estado_campana', { id, estado: e.target.value }); toast('Estado actualizado'); refrescar() } catch (err) { toast(err.message, true) } }}>
            {Object.entries(ESTADOS_CAMP).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}
          </select>
          <button className="btn-ghost" onClick={() => setEditar(c)}>Editar</button>
          <Accion className="btn-ghost" style={{ color: '#B02A30' }} confirmar={textoBorrar(c, ps)} ok="Campaña borrada"
            hacer={async () => { await admin('borrar_campana', { id }); onCambio(); navegar('/clipping') }}>Borrar</Accion>
        </div>
      </div>

      <div className="card" style={{ padding: 18 }}>
        <div className="stats">
          <div className="stat"><b>{compacto(views)}</b><span>Views de {compacto(c.meta_views)}</span></div>
          <div className="stat"><b>{c.cupos_ocupados}/{c.slots}</b><span>Cupos tomados</span></div>
          <div className="stat"><b>{trabajando.filter(p => p.estado !== 'activa').length}</b><span>Llegaron a la meta</span></div>
          <div className="stat"><b>{clp(trabajando.length * c.pago_clipero)}</b><span>Comprometido</span></div>
        </div>
        <div style={{ marginTop: 14 }}><Progreso views={views} meta={c.meta_views} /></div>
      </div>

      <div className="card" style={{ padding: 16, marginTop: 12 }}>
        <div className="label" style={{ marginBottom: 8 }}>Link de invitación para cliperos nuevos</div>
        <div className="fila envuelve">
          <input className="input" readOnly value={link} style={{ flex: 1, minWidth: 220 }} onFocus={e => e.target.select()} />
          <button className="btn-red" onClick={() => { navigator.clipboard?.writeText(link); toast('Link copiado') }}>Copiar</button>
          <a className="btn-ghost" href={link} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>Ver</a>
          <Accion confirmar="El link actual dejará de funcionar. ¿Generar uno nuevo?" ok="Link nuevo generado" hacer={async () => { await admin('nueva_invitacion', { id }); refrescar() }}>Renovar</Accion>
        </div>
        {c.estado !== 'publicada' && <div className="aviso naranjo" style={{ marginTop: 10 }}>La campaña no está en el feed: quien abra el link podrá crear su cuenta pero no postular.</div>}
      </div>

      <TokchartCampana c={c} api={tokchart.api} refrescar={refrescar} />

      <div className="clip-tabs" style={{ display: 'inline-flex', marginTop: 18 }}>
        <button className={`clip-tab ${vista === 'cliperos' ? 'on' : ''}`} onClick={() => setVista('cliperos')}>Cliperos{solicitudes.length > 0 && <span className="pill">{solicitudes.length}</span>}</button>
        <button className={`clip-tab ${vista === 'metricas' ? 'on' : ''}`} onClick={() => setVista('metricas')}>Métricas</button>
      </div>

      {vista === 'metricas' ? <Metricas id={id} /> : <>
      {solicitudes.length > 0 && <>
        <div className="seccion">Solicitudes <span className="pill">{solicitudes.length}</span></div>
        <div style={{ display: 'grid', gap: 8 }}>
          {solicitudes.map(p => (
            <div key={p.id} className="card" style={{ padding: 14 }}>
              <div className="entre envuelve">
                <div>
                  <b>{p.clipero.nombre}</b> <a className="link" style={{ fontSize: 13 }} href={`https://www.tiktok.com/@${p.clipero.tiktok_usuario}`} target="_blank" rel="noreferrer">@{p.clipero.tiktok_usuario}</a>
                  <div className="muted" style={{ fontSize: 12 }}>{p.clipero.email}{p.clipero.telefono && ` · ${p.clipero.telefono}`} · {hace(p.solicitada_at)}</div>
                </div>
                <div className="fila">
                  <Accion className="btn-ghost btn-sm" ok="Solicitud rechazada" hacer={async () => { await admin('responder_solicitud', { id: p.id, aceptar: false }); refrescar() }}>Rechazar</Accion>
                  <Accion className="btn-red btn-sm" ok="Clipero aceptado" disabled={c.cupos_libres <= 0} hacer={async () => { await admin('responder_solicitud', { id: p.id, aceptar: true }); refrescar() }}>Aceptar</Accion>
                </div>
              </div>
              {p.mensaje && <div className="pre suave" style={{ fontSize: 13, marginTop: 8 }}>“{p.mensaje}”</div>}
            </div>
          ))}
        </div>
        {c.cupos_libres <= 0 && <div className="aviso naranjo" style={{ marginTop: 8 }}>No quedan cupos. Edita la campaña y sube los cupos para aceptar a más cliperos.</div>}
      </>}

      <div className="seccion">Cliperos trabajando ({trabajando.length})</div>
      {!trabajando.length && <div className="card vacio">Nadie todavía. Acepta solicitudes o comparte el link de invitación.</div>}
      <div style={{ display: 'grid', gap: 10 }}>
        {trabajando.map(p => <FilaClipero key={p.id} p={p} tokchart={!!c.reporte_url} refrescar={refrescar} />)}
      </div>

      {otros.length > 0 && <>
        <div className="seccion">Fuera de la campaña</div>
        <div className="card" style={{ padding: '4px 16px' }}>
          {otros.map(p => (
            <div key={p.id} className="video-row" style={{ borderTop: 'none', borderBottom: '0.5px solid var(--glass-line)' }}>
              <div style={{ flex: 1 }}><b>{p.clipero.nombre}</b> <span className="muted">@{p.clipero.tiktok_usuario}</span>
                <div className="muted" style={{ fontSize: 12 }}>{p.estado === 'incumplida' ? `${p.motivo_incumplimiento} · ${compacto(p.views)} views` : 'Solicitud rechazada'}</div></div>
              <Badge estado={p.estado} />
            </div>
          ))}
        </div>
      </>}
      </>}
      <FormCampana abierta={!!editar} campana={editar} onClose={() => setEditar(null)} onGuardada={() => { setEditar(null); refrescar() }} />
    </>
  )
}

function FilaClipero({ p, tokchart, refrescar }) {
  const [abierto, setAbierto] = useState(false)
  const [sacar, setSacar] = useState(null)
  const borrados = p.videos_eliminados > 0 && p.estado !== 'activa'
  return (
    <div className="card" style={{ padding: 16, borderColor: borrados ? 'rgba(229,72,77,.5)' : p.inactivo ? 'rgba(229,138,62,.6)' : undefined }}>
      <div className="entre envuelve" style={{ alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div className="fila envuelve" style={{ gap: 8 }}>
            <b>{p.clipero.nombre}</b>
            <a className="link" style={{ fontSize: 13 }} href={`https://www.tiktok.com/@${p.clipero.tiktok_usuario}`} target="_blank" rel="noreferrer">@{p.clipero.tiktok_usuario}</a>
            <Badge estado={p.estado} />
            {p.inactivo && <span className="badge naranjo">{p.dias_sin_publicar} días sin publicar</span>}
            {p.videos_eliminados > 0 && <span className="badge rojo">{p.videos_eliminados} video{p.videos_eliminados > 1 ? 's' : ''} borrado{p.videos_eliminados > 1 ? 's' : ''}</span>}
            {p.videos_rechazados > 0 && <span className="badge gris">{p.videos_rechazados} rechazado{p.videos_rechazados > 1 ? 's' : ''}</span>}
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
            {p.estado === 'activa' && <>Quedan {p.dias_restantes} días (hasta el {fecha(p.vence_at)}) · </>}
            {p.estado === 'meta_lograda' && <>Meta lograda el {fecha(p.meta_lograda_at)} · paga el viernes {fecha(p.pago_programado)} · {p.boleta_numero ? `boleta N° ${p.boleta_numero}` : 'sin boleta todavía'} · </>}
            {p.estado === 'pagada' && <>Pagado el {fecha(p.pagado_at)} · </>}
            {p.videos} videos
          </div>
        </div>
        <div className="fila envuelve">
          {p.estado === 'meta_lograda' && <Accion className="btn-red btn-sm" disabled={!p.boleta_numero} title={p.boleta_numero ? '' : 'Falta la boleta'} ok="Marcado como pagado" confirmar={`¿Confirmas que le pagaste ${clp(p.pago)} a ${p.clipero.nombre}?`} hacer={async () => { await admin('marcar_pagada', { id: p.id }); refrescar() }}>Marcar pagado</Accion>}
          {['activa', 'meta_lograda'].includes(p.estado) && <button className="btn-ghost btn-sm" onClick={() => setSacar(p.inactivo ? 'Inactividad: dejó de publicar' : borrados ? 'Borró videos después de lograr la meta' : '')}>Sacar / incumplimiento</button>}
        </div>
      </div>
      <div className="entre" style={{ marginTop: 12 }}><ViewsDeMeta views={p.views} meta={p.meta_views} /><span className="num muted" style={{ fontSize: 12 }}>{Math.floor(p.progreso * 100)}%</span></div>
      <div style={{ marginTop: 6 }}><Progreso views={p.views} meta={p.meta_views} /></div>
      <button className="link" style={{ fontSize: 12.5, marginTop: 10 }} onClick={() => setAbierto(!abierto)}>{abierto ? 'Ocultar videos' : `Ver videos (${p.lista_videos.length})`}</button>
      {abierto && <div style={{ marginTop: 6 }}>
        {!p.lista_videos.length && <div className="muted" style={{ fontSize: 13, padding: '8px 0' }}>Todavía no sube videos.</div>}
        {p.lista_videos.map(v => <FilaVideo key={v.id} v={v} tokchart={tokchart} refrescar={refrescar} />)}
      </div>}

      <Modal open={sacar !== null} onClose={() => setSacar(null)} title={`Sacar a ${p.clipero.nombre}`}>
        <div className="aviso rojo" style={{ marginBottom: 14 }}>Queda como incumplimiento y no se le paga. Se le avisa en su cuenta.</div>
        <Campo label="Motivo (lo ve el clipero)">
          <select className="input" value={['Inactividad: dejó de publicar', 'Borró videos después de lograr la meta', 'No cumple los requisitos de la campaña'].includes(sacar) ? sacar : 'otro'} onChange={e => setSacar(e.target.value === 'otro' ? '' : e.target.value)}>
            <option>Inactividad: dejó de publicar</option><option>Borró videos después de lograr la meta</option><option>No cumple los requisitos de la campaña</option><option value="otro">Otro…</option>
          </select>
        </Campo>
        {!['Inactividad: dejó de publicar', 'Borró videos después de lograr la meta', 'No cumple los requisitos de la campaña'].includes(sacar) && <Campo label="Escribe el motivo"><input className="input" value={sacar || ''} onChange={e => setSacar(e.target.value)} /></Campo>}
        <Accion className="btn-danger" disabled={!sacar} ok="Marcado como incumplimiento" hacer={async () => { await admin('marcar_incumplida', { id: p.id, motivo: sacar }); setSacar(null); refrescar() }}>Sacar de la campaña</Accion>
      </Modal>
    </div>
  )
}

const MOTIVOS_RECHAZO = ['No usa el audio de la campaña', 'No cumple los requisitos de la campaña', 'Video repetido o reciclado de otra campaña', 'Contenido no apto para la marca']

function FilaVideo({ v, tokchart, refrescar }) {
  const [views, setViews] = useState(String(v.views))
  const [rechazo, setRechazo] = useState(null)
  const cambio = String(v.views) !== views
  const otro = rechazo !== null && !MOTIVOS_RECHAZO.includes(rechazo)
  return (
    <div className="video-row envuelve">
      <a href={v.url} target="_blank" rel="noreferrer" style={v.estado === 'rechazado' ? { textDecoration: 'line-through', color: 'var(--ink-faint)' } : undefined}>{v.url.replace('https://www.tiktok.com/', '')}</a>
      <span className="muted" style={{ fontSize: 11.5 }}>{fecha(v.created_at)}</span>
      {v.estado === 'rechazado' ? <>
        <span className="badge rojo" title={v.motivo_rechazo}>Rechazado: {v.motivo_rechazo}</span>
        <Accion className="btn-ghost btn-sm" ok="Rechazo deshecho" confirmar="¿Deshacer el rechazo? El video vuelve a sumar views y a Tokchart." hacer={async () => { await admin('restaurar_video', { video_id: v.id }); refrescar() }}>Deshacer</Accion>
      </> : v.estado === 'eliminado' ? <>
        <span className="badge rojo">Borrado {fecha(v.eliminado_at)}</span>
        <Accion className="btn-ghost btn-sm" ok="Video restaurado" hacer={async () => { await admin('restaurar_video', { video_id: v.id }); refrescar() }}>Restaurar</Accion>
      </> : <>
        <input className="input num" style={{ width: 110, padding: '5px 9px' }} inputMode="numeric" value={views} onChange={e => setViews(e.target.value.replace(/\D/g, ''))} title={tokchart ? 'Tokchart las actualiza solo; puedes corregirlas a mano' : 'Views del video'} />
        {cambio && <Accion className="btn-red btn-sm" ok="Views guardadas" hacer={async () => { await admin('set_views', { video_id: v.id, views }); refrescar() }}>Guardar</Accion>}
        <button className="btn-ghost btn-sm" onClick={() => setRechazo(MOTIVOS_RECHAZO[0])}>Rechazar</button>
        <Accion className="btn-icon btn-icon-danger" title="Marcar como borrado (el clipero lo borró de TikTok)" confirmar="¿Marcar este video como borrado? Deja de sumar views y se avisa al clipero." hacer={async () => { await admin('marcar_video_eliminado', { video_id: v.id }); refrescar() }}>✕</Accion>
      </>}

      <Modal open={rechazo !== null} onClose={() => setRechazo(null)} title="Rechazar video">
        <div className="aviso gris" style={{ marginBottom: 14 }}>Deja de sumar views y se saca del reporte de Tokchart. El clipero sigue viendo el link con el motivo y recibe un aviso.</div>
        <Campo label="Motivo (lo ve el clipero)">
          <select className="input" value={otro ? 'otro' : rechazo || ''} onChange={e => setRechazo(e.target.value === 'otro' ? '' : e.target.value)}>
            {MOTIVOS_RECHAZO.map(m => <option key={m}>{m}</option>)}<option value="otro">Otro…</option>
          </select>
        </Campo>
        {otro && <Campo label="Escribe el motivo"><input className="input" maxLength={300} autoFocus value={rechazo} onChange={e => setRechazo(e.target.value)} /></Campo>}
        <Accion className="btn-danger" disabled={!rechazo?.trim()} ok="Video rechazado" hacer={async () => {
          const r = await admin('rechazar_video', { video_id: v.id, motivo: rechazo })
          setRechazo(null); refrescar()
          if (r.volvio_a_activa) toast('Con este rechazo ya no llega a la meta: volvió a "trabajando" y se canceló el pago programado.')
        }}>Rechazar video</Accion>
      </Modal>
    </div>
  )
}

// ───── Tokchart de la campaña ─────
function TokchartCampana({ c, api, refrescar }) {
  const [url, setUrl] = useState('')
  const [cambiar, setCambiar] = useState(false)
  const vinculado = !!c.reporte_url
  return (
    <div className="card" style={{ padding: 16, marginTop: 12 }}>
      <div className="entre envuelve">
        <div style={{ fontSize: 13, minWidth: 0 }}>
          <b>Métricas con Tokchart</b>{' '}
          {vinculado
            ? <span className="muted">· {c.views_sync_at ? `actualizado ${hace(c.views_sync_at)}` : 'sin leer todavía'} · <a className="link" href={c.reporte_url} target="_blank" rel="noreferrer">ver reporte</a></span>
            : <span className="muted">· {api ? 'el reporte se crea solo cuando un clipero sube su primer video.' : 'pega el link del reporte de TikTok de esta campaña en Tokchart.'}</span>}
        </div>
        <div className="fila">
          {vinculado && <Accion ok="Views actualizadas desde Tokchart" hacer={async () => { await admin('sincronizar', { id: c.id }); refrescar() }}>Actualizar views ahora</Accion>}
          {(vinculado || api) && !cambiar && <button className="btn-ghost btn-sm" onClick={() => { setCambiar(true); setUrl(c.reporte_url || '') }}>{vinculado ? 'Cambiar reporte' : 'Usar uno existente'}</button>}
        </div>
      </div>
      {((!vinculado && !api) || cambiar) && (
        <div className="fila envuelve" style={{ marginTop: 12 }}>
          <input className="input" style={{ flex: 1, minWidth: 240 }} placeholder="https://tokchart.com/campaigns/…" value={url} onChange={e => setUrl(e.target.value)} />
          <Accion className="btn-red" disabled={!url.trim()} ok="Reporte vinculado" hacer={async () => { await admin('vincular_reporte', { id: c.id, url }); setCambiar(false); refrescar() }}>Vincular</Accion>
          {cambiar && <button className="btn-ghost" onClick={() => setCambiar(false)}>Cancelar</button>}
        </div>
      )}
      {!api && <div className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>Sin TOKCHART_API_TOKEN: los videos nuevos de los cliperos hay que agregarlos al reporte en Tokchart. Con el token se agregan solos.</div>}
      {c.sync_error && <div className="aviso rojo" style={{ marginTop: 10 }}>Tokchart: {c.sync_error}</div>}
    </div>
  )
}

// ───── Métricas de la campaña ─────
function Metricas({ id }) {
  const { cargando, datos, error, recargar } = useCarga(() => admin('admin_metricas', { id }), [id])
  if (cargando && !datos) return <Cargando />
  if (error) return <Fallo error={error} reintentar={recargar} />
  const { total: t, evolucion, cliperos, videos, meta_views } = datos
  const maxClip = Math.max(1, ...cliperos.map(c => c.views))
  return (
    <div style={{ marginTop: 14, display: 'grid', gap: 12 }}>
      <div className="card" style={{ padding: 18 }}>
        <div className="stats">
          <div className="stat"><b>{compacto(t.views)}</b><span>Views · {Math.floor(Math.min(1, t.views / meta_views) * 100)}% de la meta</span></div>
          <div className="stat"><b>{compacto(t.likes)}</b><span>Likes</span></div>
          <div className="stat"><b>{compacto(t.comments)}</b><span>Comentarios</span></div>
          <div className="stat"><b>{compacto(t.shares)}</b><span>Compartidos</span></div>
          <div className="stat"><b>{compacto(t.saves)}</b><span>Guardados</span></div>
          <div className="stat"><b>{t.engagement == null ? '—' : (t.engagement * 100).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + '%'}</b><span>Engagement</span></div>
          <div className="stat"><b>{t.videos}</b><span>Videos</span></div>
        </div>
      </div>

      <div className="card" style={{ padding: 18 }}>
        <div className="entre" style={{ marginBottom: 10 }}><b style={{ fontSize: 14 }}>Views acumuladas</b><span className="muted" style={{ fontSize: 12 }}>meta {compacto(meta_views)}</span></div>
        <GraficoViews puntos={evolucion} meta={meta_views} />
      </div>

      <div className="card" style={{ padding: 18 }}>
        <b style={{ fontSize: 14 }}>Ranking de cliperos</b>
        {!cliperos.length && <div className="vacio">Sin cliperos todavía.</div>}
        <div style={{ marginTop: 10, display: 'grid', gap: 10 }}>
          {cliperos.map((c, i) => (
            <div key={c.id} title={`${c.nombre}: ${num(c.views)} views en ${c.videos} videos · ${num(c.interacciones)} interacciones`}>
              <div className="entre" style={{ fontSize: 13, marginBottom: 4 }}>
                <span><span className="muted num">{i + 1}.</span> <b>{c.nombre}</b> <span className="muted">@{c.tiktok_usuario} · {c.videos} videos</span> {c.estado === 'incumplida' && <span className="badge rojo">incumplida</span>}</span>
                <span className="num"><b>{num(c.views)}</b> <span className="muted">/ {compacto(c.meta_views)}</span></span>
              </div>
              <div className="barra fina"><div style={{ width: `${Math.max(2, c.views / maxClip * 100)}%` }} /></div>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ padding: 18 }}>
        <b style={{ fontSize: 14 }}>Videos ({videos.length})</b>
        {!videos.length && <div className="vacio">Todavía no hay videos.</div>}
        {videos.length > 0 && <div className="tabla-wrap" style={{ marginTop: 8 }}>
          <table className="tabla">
            <thead><tr>{['Video', 'Clipero', 'Views', 'Likes', 'Coment.', 'Compart.', 'Guard.'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>
              {videos.map(v => (
                <tr key={v.id}>
                  <td className="td"><a href={v.url} target="_blank" rel="noreferrer" className="fila" style={{ color: 'inherit', textDecoration: 'none', gap: 8 }}>
                    {v.thumb ? <img src={v.thumb} alt="" style={{ width: 32, height: 44, objectFit: 'cover', borderRadius: 6 }} /> : <span style={{ width: 32, height: 44, borderRadius: 6, background: 'rgba(14,15,18,.06)', display: 'inline-block' }} />}
                    <span><span className="link">@{v.handle}</span><div className="muted" style={{ fontSize: 11 }}>{v.publicado || ''}</div></span>
                  </a></td>
                  <td className="td">{v.clipero}</td>
                  <td className="td num"><b>{num(v.views)}</b></td>
                  <td className="td num">{num(v.likes)}</td><td className="td num">{num(v.comments)}</td><td className="td num">{num(v.shares)}</td><td className="td num">{num(v.saves)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
      </div>
    </div>
  )
}

// Línea de views acumuladas por día, con la meta como referencia y tooltip al pasar el mouse
function GraficoViews({ puntos, meta }) {
  const [hover, setHover] = useState(null)
  if (puntos.length < 2) return <div className="vacio" style={{ padding: 24 }}>El gráfico aparece desde el segundo día con views medidas{puntos.length === 1 ? ` (hoy: ${num(puntos[0].views)})` : ''}.</div>
  const W = 640, H = 200, P = { l: 44, r: 12, t: 12, b: 24 }
  const tope = Math.max(meta, ...puntos.map(p => p.views)), max = tope * 1.08
  const x = i => P.l + i * (W - P.l - P.r) / (puntos.length - 1)
  const y = v => P.t + (1 - v / max) * (H - P.t - P.b)
  const linea = puntos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.views).toFixed(1)}`).join(' ')
  const ticks = [0, tope / 2, tope].map(v => Math.round(v))
  const h = hover != null ? puntos[hover] : null
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Views acumuladas por día"
        onMouseLeave={() => setHover(null)}
        onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width * W; setHover(Math.max(0, Math.min(puntos.length - 1, Math.round((px - P.l) / ((W - P.l - P.r) / (puntos.length - 1)))))) }}>
        {ticks.filter(v => v !== meta).map(v => <g key={v}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="rgba(14,15,18,.07)" /><text x={P.l - 6} y={y(v) + 4} textAnchor="end" fontSize="10" fill="#A19890">{compacto(v)}</text></g>)}
        <line x1={P.l} x2={W - P.r} y1={y(meta)} y2={y(meta)} stroke="#625A54" strokeDasharray="4 4" strokeWidth="1" />
        <text x={W - P.r} y={y(meta) - 5} textAnchor="end" fontSize="10" fill="#625A54">meta</text>
        <path d={linea} fill="none" stroke="#C4501A" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {[0, puntos.length - 1].map(i => <text key={i} x={x(i)} y={H - 6} textAnchor={i ? 'end' : 'start'} fontSize="10" fill="#A19890">{fecha(puntos[i].fecha)}</text>)}
        {h && <><line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} stroke="rgba(14,15,18,.2)" /><circle cx={x(hover)} cy={y(h.views)} r="4.5" fill="#C4501A" stroke="#fff" strokeWidth="2" /></>}
      </svg>
      {h && <div style={{ position: 'absolute', top: 0, left: `${x(hover) / W * 100}%`, transform: `translateX(${hover > puntos.length / 2 ? '-105%' : '5%'})`, background: '#fff', border: '0.5px solid rgba(14,15,18,.08)', boxShadow: '0 8px 20px rgba(60,40,20,.12)', borderRadius: 10, padding: '6px 10px', fontSize: 12, pointerEvents: 'none', whiteSpace: 'nowrap' }}>
        <div className="muted">{fecha(h.fecha)}</div><b className="num">{num(h.views)}</b> views
      </div>}
    </div>
  )
}

// ───── Pagos ─────
function PagosAdmin() {
  const { cargando, datos, error, recargar } = useCarga(() => admin('admin_pagos'))
  if (cargando && !datos) return <Cargando />
  if (error) return <Fallo error={error} reintentar={recargar} />
  const pendientes = datos.pagos.filter(p => p.estado === 'meta_lograda'), pagados = datos.pagos.filter(p => p.estado === 'pagada')
  const porViernes = {}
  for (const p of pendientes) (porViernes[p.pago_programado] ??= []).push(p)
  return (
    <>
      <h1 style={{ marginBottom: 4 }}>Pagos a cliperos</h1>
      <p className="muted" style={{ fontSize: 13, marginBottom: 16 }}>Se paga el viernes de la semana en que cada clipero logra su meta, con su boleta de honorarios (retención {datos.retencion_pct}%).</p>
      <div className="card" style={{ padding: 18, marginBottom: 14 }}>
        <div className="stats">
          <div className="stat"><b>{clp(pendientes.reduce((s, p) => s + p.pago, 0))}</b><span>Por pagar</span></div>
          <div className="stat"><b>{pendientes.filter(p => !p.boleta_numero).length}</b><span>Sin boleta</span></div>
          <div className="stat"><b>{clp(pagados.reduce((s, p) => s + p.pago, 0))}</b><span>Pagado</span></div>
        </div>
      </div>
      {!pendientes.length && <div className="card vacio">No hay pagos pendientes.</div>}
      {Object.entries(porViernes).map(([viernes, ps]) => (
        <div key={viernes}>
          <div className="seccion">Viernes {fechaLarga(viernes).replace(/^viernes,?\s*/i, '')} · {clp(ps.reduce((s, p) => s + p.pago, 0))}</div>
          <div style={{ display: 'grid', gap: 8 }}>
            {ps.map(p => (
              <div key={p.id} className="card" style={{ padding: 14 }}>
                <div className="entre envuelve" style={{ alignItems: 'flex-start' }}>
                  <div>
                    <b>{p.clipero.nombre}</b> <span className="muted">· {p.campana.nombre}</span>
                    <div className="suave" style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.55 }}>
                      {p.clipero.titular || '—'} · RUT {p.clipero.rut || '—'}<br />
                      {p.clipero.banco || 'Sin banco'} · {p.clipero.tipo_cuenta} {p.clipero.numero_cuenta}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="num" style={{ fontSize: 18, fontWeight: 600 }}>{clp(p.pago)}</div>
                    <div className="muted" style={{ fontSize: 11.5 }}>bruto boleta {clp(p.boleta_bruto)}</div>
                  </div>
                </div>
                <div className="entre envuelve" style={{ marginTop: 10 }}>
                  <CopiarDatosPago c={p.clipero} monto={p.pago} />
                  {p.boleta_numero
                    ? <span className="badge verde">Boleta N° {p.boleta_numero}{p.boleta_url && <> · <a className="link" href={p.boleta_url} target="_blank" rel="noreferrer">ver</a></>}</span>
                    : <span className="badge naranjo">Falta la boleta</span>}
                  <Accion className="btn-red btn-sm" disabled={!p.boleta_numero} ok="Marcado como pagado" confirmar={`¿Confirmas que le pagaste ${clp(p.pago)} a ${p.clipero.nombre}?`} hacer={async () => { await admin('marcar_pagada', { id: p.id }); recargar(true) }}>Marcar pagado</Accion>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      {pagados.length > 0 && <>
        <div className="seccion">Pagados</div>
        <div className="card" style={{ padding: '4px 16px' }}>
          {pagados.map(p => (
            <div key={p.id} className="video-row" style={{ borderTop: 'none', borderBottom: '0.5px solid var(--glass-line)' }}>
              <div style={{ flex: 1 }}><b>{p.clipero.nombre}</b> <span className="muted">· {p.campana.nombre}</span><div className="muted" style={{ fontSize: 12 }}>Pagado el {fecha(p.pagado_at)} · boleta N° {p.boleta_numero || '—'}</div></div>
              <b className="num">{clp(p.pago)}</b>
            </div>
          ))}
        </div>
      </>}
    </>
  )
}

// ───── Cliperos ─────
// Datos de pago listos para pegar en el banco
function textoDatosPago(c, monto) {
  return [
    `Nombre: ${c.titular || c.nombre}`,
    `RUT: ${c.rut || '—'}`,
    `Banco: ${c.banco || '—'}`,
    `Tipo de cuenta: ${c.tipo_cuenta || '—'}`,
    `N° de cuenta: ${c.numero_cuenta || '—'}`,
    `Email: ${c.email || '—'}`,
    monto != null ? `Monto: ${clp(monto)}` : null,
  ].filter(Boolean).join('\n')
}

async function copiar(texto, ok = 'Datos copiados') {
  try { await navigator.clipboard.writeText(texto); toast(ok) }
  catch { window.prompt('Copia los datos:', texto) }
}

function CopiarDatosPago({ c, monto, className = 'btn-ghost btn-sm' }) {
  const completos = !!(c.rut && c.banco && c.numero_cuenta && c.titular)
  return <button className={className} disabled={!completos} title={completos ? 'Copia nombre, RUT, banco, tipo y número de cuenta y email' : 'Todavía no completa sus datos de pago'}
    onClick={() => copiar(textoDatosPago(c, monto), 'Datos de pago copiados')}>⧉ Copiar datos de pago</button>
}

function PerfilClipero({ id, onClose }) {
  const { cargando, datos, error, recargar } = useCarga(() => id ? admin('admin_clipero', { id }) : Promise.resolve(null), [id])
  const c = datos?.clipero?.id === id ? datos.clipero : null // nunca mostrar los datos de otro clipero mientras carga
  const Dato = ({ label, valor, copiable }) => (
    <div style={{ minWidth: 0 }}>
      <div className="muted" style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.08em' }}>{label}</div>
      <div className="fila" style={{ gap: 6, fontSize: 14, minWidth: 0 }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: valor ? undefined : 'var(--ink-faint)' }}>{valor || '—'}</span>
        {copiable && valor && <button className="link" style={{ fontSize: 12 }} onClick={() => copiar(String(valor), `${label} copiado`)} title={`Copiar ${label.toLowerCase()}`}>⧉</button>}
      </div>
    </div>
  )
  return (
    <Modal open={!!id} onClose={onClose} title={c ? c.nombre : 'Perfil del clipero'}>
      {!c && !error && <Cargando />}
      {error && <Fallo error={error} reintentar={recargar} />}
      {c && <div style={{ display: 'grid', gap: 16 }}>
        <div className="fila envuelve" style={{ gap: 8 }}>
          <a className="link" href={`https://www.tiktok.com/@${c.tiktok_usuario}`} target="_blank" rel="noreferrer">@{c.tiktok_usuario} ↗</a>
          {c.bloqueada && <span className="badge rojo">Bloqueado</span>}
          <span className="muted" style={{ fontSize: 12 }}>Se registró el {fecha(c.created_at)}{c.invitado_por && ` · llegó por ${c.invitado_por}`}</span>
        </div>
        <div>
          <div className="seccion" style={{ marginTop: 0 }}>Contacto</div>
          <div className="form-row-2" style={{ gap: 12 }}>
            <Dato label="Email" valor={c.email} copiable />
            <Dato label="WhatsApp" valor={c.telefono} copiable />
          </div>
          {c.telefono && <a className="link" style={{ fontSize: 13, display: 'inline-block', marginTop: 8 }} href={`https://wa.me/${c.telefono.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">Escribirle por WhatsApp ↗</a>}
        </div>
        <div>
          <div className="seccion entre" style={{ marginTop: 0 }}>
            <span>Datos de pago</span>
            {c.datos_pago_completos ? <span className="badge verde">Completos</span> : <span className="badge naranjo">Incompletos</span>}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
            <Dato label="Titular" valor={c.titular} copiable /><Dato label="RUT" valor={c.rut} copiable />
            <Dato label="Banco" valor={c.banco} /><Dato label="Tipo de cuenta" valor={c.tipo_cuenta} />
            <Dato label="N° de cuenta" valor={c.numero_cuenta} copiable />
          </div>
          <div style={{ marginTop: 12 }}><CopiarDatosPago c={c} className="btn-red" /></div>
        </div>
        <div>
          <div className="seccion" style={{ marginTop: 0 }}>Campañas ({datos.campanas.length})</div>
          {!datos.campanas.length && <div className="muted" style={{ fontSize: 13 }}>Todavía no postula a ninguna.</div>}
          {datos.campanas.map(p => (
            <div key={p.id} className="video-row envuelve">
              <span style={{ flex: 1, minWidth: 160 }}>{p.nombre}</span>
              <Badge estado={p.estado} />
              {p.meta_views ? <span className="num muted" style={{ fontSize: 12 }}>{compacto(p.views)} / {compacto(p.meta_views)} · {p.videos} videos{p.rechazados ? ` · ${p.rechazados} rechazados` : ''}</span> : null}
              {p.pago ? <b className="num" style={{ fontSize: 13 }}>{clp(p.pago)}</b> : null}
            </div>
          ))}
        </div>
      </div>}
    </Modal>
  )
}

function CliperosAdmin() {
  const { cargando, datos, error, recargar } = useCarga(() => admin('admin_cliperos'))
  const [verId, setVerId] = useState(null)
  if (cargando && !datos) return <Cargando />
  if (error) return <Fallo error={error} reintentar={recargar} />
  return (
    <>
      <h1 style={{ marginBottom: 16 }}>Cliperos</h1>
      {!datos.cliperos.length && <div className="card vacio">Todavía no se registra nadie. Comparte el link de invitación de una campaña.</div>}
      {datos.cliperos.length > 0 && <div className="card tabla-wrap">
        <table className="tabla">
          <thead><tr>{['Clipero', 'Activas', 'Cumplidas', 'Incumplidas', 'Views', 'Pagado', ''].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {datos.cliperos.map(c => (
              <tr key={c.id} style={{ opacity: c.bloqueada ? .5 : 1 }}>
                <td className="td"><button className="link" style={{ color: 'var(--ink)', fontWeight: 600 }} onClick={() => setVerId(c.id)}>{c.nombre}</button> <a className="link" href={`https://www.tiktok.com/@${c.tiktok_usuario}`} target="_blank" rel="noreferrer">@{c.tiktok_usuario}</a>
                  {c.datos_pago_completos ? <span className="badge verde" style={{ marginLeft: 6 }}>Datos de pago ✓</span> : null}
                  <div className="muted" style={{ fontSize: 11.5 }}>{c.email}{c.telefono && ` · ${c.telefono}`}{c.invitado_por && ` · llegó por ${c.invitado_por}`}</div></td>
                <td className="td num">{c.campanas}</td><td className="td num">{c.cumplidas}</td>
                <td className="td num" style={{ color: c.incumplidas ? '#B02A30' : undefined }}>{c.incumplidas}</td>
                <td className="td num">{compacto(c.views)}</td><td className="td num">{clp(c.pagado)}</td>
                <td className="td"><div className="fila" style={{ gap: 6, justifyContent: 'flex-end' }}><button className="btn-ghost btn-sm" onClick={() => setVerId(c.id)}>Ver perfil</button><Accion className="btn-ghost btn-sm" confirmar={c.bloqueada ? null : `¿Bloquear a ${c.nombre}? No podrá entrar.`} ok={c.bloqueada ? 'Desbloqueado' : 'Bloqueado'} hacer={async () => { await admin('bloquear_clipero', { id: c.id, bloquear: !c.bloqueada }); recargar(true) }}>{c.bloqueada ? 'Desbloquear' : 'Bloquear'}</Accion></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      <PerfilClipero id={verId} onClose={() => setVerId(null)} />
    </>
  )
}

// ───── Ajustes ─────
function AjustesAdmin() {
  const { cargando, datos, error, recargar } = useCarga(() => admin('ajustes'))
  const [f, setF] = useState(null)
  useEffect(() => { if (datos) setF(datos.ajustes) }, [datos])
  if (cargando && !f) return <Cargando />
  if (error) return <Fallo error={error} reintentar={recargar} />
  if (!f) return null
  const set = k => e => setF({ ...f, [k]: e.target.value })
  return (
    <div style={{ maxWidth: 620 }}>
      <h1 style={{ marginBottom: 4 }}>Ajustes</h1>
      <p className="muted" style={{ fontSize: 13, marginBottom: 16 }}>Datos que ven los cliperos para emitir su boleta de honorarios.</p>
      <div className="card" style={{ padding: 20 }}>
        <Campo label="Razón social"><input className="input" value={f.razon_social} onChange={set('razon_social')} /></Campo>
        <div className="form-row-2">
          <Campo label="RUT"><input className="input" value={f.rut} onChange={set('rut')} /></Campo>
          <Campo label="Retención honorarios (%)" ayuda="2026: 15,25%"><input className="input" inputMode="decimal" value={f.retencion_pct} onChange={set('retencion_pct')} /></Campo>
        </div>
        <Campo label="Giro"><input className="input" value={f.giro} onChange={set('giro')} /></Campo>
        <Campo label="Dirección"><input className="input" value={f.direccion} onChange={set('direccion')} /></Campo>
        <div className="form-row-2">
          <Campo label="Email para recibir boletas"><input className="input" type="email" value={f.email_boletas} onChange={set('email_boletas')} /></Campo>
          <Campo label="WhatsApp para recibir boletas"><input className="input" type="tel" placeholder="+56 9…" value={f.whatsapp_boletas || ''} onChange={set('whatsapp_boletas')} /></Campo>
        </div>
        <Accion className="btn-red" ok="Ajustes guardados" hacer={() => admin('guardar_ajustes', f)}>Guardar</Accion>
      </div>
      <Seguridad />
    </div>
  )
}


// Estado de seguridad de la base y de Supabase (solo lectura)
function Seguridad() {
  const { cargando, datos, error, recargar } = useCarga(() => admin('seguridad'))
  if (cargando && !datos) return <div className="card" style={{ padding: 20, marginTop: 14 }}><Cargando /></div>
  if (error) return <div className="card" style={{ padding: 20, marginTop: 14 }}><Fallo error={error} reintentar={recargar} /></div>
  const a = datos.auth
  const items = [
    [!datos.sin_rls.length, 'RLS activado en todas las tablas', datos.sin_rls.length ? `Sin RLS: ${datos.sin_rls.join(', ')}. Corre supabase/seguridad.sql.` : 'La clave pública de Supabase no puede leer la base.'],
    [!datos.con_permisos_publicos.length, 'Sin permisos para la clave pública', datos.con_permisos_publicos.length ? `Con permisos: ${datos.con_permisos_publicos.join(', ')}. Corre supabase/seguridad.sql.` : 'Los roles anon y authenticated no tienen acceso a las tablas.'],
    [datos.limite_intentos, 'Límite de intentos de login', datos.limite_intentos ? 'Activo para cliperos.' : 'Falta la tabla clip_intentos: corre supabase/seguridad.sql.'],
  ]
  if (a?.error) items.push([false, 'Configuración de Supabase Auth', `No se pudo leer: ${a.error}`])
  else if (a) {
    items.push([!a.registro_abierto, 'Registro público de Supabase cerrado', a.registro_abierto
      ? 'Está abierto: cualquiera puede crearse una cuenta. Roster igual no la deja entrar (solo la agencia), pero ciérralo: Supabase → Authentication → Sign In / Providers → desactivar "Allow new users to sign up".'
      : 'Nadie puede crearse una cuenta de Supabase por su cuenta.'])
    items.push([a.admin_emails > 0, 'Lista de emails de la agencia (ADMIN_EMAILS)', a.admin_emails > 0
      ? `${a.admin_emails} email${a.admin_emails > 1 ? 's' : ''} autorizado${a.admin_emails > 1 ? 's' : ''}.`
      : 'No está configurada: por ahora solo entran las cuentas que ya existían antes del 1 de diciembre. Agrega ADMIN_EMAILS en Vercel.'])
  } else items.push([true, 'Modo local de prueba', 'La revisión de Supabase Auth se hace en producción.'])
  return (
    <div className="card" style={{ padding: 20, marginTop: 14 }}>
      <div className="entre"><div className="seccion" style={{ margin: 0 }}>Seguridad</div><button className="link" style={{ fontSize: 12 }} onClick={() => recargar()}>Revisar de nuevo</button></div>
      <div style={{ marginTop: 10 }}>
        {items.map(([ok, titulo, detalle]) => (
          <div key={titulo} className="video-row" style={{ alignItems: 'flex-start' }}>
            <span className={`badge ${ok ? 'verde' : 'rojo'}`}>{ok ? '✓' : '✕'}</span>
            <div style={{ flex: 1 }}><b style={{ fontSize: 13 }}>{titulo}</b><div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{detalle}</div></div>
          </div>
        ))}
      </div>
    </div>
  )
}
