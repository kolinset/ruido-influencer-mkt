import { useRuta, navegar } from '../lib/ruta'
import ClippingAdmin from './Admin'
import ClipApp from './ClipApp'

// Solo en `npm run dev` sin la conexión a Supabase: la pestaña Clipping y las páginas /clip con la base local de prueba.
export default function ClipLocal() {
  const ruta = useRuta()
  if (ruta[0] === 'clip') return <ClipApp />
  if (ruta[0] !== 'clipping') { navegar('/clipping', { reemplazar: true }); return null }
  return (
    <div className="glass-app" style={{ minHeight: '100vh' }}>
      <div style={{ padding: '10px 20px', fontSize: 12, color: '#7A300C', background: 'rgba(229,138,62,.12)' }}>
        Modo local de prueba: solo la pestaña Clipping de Roster, con una base de datos en .clip-dev/ (no toca Roster real).
      </div>
      <ClippingAdmin ruta={ruta.slice(1)} />
    </div>
  )
}
