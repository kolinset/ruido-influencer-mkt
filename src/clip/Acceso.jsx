import { useState, useEffect } from 'react'
import { navegar } from '../lib/ruta'
import { llamar, clp, num, compacto } from './api'
import { Marca, Campo, Cargando, Fallo, useCarga, toast } from './ui'

function Caja({ children, ancho = 420 }) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="card" style={{ width: '100%', maxWidth: ancho, padding: '34px 30px', background: '#fff' }}>{children}</div>
    </div>
  )
}

function FormEntrar({ onSesion, despues }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState('')
  const [error, setError] = useState(''), [ocupado, setOcupado] = useState(false)
  async function enviar(e) {
    e.preventDefault(); setOcupado(true); setError('')
    try { const { token } = await llamar('login', { email, password }); onSesion(token); await despues?.() }
    catch (e) { setError(e.message); setOcupado(false) }
  }
  return (
    <form onSubmit={enviar}>
      <Campo label="Email"><input className="input" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus /></Campo>
      <Campo label="Contraseña"><input className="input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Campo>
      {error && <div className="aviso rojo" style={{ marginBottom: 12 }}>{error}</div>}
      <button className="btn-red" style={{ width: '100%', justifyContent: 'center' }} disabled={ocupado || !email || !password}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
    </form>
  )
}

function FormRegistro({ onSesion, inviteToken, textoBoton = 'Crear mi cuenta' }) {
  const [f, setF] = useState({ nombre: '', email: '', password: '', tiktok_usuario: '', telefono: '' })
  const [error, setError] = useState(''), [ocupado, setOcupado] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })
  async function enviar(e) {
    e.preventDefault(); setOcupado(true); setError('')
    try {
      const { token, postulacion } = await llamar('registro', { ...f, invite_token: inviteToken })
      onSesion(token)
      if (postulacion?.ok) toast('¡Cuenta creada y postulación enviada!')
      else if (postulacion?.error) toast(`Cuenta creada. ${postulacion.error}`, true)
      else toast('¡Cuenta creada!')
      navegar(postulacion?.ok ? '/clip/mis' : '/clip/campanas')
    } catch (e) { setError(e.message); setOcupado(false) }
  }
  return (
    <form onSubmit={enviar}>
      <Campo label="Nombre y apellido"><input className="input" autoComplete="name" value={f.nombre} onChange={set('nombre')} /></Campo>
      <Campo label="Usuario de TikTok"><input className="input" placeholder="@tuusuario" value={f.tiktok_usuario} onChange={set('tiktok_usuario')} /></Campo>
      <Campo label="Email"><input className="input" type="email" autoComplete="email" value={f.email} onChange={set('email')} /></Campo>
      <div className="form-row-2">
        <Campo label="Contraseña"><input className="input" type="password" autoComplete="new-password" placeholder="Mínimo 8 caracteres" value={f.password} onChange={set('password')} /></Campo>
        <Campo label="WhatsApp"><input className="input" type="tel" autoComplete="tel" inputMode="tel" required placeholder="+56 9 1234 5678" value={f.telefono} onChange={set('telefono')} /></Campo>
      </div>
      <div className="aviso gris" style={{ marginBottom: 14, fontSize: 12.5 }}>
        🔒 Todos los datos que nos entregas son privados. Tu WhatsApp es para que seas parte de la <b>comunidad de clippers KOLINSET</b> y te enteres de las campañas que vamos publicando.
      </div>
      {error && <div className="aviso rojo" style={{ marginBottom: 12 }}>{error}</div>}
      <button className="btn-red" style={{ width: '100%', justifyContent: 'center' }} disabled={ocupado}>{ocupado ? 'Creando…' : textoBoton}</button>
    </form>
  )
}

export function Entrar({ onSesion }) {
  return (
    <Caja>
      <Marca />
      <h1 style={{ marginTop: 26, marginBottom: 6 }}>Hola, clipero</h1>
      <p className="muted" style={{ fontSize: 13, marginBottom: 22 }}>Entra para ver tus campañas, subir videos y seguir tus views.</p>
      <FormEntrar onSesion={onSesion} despues={() => navegar('/clip/mis')} />
      <p style={{ fontSize: 13, marginTop: 18, textAlign: 'center' }} className="suave">¿Primera vez? <button className="link" onClick={() => navegar('/clip/registro')}>Crea tu cuenta</button></p>
    </Caja>
  )
}

export function Registro({ onSesion }) {
  return (
    <Caja>
      <Marca />
      <h1 style={{ marginTop: 26, marginBottom: 6 }}>Crea tu cuenta</h1>
      <p className="muted" style={{ fontSize: 13, marginBottom: 22 }}>Postula a campañas de clipping pagadas de artistas.</p>
      <FormRegistro onSesion={onSesion} />
      <p style={{ fontSize: 13, marginTop: 18, textAlign: 'center' }} className="suave">¿Ya tienes cuenta? <button className="link" onClick={() => navegar('/clip/entrar')}>Entra</button></p>
    </Caja>
  )
}

