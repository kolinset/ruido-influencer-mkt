// Links a perfiles y videos pensados para el dedo: en el celular cada perfil abre TikTok/Instagram
// (la app si está instalada) y los botones miden al menos 40px de alto.

const limpiarUsuario = u => String(u || '').trim().replace(/^https?:\/\/(www\.)?(tiktok|instagram)\.com\//i, '').replace(/^@+/, '').split(/[/?#\s]/)[0]

// Link al perfil: el guardado si es un link web válido; si no, se arma con el usuario.
export function urlPerfil(plat, usuario, link) {
  if (link && /^https:\/\//i.test(String(link).trim())) return String(link).trim()
  const u = limpiarUsuario(usuario)
  if (!u || !/^[\w.]+$/.test(u)) return null
  return /^ig|instagram/i.test(plat) ? `https://www.instagram.com/${u}/` : `https://www.tiktok.com/@${u}`
}

export const usuarioConArroba = u => { const x = limpiarUsuario(u); return x ? '@' + x : '' }

const BASE = {
  display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 40, padding: '0 12px', borderRadius: 10,
  fontSize: 13, fontWeight: 500, textDecoration: 'none', WebkitTapHighlightColor: 'rgba(196,80,26,.15)', touchAction: 'manipulation',
  maxWidth: '100%', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
}

// Chip del perfil para el celular: "TikTok @usuario · 1.4M ↗"
export function PerfilChip({ plat, usuario, link, seguidores, fmtSeg }) {
  const url = urlPerfil(plat, usuario, link)
  const nombre = usuarioConArroba(usuario)
  if (!nombre) return null
  const esIG = /^ig|instagram/i.test(plat)
  const contenido = <>
    <span style={{ fontSize: 10.5, fontWeight: 600, opacity: .7 }}>{esIG ? 'IG' : 'TT'}</span>
    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{nombre}</span>
    {seguidores > 0 && fmtSeg && <span style={{ color: '#999', fontWeight: 400 }}>· {fmtSeg(seguidores)}</span>}
    {url && <span style={{ fontSize: 11, opacity: .6 }}>↗</span>}
  </>
  const estilo = { ...BASE, minHeight: 36, padding: '0 10px', background: '#F7F7F5', border: '0.5px solid #E5E5E2', color: url ? '#1A1A1A' : '#777' }
  return url
    ? <a href={url} target="_blank" rel="noopener noreferrer" style={estilo} aria-label={`Abrir perfil ${nombre} en ${esIG ? 'Instagram' : 'TikTok'}`}>{contenido}</a>
    : <span style={estilo}>{contenido}</span>
}

// Botón "Ver video" grande, para el celular
export function BotonVideo({ href, children = 'Ver video ↗' }) {
  if (!href) return null
  return <a href={href} target="_blank" rel="noopener noreferrer"
    style={{ ...BASE, background: 'rgba(196,80,26,.08)', color: '#C4501A', flexShrink: 0 }}>{children}</a>
}

// Usuario como link al perfil (tablas de escritorio y listas)
export function LinkPerfil({ plat, usuario, link, children, style }) {
  const url = urlPerfil(plat, usuario, link)
  const texto = children ?? usuarioConArroba(usuario)
  if (!url) return <span style={style}>{texto}</span>
  return <a href={url} target="_blank" rel="noopener noreferrer"
    style={{ color: 'inherit', textDecoration: 'none', touchAction: 'manipulation', ...style }}
    onMouseEnter={e => { e.currentTarget.style.color = '#C4501A' }} onMouseLeave={e => { e.currentTarget.style.color = '' }}>{texto}</a>
}
