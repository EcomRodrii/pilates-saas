// `appAlumna.botonContraste` (lo escribe el editor nuevo): tras una vuelta atrás, el código de main tiene que leerlo y
// conservarlo al guardar y publicar. El objeto es `.strict()`, así que sin admitirlo se perdería o se rechazaría.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarArnes, baseEnMemoria, reiniciar, usarBase } from './billing/stripe-mock-arnes.ts';

const E = 'st-1';
const APP = { estilo: 'arena', tipografia: 'moderna', marca: 'suave', boton: 'propio', botonColor: '#8FA876', botonContraste: 'texto', encuadre: null } as const;

before(async () => { await arrancarArnes(); });

async function preparar() {
  reiniciar();
  const { DEFAULT_THEME, resolveTheme } = await import('./theme-schema.ts');
  const tema = resolveTheme({ ...DEFAULT_THEME, primary: '#343825', appAlumna: APP });
  const db = baseEnMemoria({
    studios: [{ id: E }],
    studio_theme: [{ studio_id: E, config_draft: tema, config_published: tema, actualizado_en: '2026-12-28T10:00:00.000Z' }],
  });
  usarBase(db);
  const datos = await import('./theme-data.ts');
  const fila = () => db.tablas.studio_theme[0] as unknown as Record<'config_draft' | 'config_published', { primary: string; secondary: string; appAlumna: unknown }>;
  return { datos, fila, tema };
}

test('lo ya publicado con la señal se lee sin perderla', async () => {
  const { tema } = await preparar();
  assert.deepEqual(tema.appAlumna, APP);
});

test('publicar solo la marca conserva la señal, el fondo y la tipografía', async () => {
  const { datos, fila } = await preparar();
  assert.ok((await datos.publicarCamposTheme(E, { primary: '#5a5a3c' })).ok);
  for (const c of ['config_draft', 'config_published'] as const) {
    assert.equal(fila()[c].primary, '#5a5a3c', c);
    assert.deepEqual(fila()[c].appAlumna, APP, c);
  }
});

test('publicar la apariencia de la app (otra tipografía) conserva la señal y el color del estudio', async () => {
  const { datos, fila } = await preparar();
  assert.ok((await datos.publicarCamposTheme(E, { appAlumna: { ...APP, tipografia: 'elegante' } })).ok);
  assert.deepEqual(fila().config_published.appAlumna, { ...APP, tipografia: 'elegante' });
  assert.equal(fila().config_published.primary, '#343825');
});

test('guardar un borrador ajeno y publicarlo entero no quita la señal', async () => {
  const { datos, fila } = await preparar();
  await datos.guardarBorradorTheme(E, { secondary: '#112233' });
  assert.ok((await datos.publicarTheme(E)).ok);
  assert.equal(fila().config_published.secondary, '#112233');
  assert.deepEqual(fila().config_published.appAlumna, APP);
});

test('un valor desconocido de la señal se rechaza al escribir', async () => {
  const { datos, fila } = await preparar();
  await assert.rejects(datos.guardarBorradorTheme(E, { appAlumna: { ...APP, botonContraste: 'otro' as never } }));
  assert.deepEqual(fila().config_draft.appAlumna, APP);
});

const PESTANA_ANTIGUA = { name: 'PestanaAntigua' };
const { botonContraste: _, ...SIN_SENAL } = APP;

test('una pestaña anterior que cambia otra cosa publica y la elección de botón sigue', async () => {
  const { datos, fila } = await preparar();
  assert.ok((await datos.publicarCamposTheme(E, { appAlumna: { ...SIN_SENAL, tipografia: 'elegante' } })).ok);
  for (const c of ['config_draft', 'config_published'] as const) assert.deepEqual(fila()[c].appAlumna, { ...APP, tipografia: 'elegante' }, c);
});

test('una pestaña anterior que cambiaría el botón elegido se rechaza sin escribir nada', async () => {
  const { datos, fila } = await preparar();
  await assert.rejects(datos.publicarCamposTheme(E, { primary: '#5a5a3c', appAlumna: { ...SIN_SENAL, boton: 'tinta', botonColor: undefined } }), PESTANA_ANTIGUA);
  assert.deepEqual(fila().config_published.appAlumna, APP);
  assert.equal(fila().config_published.primary, '#343825');
});

test('el editor actual sí puede cambiar el botón elegido', async () => {
  const { datos, fila } = await preparar();
  const tinta = { ...SIN_SENAL, boton: 'tinta' as const, botonColor: undefined };
  assert.ok((await datos.publicarCamposTheme(E, { appAlumna: tinta }, { conoceBotonContraste: true })).ok);
  assert.equal((fila().config_published.appAlumna as { boton: string }).boton, 'tinta');
});

test('publicar entero un borrador viejo tampoco pisa el botón elegido', async () => {
  const { datos, fila, tema } = await preparar();
  (fila() as unknown as { config_draft: unknown }).config_draft = { ...tema, appAlumna: { ...SIN_SENAL, botonColor: '#245C42' } };
  await assert.rejects(datos.publicarTheme(E), PESTANA_ANTIGUA);
  assert.deepEqual(fila().config_published.appAlumna, APP);
});
