import { test } from 'node:test';
import assert from 'node:assert/strict';
import { borradorDe, camposApp, mismaApp, type Borrador } from './apariencia.ts';
import { ESTILOS, resolverApariencia, temaAppCssText, type AparienciaApp } from '../student/apariencia.ts';
import { DEFAULT_THEME, resolveTheme } from '../theme-schema.ts';
import { mensajeSeguro } from '../errores.ts';
import { MENSAJE_PESTANA_ANTIGUA, aparienciaAplicada, conSenalDeApariencia, conservarBotonElegido, fusionarCampos } from '../theme-publicar-campos.ts';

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
    // El tono de los botones suaves solo existe con un botón claro «tal cual»; la vista previa lo anula con `initial`.
    const tono = (css: string) => { const v = ultima(css, '--studio-cta-tono'); return v === 'initial' ? undefined : v; };
    assert.equal(tono(publicada), tono(vistaPrevia), `${estilo}/${boton}: tono`);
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

test('una pestaña anterior no pierde sin avisar el botón elegido', () => {
  const guardada = resolverApariencia({ estilo: 'rubor', boton: 'propio', botonColor: '#FFD1DE', botonContraste: 'texto' });
  const { botonContraste: _, ...sinSenal } = guardada;
  // Cambia otra cosa (la letra) sin conocer el campo: se publica y la elección sigue.
  assert.deepEqual(conservarBotonElegido(guardada, { ...sinSenal, tipografia: 'editorial' }), { ...guardada, tipografia: 'editorial' });
  assert.deepEqual(conservarBotonElegido(guardada, { ...sinSenal, botonColor: '#ffd1de' }), { ...guardada, botonColor: '#ffd1de' });
  // Cambiaría el botón (se abrió antes de elegirlo): no se publica.
  for (const vieja of [{ boton: 'tinta' as const, botonColor: undefined }, { boton: 'marca' as const, botonColor: undefined }, { botonColor: '#245C42' }]) {
    assert.equal(conservarBotonElegido(guardada, { ...sinSenal, ...vieja }), null);
  }
});

test('el aviso de pestaña antigua llega a la pantalla tal cual', () => {
  assert.equal(mensajeSeguro(MENSAJE_PESTANA_ANTIGUA, 'respaldo'), MENSAJE_PESTANA_ANTIGUA);
});

test('sin elección «tal cual» guardada, la pestaña anterior publica como siempre', () => {
  const enviada = resolverApariencia({ boton: 'tinta' });
  for (const publicada of [undefined, resolverApariencia({ boton: 'propio', botonColor: '#FFD1DE' }), resolverApariencia({ boton: 'marca' })]) {
    assert.equal(conservarBotonElegido(publicada, enviada), enviada);
  }
});
