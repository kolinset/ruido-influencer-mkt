-- Seguridad de la base (correr una vez en el SQL Editor de Supabase; se puede repetir sin problema).
--
-- 1) La clave pública de Supabase (VITE_SUPABASE_ANON_KEY) viaja en la página, así que cualquiera la puede ver.
--    Con ella, la "Data API" de Supabase (https://<proyecto>.supabase.co/rest/v1/<tabla>) permitiría leer y
--    escribir las tablas que no tengan RLS. Roster NO usa esa API: todo pasa por nuestro backend (/api/...),
--    que se conecta con SUPABASE_DB_URL como dueño de las tablas y no se ve afectado por esto.
--    Aquí se activa RLS (sin políticas = nadie entra por la Data API) y se le quitan los permisos a los roles
--    públicos (anon y authenticated) en todas las tablas, actuales y futuras.
-- 2) Tabla para limitar intentos de login y registro de cliperos.

CREATE TABLE IF NOT EXISTS clip_intentos (
  id bigserial PRIMARY KEY,
  clave text NOT NULL,            -- p. ej. "login:ip:1.2.3.4" o "login:email:x@y.com"
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clip_intentos_clave ON clip_intentos (clave, created_at);

DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
