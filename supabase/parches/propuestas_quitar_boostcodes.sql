-- Ejecutar en Supabase (proyecto de ROSTER) → SQL Editor, una vez, ANTES de publicar este cambio.
-- Permite el tipo de propuesta "quitar_boostcodes" (borrar boostcodes/spark codes en lote, al aprobar).
-- Se puede correr más de una vez sin problema.
ALTER TABLE propuestas_agentes DROP CONSTRAINT IF EXISTS propuestas_agentes_tipo_check;
ALTER TABLE propuestas_agentes ADD CONSTRAINT propuestas_agentes_tipo_check
  CHECK (tipo IN ('crear_campana', 'lista_influencers', 'actualizar_influencer', 'agregar_links', 'cambiar_estado', 'quitar_influencers', 'editar_campana', 'quitar_boostcodes'));
