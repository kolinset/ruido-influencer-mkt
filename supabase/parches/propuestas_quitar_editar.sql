-- Ejecutar en Supabase → SQL Editor (una vez) ANTES de publicar este cambio.
-- Permite dos tipos nuevos de propuesta de los agentes:
--   quitar_influencers  (sacar influencers de una campaña, al aprobar)
--   editar_campana      (cambiar budget, brief, artista, canción, plataforma o fechas, al aprobar)
-- Se puede correr más de una vez sin problema.
ALTER TABLE propuestas_agentes DROP CONSTRAINT IF EXISTS propuestas_agentes_tipo_check;
ALTER TABLE propuestas_agentes ADD CONSTRAINT propuestas_agentes_tipo_check
  CHECK (tipo IN ('crear_campana', 'lista_influencers', 'actualizar_influencer', 'agregar_links', 'cambiar_estado', 'quitar_influencers', 'editar_campana'));
