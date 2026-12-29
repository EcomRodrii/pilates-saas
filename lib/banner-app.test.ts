import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANNER_NUEVO, bannerVisible, esImagenDeBanner, type BannerApp } from './banner-app.ts';
import { DEFAULT_THEME, bannerAppSchema, resolveTheme, themeDraftSchema } from './theme-schema.ts';
import { borradorDe, camposApp } from './editor-web/apariencia.ts';

const banner: BannerApp = { ...BANNER_NUEVO, titulo: 'Semana de puertas abiertas', boton: 'Ver clases' };

test('sin título ni imagen, o apagado, no se pinta', () => {
  assert.equal(bannerVisible(null), false);
  assert.equal(bannerVisible(BANNER_NUEVO), false);
  assert.equal(bannerVisible({ ...banner, activo: false }), false);
  assert.equal(bannerVisible(banner), true);
});

test('el banner guardado sobrevive a la lectura del tema, y uno mal formado no se cuela ni arrastra lo demás', () => {
  assert.deepEqual(resolveTheme({ ...DEFAULT_THEME, appBanner: banner }).appBanner, banner);
  const roto = resolveTheme({ ...DEFAULT_THEME, primary: '#245C42', appBanner: { ...banner, destino: 'https://otra.example' } });
  assert.equal(roto.appBanner, undefined);
  assert.equal(roto.primary, '#245C42');
  assert.equal(bannerAppSchema.safeParse({ ...banner, extra: 1 }).success, false);
  assert.equal(themeDraftSchema.safeParse({ appBanner: banner }).success, true);
});

test('la imagen solo puede ser una subida de este estudio', () => {
  const base = 'https://x.supabase.co';
  const ok = `${base}/storage/v1/object/public/avatars/portal-estudio-1-banner-1700000000000`;
  assert.equal(esImagenDeBanner(ok, 'estudio-1', base), true);
  assert.equal(esImagenDeBanner(ok, 'estudio-2', base), false);
  assert.equal(esImagenDeBanner('https://otra.example/foto.jpg', 'estudio-1', base), false);
  const publico = `${base}/storage/v1/object/public`;
  for (const mala of [
    `${publico}/avatars/portal-estudio-1-banner-1/../logo-estudio-2`,
    `${publico}/avatars/portal-estudio-1-banner-1/%2e%2e/portal-estudio-2-banner-1`,
    `${publico}/avatars/portal-estudio-1-banner-1%2F..%2Flogo-estudio-2`,
    `${publico}/comunidad-media/portal-estudio-1-banner-1`,
    `${publico}/avatars/portal-estudio-1-banner-otra`,
    `https://x.supabase.co.otra.example/storage/v1/object/public/avatars/portal-estudio-1-banner-1`,
    'javascript:alert(1)',
  ]) assert.equal(esImagenDeBanner(mala, 'estudio-1', base), false, mala);
});

test('«Guardar» manda el banner solo si cambió', () => {
  const publicado = { ...DEFAULT_THEME, appAlumnaServidor: 1 as const, appBanner: banner };
  const inicial = borradorDe(publicado);
  assert.deepEqual(camposApp(publicado, inicial), {});
  assert.deepEqual(camposApp(publicado, { ...inicial, banner: { ...banner, titulo: 'Otro' } }), { appBanner: { ...banner, titulo: 'Otro' } });
});
