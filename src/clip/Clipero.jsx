import { useState, useEffect } from 'react'
import { navegar } from '../lib/ruta'
import { llamar, clp, num, compacto, fecha, fechaLarga, hace } from './api'
import { Marca, Progreso, ViewsDeMeta, Badge, useCarga, Cargando, Fallo, Accion, Campo, Modal, toast } from './ui'

const SECCIONES = [
  ['mis', 'Mis campañas', '◎'], ['campanas', 'Feed', '✦'], ['pagos', 'Pagos', '$'], ['avisos', 'Avisos', '●'], ['perfil', 'Perfil', '☺'],
]

export default function Clipero({ seccion, onSalir, onToken }) {
  const yo = useCarga(() => llamar('yo'), [seccion])
  useEffect(() => { if (yo.error?.status === 401) onSalir() }, [yo.error])
  const sinLeer = yo.datos?.sin_leer || 0
  const ir = s => navegar(`/clip/${s}`)
  const actual = SECCIONES.some(([k]) => k === seccion) ? seccion : 'mis'

  return (
    <div className="clip-shell">
      <div className="clip-top">
        <Marca onClick={() => ir('mis')} />
        <div className="clip-tabs desk">
          {SECCIONES.map(([k, t]) => (
            <button key={k} className={`clip-tab ${actual === k ? 'on' : ''}`} onClick={() => ir(k)}>{t}{k === 'avisos' && sinLeer > 0 && <span className="pill">{sinLeer}</span>}</button>
          ))}
        </div>
      </div>

      {actual === 'mis' && <MisCampanas perfil={yo.datos} />}
      {actual === 'campanas' && <Feed />}
      {actual === 'pagos' && <Pagos />}
      {actual === 'avisos' && <Avisos onLeidas={() => yo.recargar(true)} />}
      {actual === 'perfil' && <Perfil yo={yo} onSalir={onSalir} onToken={onToken} />}

      <nav className="clip-bottom">
        {SECCIONES.map(([k, t, ico]) => (
          <button key={k} className={actual === k ? 'on' : ''} onClick={() => ir(k)}>
            <span className="ico">{ico}</span>{t.replace('Mis campañas', 'Mías')}{k === 'avisos' && sinLeer > 0 && <span className="pill">{sinLeer}</span>}
          </button>
        ))}
      </nav>
    </div>
  )
}