// Link de invitación de una campaña: cuánto paga, la meta y crear cuenta para postular
export function Invitacion({ token, sesion, onSesion }) {
  const { cargando, datos, error } = useCarga(() => llamar('invitacion', { token }), [token])
  const [modo, setModo] = useState('registro')
  const [postulando, setPostulando] = useState(false)
  useEffect(() => { if (sesion) setModo('postular') }, [sesion])

  if (cargando) return <Cargando />
  if (error) return <Caja><Marca /><div style={{ marginTop: 24 }}><Fallo error={error} /></div><button className="btn-ghost" onClick={() => navegar('/clip')}>Ir a Kolinset Clips</button></Caja>
  const c = datos.campana
  const abierta = c.estado === 'publicada' && c.cupos_libres > 0

  async function postular() {
    setPostulando(true)
    try { await llamar('postular', { campana_id: c.id }); toast('¡Postulación enviada!'); navegar('/clip/mis') }
    catch (e) { toast(e.message, true); if (e.status === 409) navegar('/clip/mis'); setPostulando(false) }
  }

  return (
    <div className="clip-shell angosto">
      <div className="clip-top"><Marca onClick={() => navegar('/clip')} />{!sesion && <button className="btn-ghost btn-sm" onClick={() => setModo('entrar')}>Ya tengo cuenta</button>}</div>

      <div className="hero-inv">
        <div style={{ fontSize: 12, letterSpacing: '.12em', textTransform: 'uppercase', opacity: .75 }}>Te invitaron a una campaña de clipping</div>
        <div style={{ fontSize: 20, fontWeight: 600, marginTop: 10, color: '#fff' }}>{c.artista && c.cancion ? `${c.artista} — ${c.cancion}` : c.nombre}</div>
        <div className="monto">{clp(c.pago_clipero)}</div>
        <div style={{ fontSize: 15, opacity: .9 }}>al llegar a <b style={{ color: '#fff' }}>{num(c.meta_clipero)} views</b> con los videos que quieras</div>
        <div className="fila envuelve" style={{ marginTop: 18, gap: 8 }}>
          <span className="chip fuerte">⚡ Pago instantáneo al cumplir la meta</span>
          <span className="chip">⏱ {c.duracion_dias} días</span>
          <span className="chip">👥 {c.cupos_libres} de {c.slots} cupos libres</span>
        </div>
      </div>

      <div className="card" style={{ padding: 22, marginTop: 14 }}>
        <div className="seccion" style={{ marginTop: 0 }}>Cómo funciona</div>
        <ol style={{ paddingLeft: 18, fontSize: 13.5, lineHeight: 1.7 }} className="suave">
          <li>Crea tu cuenta y postula. La agencia te acepta para trabajar la campaña.</li>
          <li>Sube tus clips a TikTok y pega los links. Medimos tus views automáticamente.</li>
          <li>Llega a {compacto(c.meta_clipero)} views en {c.duracion_dias} días. Publica seguido: si dejas de publicar puedes salir por inactividad.</li>
          <li>Emite tu boleta de honorarios y recibe {clp(c.pago_clipero)}. No borres tus videos después de cumplir.</li>
        </ol>
        {c.descripcion && <><div className="seccion">La campaña</div><div className="pre suave" style={{ fontSize: 13.5 }}>{c.descripcion}</div></>}
        {c.requisitos && <><div className="seccion">Requisitos</div><div className="pre suave" style={{ fontSize: 13.5 }}>{c.requisitos}</div></>}
      </div>

      <div className="card" style={{ padding: 22, marginTop: 14, background: '#fff' }}>
        {!abierta ? (
          <div className="aviso gris">Esta campaña ya no tiene cupos o no está recibiendo postulaciones. Crea tu cuenta igual para ver las próximas campañas.</div>
        ) : modo === 'postular' ? (
          <>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>¿Te sumas?</div>
            <p className="muted" style={{ fontSize: 13, marginBottom: 16 }}>Te avisamos apenas la agencia acepte tu postulación.</p>
            <button className="btn-red" style={{ width: '100%', justifyContent: 'center' }} disabled={postulando} onClick={postular}>{postulando ? 'Enviando…' : 'Postular a esta campaña'}</button>
          </>
        ) : modo === 'entrar' ? (
          <>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Entra para postular</div>
            <FormEntrar onSesion={onSesion} despues={() => setModo('postular')} />
            <p style={{ fontSize: 13, marginTop: 14, textAlign: 'center' }}><button className="link" onClick={() => setModo('registro')}>No tengo cuenta</button></p>
          </>
        ) : (
          <>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Crea tu cuenta y postula</div>
            <p className="muted" style={{ fontSize: 13, marginBottom: 16 }}>Toma 30 segundos.</p>
            <FormRegistro onSesion={onSesion} inviteToken={token} textoBoton="Crear cuenta y postular" />
          </>
        )}
        {!abierta && !sesion && <div style={{ marginTop: 14 }}><FormRegistro onSesion={onSesion} /></div>}
      </div>
    </div>
  )
}
