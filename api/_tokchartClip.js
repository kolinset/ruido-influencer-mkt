import { tokchart, TT_REPORT_BASE } from './_tokchartApi.js'
import { fetchReport } from './_tokchartReport.js'

// Tokchart para Kolinset Clips:
// - leer(url): lee el reporte público (views, likes, comentarios… de cada video). No necesita token.
// - crear/actualizar: crean el reporte de la campaña y le mandan los links de los cliperos. Necesitan TOKCHART_API_TOKEN.
export function crearTokchart(token) {
  const tc = { leer: async url => (await fetchReport(url)).posts }
  if (!token) return tc
  const llamar = (path, body) => tokchart(path, body, token)
  return {
    ...tc,
    async crear(name, links) {
      const r = await llamar('/campaigns/tiktok', { name, links })
      if (!r.uuid) throw new Error('Tokchart no devolvió el identificador del reporte.')
      return { uuid: r.uuid, url: TT_REPORT_BASE + r.uuid }
    },
    // Tokchart reemplaza la lista con lo que recibe: siempre se manda completa
    actualizar: (uuid, links) => llamar(`/campaigns/tiktok/${uuid}`, { links }),
  }
}
