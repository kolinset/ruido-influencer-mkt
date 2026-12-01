// Solo para `npm run dev` en un computador SIN la conexión a Supabase (no se sube a Vercel como función):
// /api/clip funciona con una base local de prueba (PGlite en .clip-dev/) y src/main.jsx muestra la pestaña
// Clipping y las páginas /clip sin login. Con TOKCHART_API_TOKEN en .env.local también crea reportes en Tokchart.
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

export function clipDev(env = {}) {
  return {
    name: 'clip-dev',
    apply: (_config, { command }) => command === 'serve' && !process.env.VITEST && !env.VITE_SUPABASE_URL,
    async configureServer(server) {
      const { PGlite } = await import('@electric-sql/pglite')
      const { ejecutarClip, resolverSesion, ErrorClip } = await import('../api/_clip.js')
      const { expandTikTok } = await import('../api/_tiktok.js')
      const { crearTokchart } = await import('../api/_tokchartClip.js')
      const root = server.config.root
      mkdirSync(resolve(root, '.clip-dev'), { recursive: true })
      const db = new PGlite(resolve(root, '.clip-dev/db'))
      await db.exec(readFileSync(resolve(root, 'supabase/clip.sql'), 'utf8'))
      const secreto = 'clave-local-de-prueba-solo-para-desarrollo'
      const tc = crearTokchart(env.TOKCHART_API_TOKEN)
      console.log(`\n  ✂︎ Clipping en modo local de prueba (.clip-dev/) · agencia: /clipping · cliperos: /clip · Tokchart ${tc.crear ? 'con API' : 'solo lectura'}\n`)

      server.middlewares.use('/api/clip', async (req, res) => {
        const enviar = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
        if (req.method !== 'POST') return enviar(405, { error: 'Método no permitido' })
        let raw = ''
        for await (const c of req) raw += c
        let body = {}
        try { body = JSON.parse(raw || '{}') } catch { return enviar(400, { error: 'JSON inválido' }) }
        const ahora = new Date()
        try {
          const adminEmail = req.headers['x-clip-dev-admin'] === '1' ? 'agencia@local' : null
          const sesion = await resolverSesion(db, { adminEmail, clipToken: req.headers['x-clip-token'], secreto, ahora })
          enviar(200, await ejecutarClip(body.accion, body.datos, { db, sesion, ahora, secreto, tc, expand: expandTikTok, dev: true, ip: req.socket.remoteAddress }))
        } catch (e) {
          if (e instanceof ErrorClip) return enviar(e.status, { error: e.message })
          console.error('[clip]', e)
          enviar(500, { error: e.message })
        }
      })
    },
  }
}
