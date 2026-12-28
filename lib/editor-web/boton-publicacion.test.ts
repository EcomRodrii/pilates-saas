import { test } from 'node:test';
import assert from 'node:assert/strict';
import { borradorDe, camposApp, mismaApp, type Borrador } from './apariencia.ts';
import { ESTILOS, temaAppCssText, type AparienciaApp } from '../student/apariencia.ts';
import { DEFAULT_THEME, resolveTheme } from '../theme-schema.ts';
import { aparienciaAplicada, conSenalDeApariencia, fusionarCampos } from '../theme-publicar-campos.ts';

const publicadoCon = (app: Partial<AparienciaApp>) => resolveTheme({
  ...DEFAULT_THEME, primary: '#A85A3E', secondary: '#000000', appAlumna: app, appAlumnaServidor: 1,
});

/** El valor que gana en el CSS para una variable (la última declaración). */
const ultima = (css: string, nombre: string) => [...css.matchAll(new RegExp(`[{;]${nombre}:([^;}!]+)`, 'g'))].at(-1)?.[1];

test('la vista previa y la app publicada pintan el mismo botón y el mismo detalle', () => {
  for (const { id: estilo } of ESTILOS) for (const boton of ['marca', 'propio'] as const) for (const acento of [undefined, '#FFDBE5']) {
    const t = publicadoCon({ estilo });
    const b: Borrador = { ...borradorDe(t), app: { ...borradorDe(t).app, boton, acento, ...(boton === 'propio' ? { botonColor: '#FFD1DE', botonContraste: 'texto' as const } : {}) } };
    const vistaPrevia = temaAppCssText(b.primary, b.app, '.student-app.student-app', { completo: true });
    const nuevo = resolveTheme(fusionarCampos(t, t, conSenalDeApariencia(camposApp(t, b), true)).publicado);
    const publicada = temaAppCssText(nuevo.primary, nuevo.appAlumna, '.student-app', { aplicarEleccion: aparienciaAplicada(nuevo) });
    for (const v of ['--primary', '--primary-foreground', '--accent', '--studio-cta', '--studio-cta-foreground']) {
      assert.equal(ultima(publicada, v), ultima(vistaPrevia, v), `${estilo}/${boton}/${acento}: ${v}`);
    }
    if (boton === 'propio') assert.equal(ultima(publicada, '--studio-cta'), '#FFD1DE', estilo);
  }
});

test('cambiar el primario o el secundario no envía ni pisa lo elegido para botón y detalles', () => {
  const t = publicadoCon({ boton: 'propio', botonColor: '#FFD1DE', botonContraste: 'texto', acento: '#245C42', tipografia: 'editorial' });
  for (const cambio of [{ primary: '#FF0048' }, { secondary: '#FFC2C2' }]) {
    const enviados = camposApp(t, { ...borradorDe(t), ...cambio });
    assert.deepEqual(enviados, cambio);
    const despues = resolveTheme(fusionarCampos(t, t, enviados).publicado);
    assert.deepEqual(despues.appAlumna, t.appAlumna);
  }
});

test('pasar un botón ya guardado a «tal cual» es un cambio que se puede guardar', () => {
  const t = publicadoCon({ estilo: 'rubor', boton: 'propio', botonColor: '#FFD1DE' });
  const inicial = borradorDe(t);
  const elegido: Borrador = { ...inicial, app: { ...inicial.app, botonContraste: 'texto' } };
  assert.equal(mismaApp(elegido.app, inicial.app), false);
  assert.equal(camposApp(t, elegido).appAlumna?.botonContraste, 'texto');
});