// ───── Mis campañas ─────
function MisCampanas({ perfil }) {
  const { cargando, datos, error, recargar } = useCarga(() => llamar('mis_campanas'))
  if (cargando && !datos) return <Cargando />
  if (error) return <Fallo error={error} reintentar={recargar} />
  const ps = datos.participaciones
  const trabajando = ps.filter(p => ['activa', 'meta_lograda'].includes(p.estado))
  const esperando = ps.filter(p => p.estado === 'solicitada')
  const historial = ps.filter(p => ['pagada', 'incumplida', 'rechazada'].includes(p.estado))
  const nombre = perfil?.perfil?.nombre?.split(' ')[0]

  return (
    <>
      <h1 style={{ marginBottom: 4 }}>{nombre ? `Hola, ${nombre}` : 'Mis campañas'}</h1>
      <p className="muted" style={{ fontSize: 13, marginBottom: 18 }}>
        {trabajando.length ? `Estás trabajando ${trabajando.length} campaña${trabajando.length > 1 ? 's' : ''}.` : 'Todavía no estás trabajando ninguna campaña.'}
      </p>

      {!ps.length && (
        <div className="card vacio">
          <div style={{ fontSize: 15, color: 'var(--ink)', marginBottom: 6 }}>Empieza por el feed</div>
          Postula a una campaña y cuando la agencia te acepte, aquí vas a ver tu meta y tus views.
          <div style={{ marginTop: 16 }}><button className="btn-red" onClick={() => navegar('/clip/campanas')}>Ver campañas disponibles</button></div>
        </div>
      )}

      <div style={{ display: 'grid', gap: 14 }}>
        {trabajando.map(p => <TarjetaTrabajo key={p.id} p={p} boleta={datos.boleta} perfil={perfil} recargar={() => recargar(true)} />)}
      </div>

      {esperando.length > 0 && <>
        <div className="seccion">Esperando respuesta</div>
        <div className="grid-cards">
          {esperando.map(p => (
            <div key={p.id} className="card" style={{ padding: 16 }}>
              <div className="entre"><b style={{ fontSize: 14 }}>{p.campana.nombre}</b><Badge estado={p.estado} /></div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>Postulaste {hace(p.solicitada_at)}. Te avisamos cuando la agencia responda.</div>
            </div>
          ))}
        </div>
      </>}

      {historial.length > 0 && <>
        <div className="seccion">Historial</div>
        <div className="card" style={{ padding: '4px 16px' }}>
          {historial.map(p => (
            <div key={p.id} className="video-row" style={{ borderTop: 'none', borderBottom: '0.5px solid var(--glass-line)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 500 }}>{p.campana.nombre}</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {p.estado === 'pagada' ? `${clp(p.pago)} pagado el ${fecha(p.pagado_at)}` : p.estado === 'incumplida' ? p.motivo_incumplimiento : `Postulación del ${fecha(p.solicitada_at)}`}
                </div>
              </div>
              {p.meta_views ? <span className="num muted" style={{ fontSize: 12 }}>{compacto(p.views)} views</span> : null}
              <Badge estado={p.estado} />
            </div>
          ))}
        </div>
      </>}
    </>
  )
}

function TarjetaTrabajo({ p, boleta, perfil, recargar }) {
  const [url, setUrl] = useState('')
  const [verVideos, setVerVideos] = useState(true)
  const lograda = p.estado === 'meta_lograda'
  const falta = Math.max(0, p.meta_views - p.views)

  const [agregando, setAgregando] = useState(false)
  const nLinks = new Set(url.split(/[\s,;"]+/).filter(x => /^https?:\/\//i.test(x))).size
  async function agregar(e) {
    e.preventDefault(); setAgregando(true)
    try {
      const r = await llamar('agregar_videos', { participacion_id: p.id, texto: url })
      const n = r.agregados.length
      const partes = []
      if (n) partes.push(n === 1 ? '1 video agregado' : `${n} videos agregados`)
      if (r.repetidos.length) partes.push(`${r.repetidos.length} ya estaba${r.repetidos.length === 1 ? '' : 'n'} subido${r.repetidos.length === 1 ? '' : 's'}`)
      if (r.invalidos.length) partes.push(`${r.invalidos.length} no ${r.invalidos.length === 1 ? 'es un video' : 'son videos'} de TikTok`)
      // Lo que no entró queda en el cuadro para que lo puedan corregir
      setUrl(r.invalidos.join('\n'))
      toast(partes.join(' · '), !n)
      if (n) recargar()
    }
    catch (err) { toast(err.message, true) } finally { setAgregando(false) }
  }

  return (
    <div className="card" style={{ padding: 20 }}>
      <div className="entre" style={{ alignItems: 'flex-start' }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-.01em' }}>{p.campana.nombre}</div>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>Pago al cumplir: <b className="suave">{clp(p.pago)}</b></div>
        </div>
        <Badge estado={p.estado} />
      </div>

      <div style={{ margin: '18px 0 8px' }} className="entre">
        <ViewsDeMeta views={p.views} meta={p.meta_views} />
        <span className="num" style={{ fontWeight: 600 }}>{Math.floor(p.progreso * 100)}%</span>
      </div>
      <Progreso views={p.views} meta={p.meta_views} />

      <div className="stats" style={{ marginTop: 16 }}>
        {lograda
          ? <div className="stat"><b>{fecha(p.pago_programado)}</b><span>Viernes de pago</span></div>
          : <div className="stat"><b>{p.dias_restantes}</b><span>Días restantes</span></div>}
        <div className="stat"><b>{p.videos}</b><span>Videos</span></div>
        {!lograda && <div className="stat"><b>{compacto(falta)}</b><span>Views que faltan</span></div>}
      </div>

      {p.inactivo && (
        <div className="aviso rojo" style={{ marginTop: 16 }}>
          <span>⚠︎</span>
          <span>Llevas <b>{p.dias_sin_publicar} días sin publicar</b>. Puedes ser sacado de la campaña por inactividad: eso es incumplimiento y no se paga nada. Sube un video hoy.</span>
        </div>
      )}
      {!p.inactivo && p.estado === 'activa' && p.dias_sin_publicar != null && (
        <div className="aviso gris" style={{ marginTop: 16 }}>Publica al menos cada {p.campana.inactividad_dias} días para no quedar inactivo. Plazo hasta el {fecha(p.vence_at)}.</div>
      )}

      {lograda && <PanelBoleta p={p} boleta={boleta} perfil={perfil} recargar={recargar} />}

      {p.estado === 'activa' && (
        <form onSubmit={agregar} style={{ marginTop: 16 }}>
          <div className="fila" style={{ alignItems: 'flex-end' }}>
            <textarea className="input" rows={nLinks > 1 ? Math.min(6, nLinks + 1) : 1} style={{ resize: 'vertical', minHeight: 40, lineHeight: 1.45 }}
              placeholder="Pega el link de tu video de TikTok (puedes pegar varios, uno por línea)" value={url} onChange={e => setUrl(e.target.value)} />
            <button className="btn-red" type="submit" disabled={agregando || !url.trim()} style={{ flexShrink: 0 }}>
              {agregando ? '…' : nLinks > 1 ? `Agregar ${nLinks}` : 'Agregar'}
            </button>
          </div>
          {nLinks > 30 && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>Máximo 30 links por vez.</div>}
        </form>
      )}

      {(p.campana.requisitos || p.campana.audio_url) && p.estado === 'activa' && (
        <details style={{ marginTop: 14, fontSize: 13 }}>
          <summary className="suave" style={{ cursor: 'pointer' }}>Requisitos de la campaña</summary>
          <div className="pre suave" style={{ marginTop: 8 }}>{p.campana.requisitos}</div>
          {p.campana.audio_url && <a className="link" href={p.campana.audio_url} target="_blank" rel="noreferrer">Abrir audio / sonido →</a>}
        </details>
      )}

      {p.lista_videos.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <button className="link" style={{ fontSize: 12.5 }} onClick={() => setVerVideos(!verVideos)}>{verVideos ? 'Ocultar' : 'Ver'} mis videos ({p.lista_videos.length})</button>
          {verVideos && <div style={{ marginTop: 6 }}>
            {p.lista_videos.map(v => (
              <div key={v.id} className="video-row envuelve">
                <a href={v.url} target="_blank" rel="noreferrer" style={v.estado === 'rechazado' ? { textDecoration: 'line-through', color: 'var(--ink-faint)' } : undefined}>{v.url.replace('https://www.tiktok.com/', '')}</a>
                {v.estado === 'rechazado' ? <span className="badge rojo">Rechazado</span> : v.estado === 'eliminado' ? <span className="badge rojo">No disponible</span> : <>
                  {(v.likes > 0 || v.comments > 0) && <span className="muted num" style={{ fontSize: 11.5 }}>♥ {compacto(v.likes)} · 💬 {compacto(v.comments)}</span>}
                  <span className="num" style={{ fontWeight: 500 }}>{num(v.views)}</span>
                </>}
                {v.estado === 'rechazado' && <div className="aviso rojo" style={{ flexBasis: '100%', padding: '7px 11px', fontSize: 12.5 }}>Motivo: {v.motivo_rechazo}. Este video no suma views.</div>}
                {p.estado === 'activa' && v.estado !== 'rechazado' && <Accion className="btn-icon btn-icon-danger" title="Quitar (solo antes de la meta)" confirmar="¿Quitar este video de la campaña? Dejará de sumar views." hacer={async () => { await llamar('quitar_video', { video_id: v.id }); recargar() }}>✕</Accion>}
              </div>
            ))}
          </div>}
        </div>
      )}
    </div>
  )
}

function PanelBoleta({ p, boleta, perfil, recargar }) {
  const [numero, setNumero] = useState(p.boleta_numero || ''), [url, setUrl] = useState(p.boleta_url || '')
  const datosOk = perfil?.datos_pago_completos
  return (
    <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
      <div className="aviso verde"><span>✓</span><span><b>¡Lograste la meta!</b> Te pagamos el <b>{fechaLarga(p.pago_programado)}</b>. No borres tus videos: borrarlos después de cumplir es incumplimiento y se pierde el pago.</span></div>
      <div className="card" style={{ padding: 16, background: 'rgba(255,255,255,.7)' }}>
        <div style={{ fontWeight: 600, marginBottom: 8 }}>{p.boleta_numero ? `Boleta N° ${p.boleta_numero} recibida ✓` : 'Emite tu boleta de honorarios'}</div>
        <div className="suave" style={{ fontSize: 13, lineHeight: 1.6 }}>
          Emítela en el SII a nombre de:<br />
          <b>{boleta.razon_social || 'Kolinset'}</b>{boleta.rut && <> · RUT {boleta.rut}</>}<br />
          {boleta.giro && <>{boleta.giro}<br /></>}{boleta.direccion && <>{boleta.direccion}<br /></>}
          Monto bruto: <b>{clp(p.boleta_bruto)}</b> <span className="muted">(con la retención de {boleta.retencion_pct}% recibes {clp(p.pago)} líquido)</span>
        </div>
        {(boleta.email || boleta.whatsapp) && (
          <div className="aviso gris" style={{ marginTop: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Envíanos la boleta</div>
            <div style={{ display: 'grid', gap: 2 }}>
              {boleta.email && <span>Por mail: <a className="link" href={`mailto:${boleta.email}?subject=${encodeURIComponent(`Boleta de honorarios · ${p.campana.nombre}`)}`}>{boleta.email}</a></span>}
              {boleta.whatsapp && <span>Por WhatsApp: <a className="link" href={`https://wa.me/${boleta.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola! Te envío mi boleta de honorarios de la campaña ${p.campana.nombre}.`)}`} target="_blank" rel="noreferrer">{boleta.whatsapp}</a></span>}
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Y anota abajo el número de la boleta.</div>
          </div>
        )}
        {!datosOk && <div className="aviso naranjo" style={{ marginTop: 12 }}>Antes completa tus datos de pago en <button className="link" onClick={() => navegar('/clip/perfil')}>tu perfil</button>.</div>}
        <div className="form-row-2" style={{ marginTop: 12 }}>
          <Campo label="N° de boleta"><input className="input" value={numero} onChange={e => setNumero(e.target.value)} /></Campo>
          <Campo label="Link de la boleta (SII)"><input className="input" placeholder="https://…" value={url} onChange={e => setUrl(e.target.value)} /></Campo>
        </div>
        <Accion className="btn-red" disabled={!numero.trim() || !datosOk} ok="Boleta guardada" hacer={async () => { await llamar('subir_boleta', { participacion_id: p.id, numero, url }); recargar() }}>
          {p.boleta_numero ? 'Actualizar boleta' : 'Enviar boleta'}
        </Accion>
      </div>
    </div>
  )
}

// ───── Feed ─────
function Feed() {
  const { cargando, datos, error, recargar } = useCarga(() => llamar('feed'))
  const [postular, setPostular] = useState(null)
  const [mensaje, setMensaje] = useState('')
  if (cargando && !datos) return <Cargando />
  if (error) return <Fallo error={error} reintentar={recargar} />
  const cs = datos.campanas
  return (
    <>
      <h1 style={{ marginBottom: 4 }}>Campañas disponibles</h1>
      <p className="muted" style={{ fontSize: 13, marginBottom: 18 }}>Postula y, si te aceptan, tienes un plazo para llegar a tu meta de views con los videos que quieras.</p>
      {!cs.length && <div className="card vacio">No hay campañas abiertas en este momento. Vuelve pronto.</div>}
      <div className="grid-cards">
        {cs.map(c => (
          <div key={c.id} className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="entre" style={{ alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 600 }}>{c.artista && c.cancion ? `${c.artista} — ${c.cancion}` : c.nombre}</div>
                <div className="muted" style={{ fontSize: 12 }}>{c.plataforma}</div>
              </div>
              {c.mi_estado ? <Badge estado={c.mi_estado} /> : <span className={`badge ${c.cupos_libres ? 'verde' : 'gris'}`}>{c.cupos_libres ? `${c.cupos_libres} cupo${c.cupos_libres > 1 ? 's' : ''}` : 'Sin cupos'}</span>}
            </div>
            <div>
              <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-.03em' }}>{clp(c.pago_clipero)}</div>
              <div className="suave" style={{ fontSize: 13 }}>al llegar a <b>{num(c.meta_clipero)}</b> views · {c.duracion_dias} días</div>
            </div>
            <Progreso views={c.cupos_ocupados} meta={c.slots} fina />
            <div className="muted" style={{ fontSize: 11.5, marginTop: -6 }}>{c.cupos_ocupados} de {c.slots} cupos tomados</div>
            {c.requisitos && <details style={{ fontSize: 13 }}><summary className="suave" style={{ cursor: 'pointer' }}>Requisitos</summary><div className="pre suave" style={{ marginTop: 6 }}>{c.requisitos}</div></details>}
            <div style={{ marginTop: 'auto' }}>
              {c.mi_estado
                ? <button className="btn-ghost" style={{ width: '100%' }} onClick={() => navegar('/clip/mis')}>Ver en mis campañas</button>
                : <button className="btn-red" style={{ width: '100%', justifyContent: 'center' }} disabled={!c.cupos_libres} onClick={() => { setPostular(c); setMensaje('') }}>Postular</button>}
            </div>
          </div>
        ))}
      </div>
      <Modal open={!!postular} onClose={() => setPostular(null)} title="Postular a la campaña">
        {postular && <>
          <p className="suave" style={{ fontSize: 13.5, marginBottom: 14 }}>
            <b>{postular.nombre}</b><br />Meta: {num(postular.meta_clipero)} views en {postular.duracion_dias} días · Pago: {clp(postular.pago_clipero)}
          </p>
          <Campo label="Mensaje para la agencia (opcional)" ayuda="Cuéntales de tu cuenta: nicho, views promedio, links a clips que te hayan ido bien.">
            <textarea className="input" rows={4} value={mensaje} onChange={e => setMensaje(e.target.value)} />
          </Campo>
          <div className="aviso gris" style={{ marginBottom: 14, fontSize: 12.5 }}>Si dejas de publicar puedes ser sacado por inactividad, y borrar videos después de la meta es incumplimiento. En ambos casos no se paga.</div>
          <Accion className="btn-red" ok="¡Postulación enviada!" hacer={async () => { await llamar('postular', { campana_id: postular.id, mensaje }); setPostular(null); recargar(true) }}>Enviar postulación</Accion>
        </>}
      </Modal>
    </>
  )
}

// ───── Pagos ─────
function Pagos() {
  const { cargando, datos, error, recargar } = useCarga(() => llamar('mis_campanas'))
  if (cargando && !datos) return <Cargando />
  if (error) return <Fallo error={error} reintentar={recargar} />
  const ps = datos.participaciones.filter(p => ['meta_lograda', 'pagada'].includes(p.estado))
  const porCobrar = ps.filter(p => p.estado === 'meta_lograda').reduce((s, p) => s + p.pago, 0)
  const cobrado = ps.filter(p => p.estado === 'pagada').reduce((s, p) => s + p.pago, 0)
  return (
    <>
      <h1 style={{ marginBottom: 16 }}>Pagos</h1>
      <div className="card" style={{ padding: 20, marginBottom: 14 }}>
        <div className="stats"><div className="stat"><b>{clp(porCobrar)}</b><span>Por cobrar</span></div><div className="stat"><b>{clp(cobrado)}</b><span>Cobrado</span></div></div>
      </div>
      {!ps.length && <div className="card vacio">Cuando logres la meta de una campaña, tu pago aparece aquí.</div>}
      {ps.length > 0 && <div className="card" style={{ padding: '4px 16px' }}>
        {ps.map(p => (
          <div key={p.id} className="video-row" style={{ borderTop: 'none', borderBottom: '0.5px solid var(--glass-line)', padding: '12px 0' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 500 }}>{p.campana.nombre}</div>
              <div className="muted" style={{ fontSize: 12 }}>
                {p.estado === 'pagada' ? `Pagado el ${fecha(p.pagado_at)}` : `Se paga el viernes ${fecha(p.pago_programado)}`}
                {' · '}{p.boleta_numero ? `Boleta N° ${p.boleta_numero}` : <b style={{ color: '#9A3D0F' }}>falta tu boleta</b>}
              </div>
            </div>
            <b className="num">{clp(p.pago)}</b>
            <Badge estado={p.estado} />
          </div>
        ))}
      </div>}
    </>
  )
}

// ───── Avisos ─────
function Avisos({ onLeidas }) {
  const { cargando, datos, error, recargar } = useCarga(() => llamar('notificaciones'))
  useEffect(() => { if (datos?.notificaciones.some(n => !n.leida)) llamar('leer_notificaciones').then(onLeidas).catch(() => {}) }, [datos])
  if (cargando && !datos) return <Cargando />
  if (error) return <Fallo error={error} reintentar={recargar} />
  const ICONO = { aceptado: '🎉', meta: '🏁', pago: '💸', inactividad: '⚠︎', incumplimiento: '⛔', video_eliminado: '⚠︎', video_rechazado: '✕', rechazo: '·' }
  return (
    <>
      <h1 style={{ marginBottom: 16 }}>Avisos</h1>
      {!datos.notificaciones.length && <div className="card vacio">Sin avisos por ahora.</div>}
      <div style={{ display: 'grid', gap: 8 }}>
        {datos.notificaciones.map(n => (
          <div key={n.id} className="card" style={{ padding: '12px 16px', display: 'flex', gap: 12, borderLeft: n.leida ? undefined : '3px solid var(--k-orange)' }}>
            <span style={{ fontSize: 16 }}>{ICONO[n.tipo] || '•'}</span>
            <div style={{ flex: 1 }}><div style={{ fontSize: 13.5, lineHeight: 1.5 }}>{n.texto}</div><div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>{hace(n.created_at)}</div></div>
          </div>
        ))}
      </div>
    </>
  )
}

// ───── Perfil ─────
function Perfil({ yo, onSalir, onToken }) {
  const [f, setF] = useState(null)
  const [pass, setPass] = useState({ actual: '', nueva: '' })
  useEffect(() => { if (yo.datos) setF(yo.datos.perfil) }, [yo.datos])
  if (!f) return <Cargando />
  const set = k => e => setF({ ...f, [k]: e.target.value })
  return (
    <div style={{ maxWidth: 620 }}>
      <h1 style={{ marginBottom: 16 }}>Perfil</h1>
      <div className="card" style={{ padding: 20 }}>
        <div className="form-row-2">
          <Campo label="Nombre"><input className="input" value={f.nombre} onChange={set('nombre')} /></Campo>
          <Campo label="Usuario de TikTok"><input className="input" value={f.tiktok_usuario} onChange={set('tiktok_usuario')} /></Campo>
          <Campo label="Email"><input className="input" value={f.email} disabled /></Campo>
          <Campo label="WhatsApp"><input className="input" value={f.telefono} onChange={set('telefono')} /></Campo>
        </div>
        <div className="seccion">Datos de pago (para tu boleta de honorarios)</div>
        <div className="form-row-2">
          <Campo label="Titular de la cuenta"><input className="input" value={f.titular} onChange={set('titular')} /></Campo>
          <Campo label="RUT"><input className="input" placeholder="12.345.678-9" value={f.rut} onChange={set('rut')} /></Campo>
          <Campo label="Banco"><input className="input" value={f.banco} onChange={set('banco')} /></Campo>
          <Campo label="Tipo de cuenta">
            <select className="input" value={f.tipo_cuenta} onChange={set('tipo_cuenta')}>
              <option value="">Elegir…</option>{['Cuenta corriente', 'Cuenta vista', 'Cuenta RUT', 'Cuenta de ahorro'].map(t => <option key={t}>{t}</option>)}
            </select>
          </Campo>
          <Campo label="Número de cuenta"><input className="input" value={f.numero_cuenta} onChange={set('numero_cuenta')} /></Campo>
        </div>
        <Accion className="btn-red" ok="Perfil guardado" hacer={async () => { await llamar('guardar_perfil', f); yo.recargar(true) }}>Guardar</Accion>
      </div>

      <div className="card" style={{ padding: 20, marginTop: 14 }}>
        <div className="seccion" style={{ marginTop: 0 }}>Cambiar contraseña</div>
        <div className="form-row-2">
          <Campo label="Actual"><input className="input" type="password" value={pass.actual} onChange={e => setPass({ ...pass, actual: e.target.value })} /></Campo>
          <Campo label="Nueva"><input className="input" type="password" value={pass.nueva} onChange={e => setPass({ ...pass, nueva: e.target.value })} /></Campo>
        </div>
        <Accion disabled={!pass.actual || !pass.nueva} ok="Contraseña cambiada" hacer={async () => { const { token } = await llamar('cambiar_password', pass); onToken(token); setPass({ actual: '', nueva: '' }) }}>Cambiar</Accion>
      </div>
      <button className="btn-ghost" style={{ marginTop: 14 }} onClick={() => { onSalir(); toast('Sesión cerrada') }}>Cerrar sesión</button>
    </div>
  )
}
