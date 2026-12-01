import { useState } from 'react'
import { useRuta, navegar } from '../lib/ruta'
import { tokenClipero, setTokenClipero } from './api'
import { Toasts } from './ui'
import { Entrar, Registro, Invitacion } from './Acceso'
import Clipero from './Clipero'
import './clip.css'

// Páginas públicas de los cliperos (sin login de Roster):
// /clip/...          → mis campañas, feed, pagos, avisos, perfil
// /clip/i/<token>    → invitación a una campaña
// /clip/registro, /clip/entrar
export default function ClipApp() {
  const [, seccion, sub] = useRuta() // ['clip', ...]
  const [token, setToken] = useState(tokenClipero())

  const entrarComo = t => { setTokenClipero(t); setToken(t) }
  const salir = () => { setTokenClipero(null); setToken(null); navegar('/clip/entrar') }

  let pagina
  if (seccion === 'i' && sub) pagina = <Invitacion token={sub} sesion={!!token} onSesion={entrarComo} />
  else if (seccion === 'registro') pagina = <Registro onSesion={entrarComo} />
  else if (!token || seccion === 'entrar') pagina = <Entrar onSesion={entrarComo} />
  else pagina = <Clipero seccion={seccion || 'mis'} onSalir={salir} onToken={entrarComo} />

  return <><div className="glass-app" style={{ minHeight: '100vh' }}>{pagina}</div><Toasts /></>
}
