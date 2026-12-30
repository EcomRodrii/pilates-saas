// Datos inventados y ninguna llamada a un proveedor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONSULTAS_CERRADAS, leerPrivacidad, preguntaParaElModelo } from './privacidad.ts';
import { eventosSinIA, TEXTO_CON_OPOSICION } from './sin-ia.ts';
import { tablaReferencias, type PersonaDelEstudio } from './referencias.ts';
import { pagosPendientes } from './herramientas/dinero.ts';
import type { ContextoHerramienta } from './tipos.ts';
import { oficialesDeBusqueda } from '../festivos/modulo.ts';

const PERSONAS: PersonaDelEstudio[] = [
  { tipo: 'socia', id: 's-opuesta', nombre: 'Pilar', apellidos: 'Ferrándiz' },
  { tipo: 'socia', id: 's-otra', nombre: 'Begoña', apellidos: 'Arrieta' },
];
const leer = (r: string) => readFileSync(r, 'utf8');

/** Un cliente de base de datos de mentira: cualquier consulta devuelve las filas de su tabla. */
function baseFalsa(tablas: Record<string, unknown[]>) {
  return {
    from(tabla: string) {
      const filas = tablas[tabla] ?? [];
      const q: object = new Proxy({}, {
        get: (_t, p) => {
          if (p === 'then') return (ok: (r: unknown) => unknown) => ok({ data: filas, error: null });
          if (p === 'range') return (d: number, h: number) => Promise.resolve({ data: filas.slice(d, h + 1), error: null });
          return () => q;
        },
      });
      return q;
    },
  } as unknown as ContextoHerramienta['admin'];
}

test('IA apagada: respuesta local, sin proveedor, sin consulta gastada y sin conversación', () => {
  const ev = eventosSinIA([{ tipo: 'metricas', titulo: 'Tu estudio hoy', metricas: [] }], {}, 7);
  assert.deepEqual(ev.map(e => e.t), ['inicio', 'texto', 'bloque', 'fin']);
  assert.deepEqual(ev.at(-1), { t: 'fin', unidades: 0, disponibles: 7, motivo: 'OK' });
  assert.equal((ev[0] as { conversacionId: string }).conversacionId, '');
  // La ruta sale por ahí ANTES de reservar, guardar o llamar.
  const ruta = leer('app/api/asistente/route.ts');
  const salida = ruta.indexOf('eventosSinIA(local.bloques');
  assert.ok(salida > ruta.indexOf('if (!privacidad.conClientes)'));
  for (const despues of ['reservarConsulta(admin', 'crearConversacion(admin', 'clienteAnthropic()']) {
    assert.ok(salida < ruta.indexOf(despues), despues);
  }
  // Las otras puertas del mismo interruptor.
  for (const f of ['ai/recomendacion', 'ai/campana-asistente', 'ai/ficha-clinica-socio', 'ai/ficha-clinica-clase', 'ai/instructor-note', 'horario/leer']) {
    assert.match(leer(`app/api/${f}/route.ts`), /if \(iaApagada\) return iaApagada;/, f);
  }
  const festivos = leer('app/api/festivos/buscar/route.ts');
  assert.ok(festivos.indexOf("return sinIA('apagada')") > 0 && festivos.indexOf("return sinIA('apagada')") < festivos.indexOf('await buscarFestivosConIA('));
  // Sin IA, los festivos oficiales se siguen proponiendo.
  assert.match(festivos, /const sinIA = [^\n]*responder\(\[\]/);
  assert.match(festivos, /\[\.\.\.deOficiales, \.\.\.ia\]/);
  assert.ok(oficialesDeBusqueda(null, '2026-01-01', '2026-12-31').length > 0);
  assert.doesNotMatch(leer('app/api/migracion/analizar/route.ts'), /status: 403 \}\);\n\n  const admin/);
  assert.match(leer('lib/migracion/analizador.ts'), /ctx\.sinIA \? null : await clasificarConIA/);
});

test('oposición: quien se opuso no entra por su id en lo que lee el modelo; la tarjeta y los totales sí', async () => {
  const recibo = (id: string, socio: string, importe: number) => ({
    id, socio_id: socio, studio_id: 'est-1', importe, estado: 'PENDIENTE', fecha_vencimiento: '2026-10-01',
  });
  const ctx: ContextoHerramienta = {
    admin: baseFalsa({ recibos: [recibo('r1', 's-opuesta', 40), recibo('r2', 's-otra', 25)] }),
    studioId: 'est-1', userId: 'u', rol: 'PROPIETARIO', ahora: new Date('2026-10-06T10:00:00Z'), hoy: '2026-10-06',
    refs: tablaReferencias({}), personas: PERSONAS, plan: { decisiones: false },
    privacidad: { conClientes: true, opuestas: new Set(['s-opuesta']) },
  };
  const r = await pagosPendientes({ orden: 'mayor_importe' }, ctx);
  const modelo = r.paraModelo as { recibosSinCobrar: number; recibos: { alumna: string }[] };
  const refOpuesta = `[${ctx.refs.socia('s-opuesta')}]`;
  assert.equal(modelo.recibosSinCobrar, 2);
  assert.equal(modelo.recibos.length, 1);
  assert.ok(!JSON.stringify(modelo).includes(refOpuesta));
  assert.equal((r.bloques[0] as { recibos: unknown[] }).recibos.length, 2);

  assert.equal(await leerPrivacidad('est-1', { iaActiva: async () => true, opuestas: async () => { throw new Error('caída'); } }), null);
  for (const f of ['clientas', 'informes', 'dinero']) assert.match(leer(`lib/asistente/herramientas/${f}.ts`), /ctx\.privacidad\.opuestas\.has\(/, f);
  assert.match(leer('lib/asistente/acciones/servidor.ts'), /cierres\.map\(c => \(\{ \.\.\.c, motivo: null \}\)\)/);
  assert.match(leer('app/api/asistente/route.ts'), /historial && privacidad\.opuestas\.size === 0 \? historial\.historial : \[\]/);
});

test('con alguien opuesto, ni apodo, ni DNI, ni mención indirecta salen: solo consultas de catálogo', () => {
  const p = { conClientes: true, opuestas: new Set(['s-opuesta']) };
  for (const libre of [
    '¿Qué le pasa a Pili?',                                    // apodo
    '¿Cuánto debe el 00000000T?',                              // DNI
    'La señora de la rodilla de los martes, ¿sigue igual?',    // mención indirecta
    '¿Qué clases hay mañana? Es por la de la rodilla',         // catálogo con añadido
  ]) assert.equal(preguntaParaElModelo(libre, p), null, libre);
  // Sale el texto del catálogo, no lo tecleado.
  assert.equal(preguntaParaElModelo('  que clases hay MAÑANA ', p), '¿Qué clases hay mañana?');
  for (const c of CONSULTAS_CERRADAS) assert.ok(TEXTO_CON_OPOSICION.includes(c), c);
  // Sin oposición, como siempre; con la IA apagada, nada.
  assert.equal(preguntaParaElModelo('¿Qué le pasa a Pili?', { conClientes: true, opuestas: new Set() }), '¿Qué le pasa a Pili?');
  assert.equal(preguntaParaElModelo(CONSULTAS_CERRADAS[0], { conClientes: false, opuestas: new Set() }), null);
  const ruta = leer('app/api/asistente/route.ts');
  assert.match(ruta, /marcarPersonasEnPregunta\(pregunta, personas, refs\)/);
  assert.doesNotMatch(ruta.slice(ruta.indexOf('const marcada')), /cuerpo\.pregunta/);
});
