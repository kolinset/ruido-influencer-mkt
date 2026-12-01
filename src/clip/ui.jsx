import { useEffect, useState, useCallback } from 'react'
import { num, compacto } from './api'
export { default as Modal } from '../components/Modal'

export function Ambient() {
  return <div className="ambient" aria-hidden="true"><span className="o1" /><span className="o2" /><span className="o3" /><span className="o4" /></div>
}

export function Marca({ onClick, sub = 'Clips' }) {
  return (
    <div className="clip-brand" onClick={onClick}>
      <div className="brand-mark">✂︎</div>
      <div>
        <img src="/logo-kolinset-dark.png" alt="Kolinset" style={{ height: 15, display: 'block' }} />
        <small>{sub}</small>
      </div>
    </div>
  )
}

export function Progreso({ views, meta, fina }) {
  const p = meta ? Math.min(1, views / meta) : 0
  return <div className={`barra ${fina ? 'fina' : ''} ${p >= 1 ? 'lista' : ''}`}><div style={{ width: `${Math.max(p * 100, p > 0 ? 2 : 0)}%` }} /></div>
}

export const ViewsDeMeta = ({ views, meta }) => (
  <span className="num"><b>{num(views)}</b> <span className="muted">/ {compacto(meta)} views</span></span>
)

export const ESTADOS_PART = {
  solicitada: ['Postulación enviada', 'azul'], rechazada: ['No quedaste', 'gris'], activa: ['Trabajando', 'naranjo'],
  meta_lograda: ['Meta lograda', 'verde'], pagada: ['Pagada', 'verde'], incumplida: ['Incumplida', 'rojo'],
}
export const ESTADOS_CAMP = { borrador: ['Borrador', 'gris'], publicada: ['En el feed', 'verde'], cerrada: ['Sin postulaciones', 'azul'], finalizada: ['Finalizada', 'gris'] }
export const Badge = ({ estado, mapa = ESTADOS_PART }) => { const [t, c] = mapa[estado] || [estado, 'gris']; return <span className={`badge ${c}`}>{t}</span> }

export function useCarga(fn, deps = []) {
  const [estado, set] = useState({ cargando: true, datos: null, error: null })
  const recargar = useCallback(async (silencioso) => {
    if (!silencioso) set(s => ({ ...s, cargando: true }))
    try { set({ cargando: false, datos: await fn(), error: null }) } catch (e) { set(s => ({ ...s, cargando: false, error: e })) }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { recargar() }, [recargar])
  return { ...estado, recargar }
}

let avisar = () => {}
export const toast = (texto, error = false) => avisar({ texto, error })
export function Toasts() {
  const [t, set] = useState(null)
  useEffect(() => { avisar = v => { set(v); clearTimeout(avisar.t); avisar.t = setTimeout(() => set(null), 3200) } }, [])
  return t ? <div className={`toast ${t.error ? 'error' : ''}`}>{t.texto}</div> : null
}

// Botón que ejecuta algo async y muestra el error como toast
export function Accion({ hacer, ok, className = 'btn-ghost', children, confirmar, ...rest }) {
  const [ocupado, setOcupado] = useState(false)
  async function click() {
    if (confirmar && !window.confirm(confirmar)) return
    setOcupado(true)
    try { await hacer(); if (ok) toast(ok) } catch (e) { toast(e.message, true) } finally { setOcupado(false) }
  }
  return <button className={className} disabled={ocupado || rest.disabled} onClick={click} {...rest}>{ocupado ? '…' : children}</button>
}

export const Cargando = () => <div className="vacio">Cargando…</div>
export const Fallo = ({ error, reintentar }) => (
  <div className="vacio">{error?.message || 'Algo falló.'}{reintentar && <div style={{ marginTop: 12 }}><button className="btn-ghost" onClick={() => reintentar()}>Reintentar</button></div>}</div>
)

export function Campo({ label, children, ayuda }) {
  return <div className="fg"><label className="label">{label}</label>{children}{ayuda && <div className="muted" style={{ fontSize: 11.5 }}>{ayuda}</div>}</div>
}
