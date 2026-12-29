// Publicar el banner de la app guarda de verdad y no se lleva por delante la marca: contra Postgres (job «calidad-rls»).
// Usa las funciones del servidor que llaman las rutas de «Guardar» y lee la fila y lo publicado, no la respuesta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const MARCA = {
  primary: '#8A3B5E', secondary: '#5A6142', appAlumnaServidor: 1,
  appAlumna: { estilo: 'rubor', tipografia: 'serena', marca: 'fiel', boton: 'marca', encuadre: 'arriba' },
};
const BANNER = {
  activo: true, antetitulo: '', titulo: 'Semana de puertas abiertas', tamano: 'normal' as const, texto: 'Ven a probar.',
  boton: 'Ver clases', destino: 'reservar' as const, boton2: '', destino2: 'reservar' as const, imagenUrl: null,
  alineacion: 'izquierda' as const, altura: 'media' as const, oscurecer: 40,
};

type Guardado = { primary?: string; secondary?: string; appAlumna?: unknown; appBanner?: { titulo?: string } };

test('el banner publicado queda guardado, con la marca intacta y sin tocar otro estudio', async () => {
  const { publicarCamposTheme, guardarBorradorTheme, getThemePublicado } = await import('../../lib/theme-data.ts');
  const admin = clienteAdminLocal();
  const fila = async (studioId: string) => {
    const { data, error } = await admin.from('studio_theme').select('config_published, config_draft').eq('studio_id', studioId).maybeSingle();
    assert.ok(!error, error?.message);
    return { publicado: data?.config_published as Guardado, borrador: data?.config_draft as Guardado | null };
  };
  const uno = await crearStudioConPropietaria(admin);
  const otro = await crearStudioConPropietaria(admin);
  try {
    for (const id of [uno.studioId, otro.studioId]) {
      const { error } = await admin.from('studio_theme').upsert({ studio_id: id, config_published: MARCA, config_draft: null });
      assert.ok(!error, error?.message);
    }

    const resultado = await publicarCamposTheme(uno.studioId, { appBanner: BANNER });
    assert.ok(resultado.ok, 'publicar el banner tiene que salir bien');

    const { publicado, borrador } = await fila(uno.studioId);
    assert.equal(publicado.appBanner?.titulo, BANNER.titulo);
    assert.equal(borrador?.appBanner?.titulo, BANNER.titulo);
    assert.equal(publicado.primary, MARCA.primary);
    assert.equal(publicado.secondary, MARCA.secondary);
    assert.deepEqual(publicado.appAlumna, MARCA.appAlumna);
    const leido = await getThemePublicado(uno.studioId);
    assert.equal(leido.appBanner?.titulo, BANNER.titulo, 'lo que lee la app del estudio');

    // Un borrador nuevo no cambia lo publicado.
    await guardarBorradorTheme(uno.studioId, { appBanner: { ...BANNER, titulo: 'Sin publicar' } });
    const despues = await fila(uno.studioId);
    assert.equal(despues.publicado.appBanner?.titulo, BANNER.titulo);
    assert.equal(despues.borrador?.appBanner?.titulo, 'Sin publicar');

    assert.equal((await fila(otro.studioId)).publicado.appBanner, undefined, 'el otro estudio no cambia');

    // El color de detalles elegido se guarda con su señal y solo en su estudio.
    const appAlumna = { ...MARCA.appAlumna, estilo: 'rubor' as const, tipografia: 'serena' as const, marca: 'fiel' as const, boton: 'marca' as const, encuadre: 'arriba' as const, acento: '#ffdbe5', acentoContraste: 'texto' as const };
    assert.ok((await publicarCamposTheme(uno.studioId, { appAlumna }, { conoceBotonContraste: true })).ok);
    assert.deepEqual((await getThemePublicado(uno.studioId)).appAlumna, appAlumna);
    assert.deepEqual((await fila(otro.studioId)).publicado.appAlumna, MARCA.appAlumna, 'el otro estudio conserva la suya');
  } finally {
    await admin.from('studio_theme').delete().in('studio_id', [uno.studioId, otro.studioId]);
    await limpiarFixtures(admin, [uno, otro]);
  }
});

test('ni campos sueltos ni el borrador entero publican una imagen que no sea del estudio; la propia sí', async () => {
  const { publicarCamposTheme, publicarTheme, guardarBorradorTheme, ImagenDeBannerAjena } = await import('../../lib/theme-data.ts');
  const admin = clienteAdminLocal();
  const studio = await crearStudioConPropietaria(admin);
  const publicado = async () => {
    const { data, error } = await admin.from('studio_theme').select('config_published').eq('studio_id', studio.studioId).single();
    assert.ok(!error, error?.message);
    return data.config_published as Guardado & { appBanner?: { imagenUrl?: string | null } };
  };
  const bucket = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars`;
  const propia = `${bucket}/portal-${studio.studioId}-banner-1700000000000`;
  try {
    const { error } = await admin.from('studio_theme').upsert({ studio_id: studio.studioId, config_published: MARCA, config_draft: null });
    assert.ok(!error, error?.message);
    for (const ajena of ['https://otra.example/foto.jpg', `${bucket}/portal-otro-banner-1`, `${propia}/../logo-otro`]) {
      await assert.rejects(publicarCamposTheme(studio.studioId, { appBanner: { ...BANNER, imagenUrl: ajena } }), ImagenDeBannerAjena);
      await guardarBorradorTheme(studio.studioId, { appBanner: { ...BANNER, imagenUrl: ajena } });
      await assert.rejects(publicarTheme(studio.studioId), ImagenDeBannerAjena);
      assert.equal((await publicado()).appBanner, undefined, ajena);
    }
    await guardarBorradorTheme(studio.studioId, { appBanner: { ...BANNER, imagenUrl: propia } });
    assert.ok((await publicarTheme(studio.studioId)).ok);
    assert.equal((await publicado()).appBanner?.imagenUrl, propia);
    assert.ok((await publicarCamposTheme(studio.studioId, { appBanner: { ...BANNER, imagenUrl: propia, titulo: 'Otro' } })).ok);
    const final = await publicado();
    assert.equal(final.appBanner?.titulo, 'Otro');
    assert.equal(final.primary, MARCA.primary);
    assert.deepEqual(final.appAlumna, MARCA.appAlumna);
  } finally {
    await admin.from('studio_theme').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
});
