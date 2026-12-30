// Datos inventados y ninguna llamada a un proveedor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consultaLocal, CONSULTAS_LOCALES, leerPrivacidad, puedeLlamarAlModelo, puedeSugerirse } from './privacidad.ts';
import { eventosSinIA, textoSinIA } from './sin-ia.ts';
import { tablaReferencias, type PersonaDelEstudio } from './referencias.ts';
import { ejecutarHerramienta } from './herramientas/index.ts';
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
  const ev = eventosSinIA([{ tipo: 'metricas', titulo: 'Tu estudio hoy', metricas: [] }], {}, 7, 'x');
  assert.deepEqual(ev.map(e => e.t), ['inicio', 'texto', 'bloque', 'fin']);
  assert.deepEqual(ev.at(-1), { t: 'fin', unidades: 0, disponibles: 7, motivo: 'OK' });
  assert.equal((ev[0] as { conversacionId: string }).conversacionId, '');
  // La ruta sale por ahí ANTES de reservar, guardar o llamar.
  const ruta = leer('app/api/asistente/route.ts');
  const salida = ruta.indexOf('eventosSinIA(local.bloques');
  assert.ok(salida > ruta.indexOf('if (!puedeLlamarAlModelo(privacidad))'));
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
  assert.match(leer('lib/migracion/analizador.ts'), /ctx\.sinIA \? null : await clasificarConIA/);
});

test('con alguien opuesto no se llama al modelo: ni apodo, ni DNI, ni indirecta, ni nombres configurados', () => {
  const p = { conClientes: true, opuestas: new Set(['s-opuesta']) };
  assert.equal(puedeLlamarAlModelo(p), false);
  assert.equal(puedeLlamarAlModelo({ conClientes: false, opuestas: new Set() }), false);
  assert.equal(puedeLlamarAlModelo({ conClientes: true, opuestas: new Set() }), true);
  // Ninguna frase libre se toma por una consulta conocida, y todas reciben la lista de las que valen.
  for (const libre of [
    '¿Qué le pasa a Pili?',                                    // apodo
    '¿Cuánto debe el 00000000T?',                              // DNI
    'La señora de la rodilla de los martes, ¿sigue igual?',    // mención indirecta
    '¿Qué clases hay mañana? Es por la de la rodilla',         // consulta conocida con añadido
  ]) assert.equal(consultaLocal(libre), null, libre);
  assert.equal(consultaLocal('  que clases hay MAÑANA ')?.herramienta, 'agenda_del_dia');
  for (const c of CONSULTAS_LOCALES) assert.ok(textoSinIA(p, false).includes(c.texto), c.texto);
});

test('las consultas locales funcionan: la tarjeta lleva a todos y los totales no cambian', async () => {
  const recibo = (id: string, socio: string) => ({
    id, socio_id: socio, studio_id: 'est-1', importe: 25, estado: 'PENDIENTE', fecha_vencimiento: '2026-10-01',
  });
  const ctx: ContextoHerramienta = {
    admin: baseFalsa({ recibos: [recibo('r1', 's-opuesta'), recibo('r2', 's-otra')] }),
    studioId: 'est-1', userId: 'u', rol: 'PROPIETARIO', ahora: new Date('2026-10-06T10:00:00Z'), hoy: '2026-10-06',
    refs: tablaReferencias({}), personas: PERSONAS, plan: { decisiones: false },
  };
  const consulta = consultaLocal('¿Qué pagos tengo pendientes?');
  assert.ok(consulta);
  const r = await ejecutarHerramienta(consulta.herramienta, consulta.entrada, ctx);
  assert.equal(r.codigo, 'OK');
  assert.equal((r.bloques[0] as { recibos: unknown[] }).recibos.length, 2);
  // Todas las entradas del catálogo las acepta su herramienta.
  for (const c of CONSULTAS_LOCALES) {
    const salida = await ejecutarHerramienta(c.herramienta, c.entrada, ctx);
    assert.ok(salida.codigo !== 'ENTRADA_INVALIDA' && salida.codigo !== 'DESCONOCIDA', c.texto);
  }
  assert.equal(await leerPrivacidad('est-1', { iaActiva: async () => true, opuestas: async () => { throw new Error('caída'); } }), null);
});

test('quien se opuso no sale en sugerencias de reactivación; saldos y pagos siguen completos', async () => {
  const socio = (id: string, nombre: string) => ({ id, studio_id: 'est-1', nombre, apellidos: '', fecha_alta: '2026-01-10' });
  const base = () => ({
    admin: baseFalsa({
      socios: [socio('s-opuesta', 'Pilar'), socio('s-otra', 'Begoña')],
      planes_tarifa: [{ id: 'p1', tipo: 'MENSUAL', es_prueba: false }],
      suscripciones: ['s-opuesta', 's-otra'].map(id => ({ id: `u-${id}`, socio_id: id, plan_id: 'p1', estado: 'ACTIVA', fecha_inicio: '2026-01-10', fecha_fin: null, sesiones_restantes: null, derechos_desde: null })),
      recibos: ['s-opuesta', 's-otra'].map(id => ({ id: `r-${id}`, socio_id: id, studio_id: 'est-1', importe: 25, estado: 'PENDIENTE', fecha_vencimiento: '2026-10-01' })),
    }),
    studioId: 'est-1', userId: 'u', rol: 'PROPIETARIO' as const, ahora: new Date('2026-10-06T10:00:00Z'), hoy: '2026-10-06',
    refs: tablaReferencias({}), personas: PERSONAS, plan: { decisiones: false }, opuestas: new Set(['s-opuesta']),
  });
  const lista = async (pregunta: string) => {
    const c = consultaLocal(pregunta)!;
    const r = await ejecutarHerramienta(c.herramienta, c.entrada, base());
    assert.equal(r.codigo, 'OK', pregunta);
    return r.bloques[0] as { total: number; alumnas?: { socioId: string }[]; recibos?: unknown[] };
  };
  const sinVenir = await lista('¿Quién lleva más de un mes sin venir?');
  assert.deepEqual(sinVenir.alumnas?.map(a => a.socioId), ['s-otra']);
  assert.equal(sinVenir.total, 2);
  assert.equal((await lista('¿Qué pagos tengo pendientes?')).recibos?.length, 2);
  const opuestas = new Set(['s-opuesta']);
  assert.equal(puedeSugerirse('s-opuesta', opuestas), false);
  assert.equal(puedeSugerirse(null, opuestas), false);
  assert.equal(puedeSugerirse('s-otra', opuestas), true);
  assert.equal(puedeSugerirse(null, new Set()), true);
  assert.match(leer('lib/asistente/herramientas/estudio.ts'), /reco && puedeSugerirse\(reco\.socioId, ctx\.opuestas\)/);
  assert.match(leer('app/api/asistente/route.ts'), /opuestas: privacidad\.opuestas \}/);
});

test('el asistente lee oposición y limitación con el mismo filtro que los envíos', () => {
  assert.match(leer('app/api/asistente/route.ts'), /opuestas: async id => \[\.\.\.await leerSinMarketing\(admin, id\)\]/);
});
