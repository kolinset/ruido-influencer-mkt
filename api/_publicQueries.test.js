import { describe, it, expect, beforeAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { PUBLIC_QUERIES as Q } from './_publicQueries.js'

// Las páginas públicas solo pueden leer datos trayendo el link secreto correcto.
const CAMP = '11111111-1111-1111-1111-111111111111'
const OTRA = '22222222-2222-2222-2222-222222222222'
let db
const q = async (name, ...params) => (await db.query(Q[name], params)).rows

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE clients (id int PRIMARY KEY, eliminado_at timestamptz, social_boost_activo boolean DEFAULT false);
    CREATE TABLE client_tokens (token text, client_id int, activo boolean);
    CREATE TABLE campaigns (id uuid PRIMARY KEY, client_id int, share_token text, share_active boolean);
    CREATE TABLE report_tokens (token text, campaign_id uuid, activo boolean);
    CREATE TABLE campaign_playlists (campaign_id uuid, nombre text, link text, created_at timestamptz DEFAULT now());
    CREATE TABLE campaign_links (campaign_id uuid, url text, link_original text, handle text, posicion int, created_at timestamptz DEFAULT now());
    CREATE TABLE sb_semanas (id int, inicio date, sin_prioridad boolean);
    INSERT INTO clients VALUES (1, NULL, true), (2, NULL, false);
    INSERT INTO client_tokens VALUES ('portal-1', 1, true), ('portal-2', 2, true), ('apagado', 1, false);
    INSERT INTO campaigns VALUES ('${CAMP}', 1, 'share-1', true), ('${OTRA}', 2, 'share-2', true);
    INSERT INTO report_tokens VALUES ('rep-1', '${CAMP}', true);
    INSERT INTO campaign_playlists (campaign_id, nombre, link) VALUES ('${CAMP}', 'P', 'https://x');
    INSERT INTO campaign_links (campaign_id, url, posicion) VALUES ('${CAMP}', 'https://tiktok.com/v', 1);
    INSERT INTO sb_semanas VALUES (7, '2026-11-30', false);
  `)
})

describe('consultas públicas con link secreto', () => {
  it('sin link o con un link ajeno no devuelve nada', async () => {
    expect(await q('playlistsDeCampana', CAMP, '')).toEqual([])
    expect(await q('playlistsDeCampana', CAMP, 'share-2')).toEqual([])
    expect(await q('playlistsDeCampana', CAMP, 'portal-2')).toEqual([])
    expect(await q('playlistsDeCampana', CAMP, 'apagado')).toEqual([])
    expect(await q('linksDeCampana', CAMP, 'cualquier-cosa')).toEqual([])
  })
  it('con el link de la propuesta, del portal o del reporte sí', async () => {
    for (const t of ['share-1', 'portal-1', 'rep-1']) expect(await q('playlistsDeCampana', CAMP, t)).toHaveLength(1)
    expect(await q('linksDeCampana', CAMP, 'portal-1')).toHaveLength(1)
  })
  it('Social Boost pide el link de un cliente con Social Boost activo', async () => {
    expect(await q('sbSemana', '2026-11-30', '')).toEqual([])
    expect(await q('sbSemana', '2026-11-30', 'portal-2')).toEqual([])
    expect(await q('sbSemana', '2026-11-30', 'portal-1')).toHaveLength(1)
  })
})
