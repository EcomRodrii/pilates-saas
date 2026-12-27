// Lo que se ve en la vista previa de «Tu app» tiene que ser lo que pinta la app al publicar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activacionPendiente, aparienciaAplicada, conSenalDeApariencia, fusionarCampos } from './theme-publicar-campos.ts';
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
