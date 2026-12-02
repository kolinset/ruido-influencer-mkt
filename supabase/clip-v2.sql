-- Clipping v2: rechazo de videos con motivo, WhatsApp para recibir boletas. Correr una vez en Supabase (se puede repetir sin problema).
ALTER TABLE clip_videos ADD COLUMN IF NOT EXISTS motivo_rechazo text NOT NULL DEFAULT '';
ALTER TABLE clip_videos ADD COLUMN IF NOT EXISTS rechazado_at timestamptz;
ALTER TABLE clip_ajustes ADD COLUMN IF NOT EXISTS whatsapp_boletas text NOT NULL DEFAULT '';
UPDATE clip_ajustes SET email_boletas = 'contacto@kolinset.com' WHERE id = 1 AND email_boletas = '';
UPDATE clip_ajustes SET whatsapp_boletas = '+56 9 5702 4328' WHERE id = 1 AND whatsapp_boletas = '';
