-- Clipping con cliperos: pestaña "Clipping" en Roster (agencia) y páginas públicas /clip (cliperos).
-- La agencia publica campañas en un feed, los cliperos postulan a un cupo (slot), suben sus videos
-- y se mide cuántas views lleva cada uno hasta su meta (meta total de la campaña ÷ cupos).
-- La agencia entra con su sesión de Roster. Los cliperos tienen su propia cuenta (clip_cuentas) y NO son
-- usuarios de Supabase: solo pueden usar las acciones fijas de /api/clip, nunca las consultas libres de Roster.
-- Las views se miden con Tokchart. Se puede correr más de una vez sin problema.

CREATE TABLE IF NOT EXISTS clip_ajustes (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  razon_social text NOT NULL DEFAULT '',
  rut text NOT NULL DEFAULT '',
  giro text NOT NULL DEFAULT '',
  direccion text NOT NULL DEFAULT '',
  email_boletas text NOT NULL DEFAULT '',
  retencion_pct numeric NOT NULL DEFAULT 15.25,   -- retención de boletas de honorarios (2026)
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO clip_ajustes (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS clip_campanas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL,
  artista text NOT NULL DEFAULT '',
  cancion text NOT NULL DEFAULT '',
  descripcion text NOT NULL DEFAULT '',
  requisitos text NOT NULL DEFAULT '',
  audio_url text NOT NULL DEFAULT '',
  plataforma text NOT NULL DEFAULT 'TikTok',
  meta_views bigint NOT NULL CHECK (meta_views > 0),
  slots integer NOT NULL CHECK (slots > 0),
  pago_clipero integer NOT NULL CHECK (pago_clipero >= 0),   -- CLP líquido que recibe cada clipero al cumplir
  duracion_dias integer NOT NULL DEFAULT 30,                 -- plazo desde que la agencia lo acepta
  inactividad_dias integer NOT NULL DEFAULT 3,               -- días sin publicar para avisar inactividad
  estado text NOT NULL DEFAULT 'borrador',                   -- borrador | publicada | cerrada | finalizada
  invite_token text UNIQUE NOT NULL,
  tokchart_uuid text,
  reporte_url text,
  views_sync_at timestamptz,
  sync_error text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clip_cuentas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL,
  email text UNIQUE NOT NULL,          -- siempre en minúsculas
  pass_hash text NOT NULL,             -- scrypt
  tiktok_usuario text NOT NULL DEFAULT '',
  telefono text NOT NULL DEFAULT '',
  -- Datos para pagar y para la boleta de honorarios
  rut text NOT NULL DEFAULT '',
  banco text NOT NULL DEFAULT '',
  tipo_cuenta text NOT NULL DEFAULT '',
  numero_cuenta text NOT NULL DEFAULT '',
  titular text NOT NULL DEFAULT '',
  bloqueada boolean NOT NULL DEFAULT false,
  sesion_version integer NOT NULL DEFAULT 1,   -- subirlo cierra todas sus sesiones
  invitado_por uuid REFERENCES clip_campanas(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clip_participaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campana_id uuid NOT NULL REFERENCES clip_campanas(id) ON DELETE CASCADE,
  cuenta_id uuid NOT NULL REFERENCES clip_cuentas(id) ON DELETE CASCADE,
  -- solicitada | rechazada | activa | meta_lograda | pagada | incumplida
  estado text NOT NULL DEFAULT 'solicitada',
  mensaje text NOT NULL DEFAULT '',
  meta_views bigint,                    -- su parte de la meta, fijada al aceptarlo
  pago integer,                         -- lo que se le paga, fijado al aceptarlo
  solicitada_at timestamptz NOT NULL DEFAULT now(),
  aceptada_at timestamptz,
  vence_at timestamptz,
  meta_lograda_at timestamptz,
  pago_programado date,                 -- viernes de la semana en que logró la meta
  boleta_numero text NOT NULL DEFAULT '',
  boleta_url text NOT NULL DEFAULT '',
  boleta_at timestamptz,
  pagado_at timestamptz,
  incumplida_at timestamptz,
  motivo_incumplimiento text NOT NULL DEFAULT '',
  aviso_inactividad_at timestamptz,
  UNIQUE (campana_id, cuenta_id)
);
CREATE INDEX IF NOT EXISTS clip_participaciones_cuenta ON clip_participaciones (cuenta_id);

CREATE TABLE IF NOT EXISTS clip_videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participacion_id uuid NOT NULL REFERENCES clip_participaciones(id) ON DELETE CASCADE,
  url text NOT NULL,
  video_id text UNIQUE NOT NULL,        -- un mismo video no se puede subir dos veces
  handle text NOT NULL DEFAULT '',
  views bigint NOT NULL DEFAULT 0,
  likes bigint NOT NULL DEFAULT 0,
  comments bigint NOT NULL DEFAULT 0,
  shares bigint NOT NULL DEFAULT 0,
  saves bigint NOT NULL DEFAULT 0,
  thumb text NOT NULL DEFAULT '',
  publicado text NOT NULL DEFAULT '',  -- fecha de publicación según Tokchart
  visto_en_reporte boolean NOT NULL DEFAULT false,
  estado text NOT NULL DEFAULT 'ok',    -- ok | eliminado | rechazado
  eliminado_at timestamptz,
  views_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clip_videos_participacion ON clip_videos (participacion_id);

-- Avisos: con cuenta_id para un clipero, sin cuenta_id para la agencia
CREATE TABLE IF NOT EXISTS clip_notificaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cuenta_id uuid REFERENCES clip_cuentas(id) ON DELETE CASCADE,
  participacion_id uuid REFERENCES clip_participaciones(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  texto text NOT NULL,
  leida boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clip_notificaciones_cuenta ON clip_notificaciones (cuenta_id, leida);

-- Views acumuladas de cada clipero por día (para ver la evolución de la campaña)
CREATE TABLE IF NOT EXISTS clip_views_diarias (
  participacion_id uuid NOT NULL REFERENCES clip_participaciones(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  views bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (participacion_id, fecha)
);

-- Intentos de login y registro (para frenar a quien prueba contraseñas). También está en seguridad.sql.
CREATE TABLE IF NOT EXISTS clip_intentos (
  id bigserial PRIMARY KEY,
  clave text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clip_intentos_clave ON clip_intentos (clave, created_at);

-- v2 (también en clip-v2.sql): videos rechazados con motivo y WhatsApp para boletas
ALTER TABLE clip_videos ADD COLUMN IF NOT EXISTS motivo_rechazo text NOT NULL DEFAULT '';
ALTER TABLE clip_videos ADD COLUMN IF NOT EXISTS rechazado_at timestamptz;
ALTER TABLE clip_ajustes ADD COLUMN IF NOT EXISTS whatsapp_boletas text NOT NULL DEFAULT '';
UPDATE clip_ajustes SET email_boletas = 'contacto@kolinset.com' WHERE id = 1 AND email_boletas = '';
UPDATE clip_ajustes SET whatsapp_boletas = '+56 9 5702 4328' WHERE id = 1 AND whatsapp_boletas = '';
