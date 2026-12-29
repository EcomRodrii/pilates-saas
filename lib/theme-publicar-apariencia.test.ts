// Lo que se ve en la vista previa de «Tu app» tiene que ser lo que pinta la app al publicar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activacionPendiente, aparienciaAplicada, conAparienciaRecuperada, conSenalDeApariencia, fusionarCampos } from './theme-publicar-campos.ts';
import { temaAppCssText } from './student/apariencia.ts';

const app = { estilo: 'arena', tipografia: 'moderna', marca: 'suave', boton: 'marca', encuadre: null } as const;
const cssDeLaApp = (t: { primary: string; appAlumna?: unknown; appAlumnaServidor?: unknown }) =>
  temaAppCssText(t.primary, t.appAlumna, '.student-app', { aplicarEleccion: aparienciaAplicada(t) });

test('color publicado sin activar: la app no lo pinta, «Tu app» lo ofrece publicar y al publicarlo se ve', () => {
  const publicado: { primary: string; appAlumna?: unknown; appAlumnaServidor?: 1 } = { primary: '#5a5a3c', appAlumna: app };
  assert.ok(activacionPendiente(publicado));
  assert.ok(!cssDeLaApp(publicado).includes('--studio-primary:'));

  const despues = fusionarCampos(publicado, publicado, conSenalDeApariencia({ appAlumna: app }, true)).publicado;
  assert.ok(!activacionPendiente(despues));
  const color = /--studio-primary:(#[0-9A-Fa-f]{6})/.exec(cssDeLaApp(despues))?.[1];
  const previa = temaAppCssText(despues.primary, app, '.student-app', { completo: true });
  assert.ok(color && previa.includes(`--studio-primary:${color}`), 'la app y la vista previa usan el mismo color');
});

test('quien no ha elegido nada, o ya está activado, no ve cambios pendientes', () => {
  assert.ok(!activacionPendiente({ primary: '' }));
  assert.ok(!activacionPendiente({ primary: '#5a5a3c', appAlumnaServidor: 1 }));
});

test('color ya publicado de un estudio creado desde el corte: la app lo pinta sin que nadie haga nada', () => {
  const publicado: { primary: string; appAlumna: typeof app; appAlumnaServidor?: 1 } = { primary: '#5a5a3c', appAlumna: app };
  const leido = conAparienciaRecuperada(publicado, '2026-12-23T10:00:00Z');
  assert.match(cssDeLaApp(leido), /--studio-primary:#[0-9A-Fa-f]{6}/);
  assert.equal(publicado.appAlumnaServidor, undefined, 'no escribe sobre lo leído');
  assert.equal(conAparienciaRecuperada(leido, '2026-12-23T10:00:00Z'), leido);
});

test('un estudio anterior al corte, o sin fecha, se queda byte a byte como estaba', () => {
  const publicado = { primary: '#5a5a3c', appAlumna: app };
  for (const creado of ['2026-12-20T12:00:00Z', null, undefined, 'no-es-fecha']) {
    assert.equal(cssDeLaApp(conAparienciaRecuperada(publicado, creado)), cssDeLaApp(publicado), String(creado));
  }
});

test('la recuperación solo toca la lectura de lo publicado: ni el borrador ni ninguna escritura', () => {
  const datos = readFileSync(new URL('./theme-data.ts', import.meta.url), 'utf8');
  assert.equal(datos.match(/conAparienciaRecuperada\(/g)?.length, 1);
  const publicado = datos.slice(datos.indexOf('export const getThemePublicado ='), datos.indexOf('export async function getThemePublicadoEstricto'));
  assert.ok(publicado.includes('conAparienciaRecuperada(') && !/config_draft|upsert|update\(|insert\(/.test(publicado));
});

test('el botón principal del Inicio va macizo en el color elegido para los botones; «Reservar ahora» en una lista, siempre suave', () => {
  const css = (boton: 'marca' | 'tinta') => temaAppCssText('#5a5a3c', { ...app, boton }, '.student-app');
  assert.match(css('marca'), /--studio-cta:#[0-9A-Fa-f]{6};--studio-cta-foreground:#[0-9A-Fa-f]{6}/);
  assert.ok(!css('tinta').includes('--studio-cta'));
  const hoja = readFileSync(new URL('../app/portal/[slug]/student-tokens.css', import.meta.url), 'utf8');
  assert.match(hoja, /\.boton-suave--fuerte \{ background: var\(--studio-cta, var\(--suave\)\)/);
  assert.match(hoja, /\.boton-suave--lista \{ background: var\(--suave\)/);
  // Suave, pero del color de botón que eligió el estudio.
  assert.match(hoja, /--suave-tono: var\(--studio-cta-tono, var\(--studio-cta, var\(--accent\)\)\);/);
  const inicio = readFileSync(new URL('../components/student/domain/InicioNuevo.tsx', import.meta.url), 'utf8');
  assert.equal(inicio.match(/principal texto="Ver reserva"/g)?.length, 1);
});
