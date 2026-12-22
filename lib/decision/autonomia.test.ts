import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizarConfig, elegibleParaAutonomia, enviaAlgoSolo, seleccionarAutonomas, llevaDescuento, modoDe, categoriaDe, fusionarConfig, accesoAutopilot, cambiosDeConfig, filaAConfig, guardarConfigTolerante, esFaltaColumnaModo,
  type FilaAutonomia,
  AUTONOMIA_CONFIG_DEFAULT, MODOS_DEFAULT, CATEGORIA_DE_TIPO, DIAS_ENTRE_MENSAJES_MAX, TIPOS_AUTONOMIA_PERMITIDOS, MAX_DIARIO_TOPE,
  type AutonomiaConfig,
} from './autonomia.ts';
import { resolverNivelAutonomiaPorTipo } from './confianza.ts';
import type { Recomendacion, AccionDecision, TipoRecomendacion } from './tipos.ts';

// Factory mínima de Recomendacion para los tests (solo importan estado,
// confianza.nivel, nivelAutonomia, accion.tipo y score).
function rec(over: {
  id?: string; estado?: Recomendacion['estado']; nivel?: 'ALTA' | 'MEDIA' | 'BAJA';
  nivelAutonomia?: 0 | 1 | 2 | 3; accion?: AccionDecision; score?: number;
  socioId?: string | null; datosUsados?: Recomendacion['datosUsados']; tipo?: TipoRecomendacion;
} = {}): Recomendacion {
  return {
    id: over.id ?? 'r1', studioId: 's1', decisionSessionId: 'ds1', algorithmVersion: '1.1.0',
    especialista: 'RETENCION', tipo: over.tipo ?? 'ENVIAR_REACTIVACION', dedupeKey: 'k1', titulo: 't', motivo: 'm',
    datosUsados: over.datosUsados ?? {}, riesgo: 'PERDIDA', impacto: null,
    confianza: { nivel: over.nivel ?? 'ALTA', evidencia: [], autonomiaMaxima: 2 },
    score: over.score ?? 100, prioridad: 'ALTA', nivelAutonomia: over.nivelAutonomia ?? 2,
    accion: over.accion ?? { tipo: 'ENVIAR_EMAIL', plantilla: 'REACTIVACION' },
    socioId: over.socioId === undefined ? 'soc1' : over.socioId, sesionId: null, reciboId: null, tiempoEstimadoMin: 5,
    estado: over.estado ?? 'PENDIENTE', vistaEn: null, expiraEn: '2026-12-31T00:00:00Z',
    creadoEn: '2026-07-19T00:00:00Z', resueltoEn: null, resueltoPor: null,
  };
}

// Encendido, con email y «clientas en riesgo» en automático (la reactivación de los tests es de esa categoría).
const ON: AutonomiaConfig = {
  activa: true, tiposPermitidos: ['ENVIAR_EMAIL'], maxDiario: 5, diasEntreMensajes: 7, descuentosAutomaticos: false,
  modos: { ...MODOS_DEFAULT, RIESGO: 'AUTO' },
};

test('sanitizarConfig: off por defecto ante input vacío', () => {
  const c = sanitizarConfig(null);
  assert.equal(c.activa, false);
  assert.deepEqual(c.tiposPermitidos, AUTONOMIA_CONFIG_DEFAULT.tiposPermitidos);
});

test('sanitizarConfig: NUNCA deja pasar COBRAR_RECIBOS ni tipos inválidos', () => {
  const c = sanitizarConfig({ activa: true, tiposPermitidos: ['ENVIAR_EMAIL', 'COBRAR_RECIBOS', 'MARCAR_GESTIONADO'] as AccionDecision['tipo'][], maxDiario: 3 });
  assert.deepEqual(c.tiposPermitidos, ['ENVIAR_EMAIL']);
  assert.ok(!c.tiposPermitidos.includes('COBRAR_RECIBOS' as AccionDecision['tipo']));
});

test('sanitizarConfig: acota maxDiario a [0, tope] y dedup de tipos', () => {
  assert.equal(sanitizarConfig({ maxDiario: 999 }).maxDiario, MAX_DIARIO_TOPE);
  assert.equal(sanitizarConfig({ maxDiario: -4 }).maxDiario, 0);
  const c = sanitizarConfig({ tiposPermitidos: ['ENVIAR_EMAIL', 'ENVIAR_EMAIL', 'CONTACTO_MANUAL'] });
  assert.deepEqual(c.tiposPermitidos, ['ENVIAR_EMAIL', 'CONTACTO_MANUAL']);
});

test('sanitizarConfig: coacciona activa a booleano estricto', () => {
  assert.equal(sanitizarConfig({ activa: 'sí' as unknown as boolean }).activa, false);
  assert.equal(sanitizarConfig({ activa: true }).activa, true);
});

test('elegible: config apagada → nunca', () => {
  assert.equal(elegibleParaAutonomia(rec(), { ...ON, activa: false }), false);
});

test('elegible: exige ALTA confianza', () => {
  assert.equal(elegibleParaAutonomia(rec({ nivel: 'MEDIA' }), ON), false);
  assert.equal(elegibleParaAutonomia(rec({ nivel: 'ALTA' }), ON), true);
});

test('elegible: exige nivelAutonomia >= 2', () => {
  assert.equal(elegibleParaAutonomia(rec({ nivelAutonomia: 1 }), ON), false);
  assert.equal(elegibleParaAutonomia(rec({ nivelAutonomia: 2 }), ON), true);
});

test('elegible: solo estado PENDIENTE', () => {
  assert.equal(elegibleParaAutonomia(rec({ estado: 'APROBADA' }), ON), false);
});

test('elegible: COBRAR_RECIBOS nunca, aunque estuviera en la config', () => {
  const configMaliciosa = { ...ON, tiposPermitidos: ['COBRAR_RECIBOS'] as AccionDecision['tipo'][] };
  const r = rec({ accion: { tipo: 'COBRAR_RECIBOS', reciboIds: ['x'] } });
  assert.equal(elegibleParaAutonomia(r, configMaliciosa), false);
});

test('elegible: el tipo debe estar en la config del estudio', () => {
  // CONTACTO_MANUAL es permitible globalmente, pero la config solo tiene ENVIAR_EMAIL.
  const r = rec({ accion: { tipo: 'CONTACTO_MANUAL', canal: 'WHATSAPP', textoSugerido: 'hola' } });
  assert.equal(elegibleParaAutonomia(r, ON), false);
  assert.equal(elegibleParaAutonomia(r, { ...ON, tiposPermitidos: ['CONTACTO_MANUAL'] }), true);
});

test('seleccionar: respeta el cupo diario ya consumido', () => {
  const recs = [rec({ id: 'a', score: 90, socioId: 's-a' }), rec({ id: 'b', score: 80, socioId: 's-b' }), rec({ id: 'c', score: 70, socioId: 's-c' })];
  const sel = seleccionarAutonomas(recs, { ...ON, maxDiario: 5 }, 3); // cupo = 2
  assert.deepEqual(sel.map(r => r.id), ['a', 'b']);
});

test('seleccionar: cupo agotado → vacío', () => {
  assert.deepEqual(seleccionarAutonomas([rec()], { ...ON, maxDiario: 2 }, 2), []);
});

test('seleccionar: ordena por score descendente', () => {
  const recs = [rec({ id: 'low', score: 10, socioId: 's-low' }), rec({ id: 'high', score: 99, socioId: 's-high' }), rec({ id: 'mid', score: 50, socioId: 's-mid' })];
  const sel = seleccionarAutonomas(recs, ON, 0);
  assert.deepEqual(sel.map(r => r.id), ['high', 'mid', 'low']);
});

test('seleccionar: filtra no elegibles antes de aplicar el cupo', () => {
  const recs = [
    rec({ id: 'ok', score: 50 }),
    rec({ id: 'baja', score: 99, nivel: 'BAJA' }), // no elegible pese a score alto
  ];
  const sel = seleccionarAutonomas(recs, ON, 0);
  assert.deepEqual(sel.map(r => r.id), ['ok']);
});

test('allowlist global no contiene acciones financieras', () => {
  assert.ok(!TIPOS_AUTONOMIA_PERMITIDOS.includes('COBRAR_RECIBOS' as AccionDecision['tipo']));
  assert.ok(!TIPOS_AUTONOMIA_PERMITIDOS.includes('MARCAR_GESTIONADO' as AccionDecision['tipo']));
});

// ── Autopilot (Crecimiento F3) ───────────────────────────────────────────────

test('sanitizarConfig: por defecto 7 días entre mensajes y descuentos con aprobación', () => {
  const c = sanitizarConfig(null);
  assert.equal(c.diasEntreMensajes, 7);
  assert.equal(c.descuentosAutomaticos, false);
  assert.deepEqual(c, AUTONOMIA_CONFIG_DEFAULT);
});

test('sanitizarConfig: acota los días entre mensajes y exige un booleano estricto para descuentos', () => {
  assert.equal(sanitizarConfig({ diasEntreMensajes: 0 }).diasEntreMensajes, 1);
  assert.equal(sanitizarConfig({ diasEntreMensajes: 400 }).diasEntreMensajes, DIAS_ENTRE_MENSAJES_MAX);
  assert.equal(sanitizarConfig({ diasEntreMensajes: 10.6 }).diasEntreMensajes, 11);
  assert.equal(sanitizarConfig({ diasEntreMensajes: Number.NaN }).diasEntreMensajes, 7);
  assert.equal(sanitizarConfig({ descuentosAutomaticos: 'true' as unknown as boolean }).descuentosAutomaticos, false);
  // El interruptor heredado no pone nada en automático: es un reflejo de los modos.
  assert.equal(sanitizarConfig({ descuentosAutomaticos: true }).descuentosAutomaticos, false);
  assert.equal(sanitizarConfig({ descuentosAutomaticos: true }).modos.OFERTAS, 'APROBACION');
});

test('llevaDescuento: mira el % de los datos o de la acción', () => {
  assert.equal(llevaDescuento(rec()), false);
  assert.equal(llevaDescuento(rec({ datosUsados: { descuentoPct: 15 } })), true);
  assert.equal(llevaDescuento(rec({ datosUsados: { descuentoPct: 0 } })), false);
  assert.equal(llevaDescuento(rec({ accion: { tipo: 'ENVIAR_EMAIL', plantilla: 'REACTIVACION', descuentoPct: 10 } })), true);
});

test('elegibleParaAutonomia: un descuento no sale solo salvo que la propietaria lo permita', () => {
  const conDescuento = rec({ datosUsados: { descuentoPct: 15 } });
  assert.equal(elegibleParaAutonomia(conDescuento, ON), false);
  assert.equal(elegibleParaAutonomia(conDescuento, { ...ON, modos: { ...ON.modos, OFERTAS: 'AUTO' } }), true);
  assert.equal(elegibleParaAutonomia(rec(), ON), true);
});

test('seleccionarAutonomas: una sola por clienta en cada tanda, la de más score', () => {
  const recs = [
    rec({ id: 'a', score: 50, socioId: 'x' }),
    rec({ id: 'b', score: 90, socioId: 'x' }),
    rec({ id: 'c', score: 70, socioId: 'y' }),
    rec({ id: 'd', score: 10, socioId: null }),
    rec({ id: 'e', score: 5, socioId: null }),
  ];
  assert.deepEqual(seleccionarAutonomas(recs, { ...ON, maxDiario: 10 }, 0).map(r => r.id), ['b', 'c', 'd', 'e']);
});

// ── Rendimiento: Autopilot por categoría ─────────────────────────────────────

const TODO_AUTO: AutonomiaConfig['modos'] = { SEGUIMIENTOS: 'AUTO', INVITAR_CLASES: 'AUTO', RIESGO: 'AUTO', OFERTAS: 'AUTO' };

test('sanitizarConfig: los modos por defecto piden aprobación; lo que no es un modo válido, también', () => {
  assert.deepEqual(sanitizarConfig(null).modos, MODOS_DEFAULT);
  for (const m of Object.values(MODOS_DEFAULT)) assert.equal(m, 'APROBACION');
  const c = sanitizarConfig({ modos: { SEGUIMIENTOS: 'AUTO', RIESGO: 'SIEMPRE', COBROS: 'AUTO' } as unknown as AutonomiaConfig['modos'] });
  assert.equal(c.modos.SEGUIMIENTOS, 'AUTO');
  assert.equal(c.modos.RIESGO, 'APROBACION');
  // Cobros no es una categoría que se pueda guardar: ni aparece.
  assert.equal('COBROS' in c.modos, false);
});

test('sanitizarConfig: «descuentos automáticos» es siempre el reflejo del modo de ofertas', () => {
  assert.equal(sanitizarConfig({ modos: { ...MODOS_DEFAULT, OFERTAS: 'AUTO' } }).descuentosAutomaticos, true);
  // El modo manda sobre un interruptor viejo que diga lo contrario.
  assert.equal(sanitizarConfig({ descuentosAutomaticos: true, modos: { ...MODOS_DEFAULT, OFERTAS: 'NO' } }).descuentosAutomaticos, false);
});

test('CATEGORIA_DE_TIPO: los cobros nunca son configurables y los avisos internos no son de Autopilot', () => {
  for (const tipo of ['COBRAR_PENDIENTE', 'RECUPERAR_PAGOS'] as TipoRecomendacion[]) {
    assert.equal(CATEGORIA_DE_TIPO[tipo], 'COBROS');
    assert.equal(modoDe(rec({ tipo }), { modos: TODO_AUTO }), 'NO');
  }
  for (const tipo of ['LLENAR_PLAZAS', 'ABRIR_SESION', 'REVISAR_PRECIO'] as TipoRecomendacion[]) {
    assert.equal(categoriaDe(rec({ tipo })), null);
    assert.equal(modoDe(rec({ tipo }), { modos: TODO_AUTO }), 'NO');
  }
});

test('modoDe: un mensaje que regala algo obedece a su categoría Y a ofertas, la más restrictiva', () => {
  const conDescuento = rec({ datosUsados: { descuentoPct: 15 } });
  assert.equal(modoDe(conDescuento, { modos: { ...TODO_AUTO, RIESGO: 'NO' } }), 'NO');
  assert.equal(modoDe(conDescuento, { modos: { ...TODO_AUTO, OFERTAS: 'APROBACION' } }), 'APROBACION');
  assert.equal(modoDe(conDescuento, { modos: TODO_AUTO }), 'AUTO');
  // Sin descuento, ofertas no pinta nada.
  assert.equal(modoDe(rec(), { modos: { ...TODO_AUTO, OFERTAS: 'NO' } }), 'AUTO');
});

test('elegibleParaAutonomia: solo sale sola si su categoría está en automático', () => {
  assert.equal(elegibleParaAutonomia(rec(), { ...ON, modos: { ...ON.modos, RIESGO: 'APROBACION' } }), false);
  assert.equal(elegibleParaAutonomia(rec(), { ...ON, modos: { ...ON.modos, RIESGO: 'NO' } }), false);
  assert.equal(elegibleParaAutonomia(rec({ tipo: 'CONVERTIR_PRUEBA' }), ON), false);
  assert.equal(elegibleParaAutonomia(rec({ tipo: 'CONVERTIR_PRUEBA' }), { ...ON, modos: { ...ON.modos, SEGUIMIENTOS: 'AUTO' } }), true);
  // Cobros: nunca, con todo en automático y el canal permitido.
  assert.equal(elegibleParaAutonomia(rec({ tipo: 'RECUPERAR_PAGOS' }), { ...ON, modos: TODO_AUTO }), false);
});

test('fusionarConfig: un cambio de un modo no toca los demás ni lo que no viene', () => {
  const actual = sanitizarConfig({ activa: true, maxDiario: 12, modos: { ...MODOS_DEFAULT, RIESGO: 'AUTO' } });
  const r = sanitizarConfig(fusionarConfig(actual, { modos: { INVITAR_CLASES: 'NO' } as AutonomiaConfig['modos'] }));
  assert.deepEqual(r.modos, { ...MODOS_DEFAULT, RIESGO: 'AUTO', INVITAR_CLASES: 'NO' });
  assert.equal(r.maxDiario, 12);
  assert.equal(r.activa, true);
});

test('fusionarConfig: el interruptor heredado de descuentos solo restringe', () => {
  const actual = sanitizarConfig({ activa: true });
  // `true` heredado: no sube ofertas de «Con mi aprobación».
  assert.equal(sanitizarConfig(fusionarConfig(actual, { descuentosAutomaticos: true })).modos.OFERTAS, 'APROBACION');
  // `false` heredado: baja de «Automático» a «Con mi aprobación».
  const conAuto = sanitizarConfig({ modos: { ...MODOS_DEFAULT, OFERTAS: 'AUTO' } });
  assert.equal(sanitizarConfig(fusionarConfig(conAuto, { descuentosAutomaticos: false })).modos.OFERTAS, 'APROBACION');
  // Si el cambio trae el modo, manda el modo.
  assert.equal(sanitizarConfig(fusionarConfig(actual, { descuentosAutomaticos: true, modos: { OFERTAS: 'NO' } as AutonomiaConfig['modos'] })).modos.OFERTAS, 'NO');
});

// Regresión de la revisión de #3229: pestaña A cargada con descuentos en
// automático; la B pone ofertas en «No permitido»; la A guarda otro ajuste
// reenviando su `descuentosAutomaticos: true` de antes.
test('cambio concurrente: una pestaña antigua con «descuentos: sí» no vuelve a abrir ofertas', () => {
  let guardada = sanitizarConfig({ activa: true, maxDiario: 5, modos: { ...MODOS_DEFAULT, OFERTAS: 'AUTO' } });
  const pestanaA = { ...guardada }; // lo que tenía cargado la pestaña vieja (sin modos en su código)
  // B (código nuevo) pone ofertas en «No permitido».
  guardada = sanitizarConfig(fusionarConfig(guardada, cambiosDeConfig(guardada, { ...guardada, modos: { ...guardada.modos, OFERTAS: 'NO' } })));
  assert.equal(guardada.modos.OFERTAS, 'NO');
  // A (código viejo) guarda el tope diario mandando TODA su config vieja, sin modos.
  const cuerpoViejo = { activa: pestanaA.activa, tiposPermitidos: pestanaA.tiposPermitidos, maxDiario: 9,
    diasEntreMensajes: pestanaA.diasEntreMensajes, descuentosAutomaticos: true };
  guardada = sanitizarConfig(fusionarConfig(guardada, cuerpoViejo));
  assert.equal(guardada.modos.OFERTAS, 'NO');
  assert.equal(guardada.descuentosAutomaticos, false);
  assert.equal(guardada.maxDiario, 9);
});

test('cambio concurrente: una pestaña nueva desfasada solo manda lo que ella cambió', () => {
  let guardada = sanitizarConfig({ activa: true, modos: { ...MODOS_DEFAULT, OFERTAS: 'AUTO', RIESGO: 'AUTO' } });
  const pestanaA = guardada;
  guardada = sanitizarConfig(fusionarConfig(guardada, cambiosDeConfig(guardada, { ...guardada, modos: { ...guardada.modos, OFERTAS: 'NO' } })));
  // A cambia «Invitar a clases» con su copia vieja (OFERTAS: AUTO todavía).
  const cuerpo = cambiosDeConfig(pestanaA, { ...pestanaA, modos: { ...pestanaA.modos, INVITAR_CLASES: 'AUTO' } });
  assert.deepEqual(cuerpo, { modos: { INVITAR_CLASES: 'AUTO' } });
  guardada = sanitizarConfig(fusionarConfig(guardada, cuerpo));
  assert.deepEqual(guardada.modos, { ...MODOS_DEFAULT, OFERTAS: 'NO', RIESGO: 'AUTO', INVITAR_CLASES: 'AUTO' });
});

test('cambiosDeConfig: sin cambios no manda nada; no manda nunca el interruptor heredado', () => {
  const c = sanitizarConfig({ activa: true });
  assert.deepEqual(cambiosDeConfig(c, { ...c }), {});
  assert.deepEqual(cambiosDeConfig(c, { ...c, descuentosAutomaticos: true }), {});
  assert.deepEqual(cambiosDeConfig(c, { ...c, maxDiario: 7, activa: false }), { activa: false, maxDiario: 7 });
});

// ── Orden de despliegue: código nuevo sobre una base de datos sin la migración ──

const FILA_VIEJA: FilaAutonomia = {
  activa: true, tipos_permitidos: ['ENVIAR_EMAIL'], max_diario: 5, dias_entre_mensajes: 7, descuentos_automaticos: false,
};

test('código antes que migración: leer una fila sin modos da lo que ya hacía el piloto', () => {
  const c = filaAConfig(FILA_VIEJA);
  assert.equal(c.modos.RIESGO, 'AUTO'); // la reactivación ya salía sola
  assert.equal(c.modos.OFERTAS, 'APROBACION');
  assert.equal(c.modos.SEGUIMIENTOS, 'APROBACION');
  assert.equal(filaAConfig({ ...FILA_VIEJA, activa: false }).modos.RIESGO, 'APROBACION');
  assert.equal(filaAConfig({ ...FILA_VIEJA, descuentos_automaticos: true }).modos.OFERTAS, 'AUTO');
  // La reactivación sigue saliendo sola, como antes del cambio.
  assert.equal(elegibleParaAutonomia(rec(), c), true);
});

test('código antes que migración: con columnas, se leen tal cual', () => {
  const c = filaAConfig({ ...FILA_VIEJA, modo_seguimientos: 'AUTO', modo_invitar_clases: 'NO', modo_riesgo: 'APROBACION', modo_ofertas: 'NO' });
  assert.deepEqual(c.modos, { SEGUIMIENTOS: 'AUTO', INVITAR_CLASES: 'NO', RIESGO: 'APROBACION', OFERTAS: 'NO' });
});

function baseSinModos(filaInicial: FilaAutonomia) {
  let fila: FilaAutonomia = { ...filaInicial };
  const escritas: FilaAutonomia[] = [];
  return {
    escritas,
    io: {
      // Como PostgREST sin la migración: cualquier columna modo_* revienta.
      escribir: async (f: FilaAutonomia) => {
        escritas.push(f);
        if ('modo_riesgo' in f) return { error: { code: 'PGRST204', message: "Could not find the 'modo_riesgo' column" } };
        fila = { ...fila, ...f };
        return { error: null };
      },
      leer: async () => filaAConfig(fila),
    },
  };
}

test('código antes que migración: guardar un ajuste de siempre funciona sin las columnas', async () => {
  const b = baseSinModos(FILA_VIEJA);
  const actual = filaAConfig(FILA_VIEJA);
  const r = await guardarConfigTolerante(b.io, sanitizarConfig(fusionarConfig(actual, { maxDiario: 12 })));
  assert.equal(r?.maxDiario, 12);
  assert.deepEqual(r?.modos, actual.modos);
  assert.equal(b.escritas.length, 2);
  assert.equal('modo_riesgo' in b.escritas[1], false);
});

test('código antes que migración: cambiar un modo no dice que se guardó', async () => {
  const b = baseSinModos(FILA_VIEJA);
  const actual = filaAConfig(FILA_VIEJA);
  const r = await guardarConfigTolerante(b.io, sanitizarConfig(fusionarConfig(actual, { modos: { SEGUIMIENTOS: 'AUTO' } as AutonomiaConfig['modos'] })));
  assert.equal(r, null);
});

test('guardarConfigTolerante: otro error de escritura no se reintenta ni se da por guardado', async () => {
  let escrituras = 0;
  const r = await guardarConfigTolerante({
    escribir: async () => { escrituras++; return { error: { code: '42501', message: 'permission denied' } }; },
    leer: async () => null,
  }, sanitizarConfig(null));
  assert.equal(r, null);
  assert.equal(escrituras, 1);
  assert.equal(esFaltaColumnaModo({ code: '42703', message: 'column "modo_ofertas" does not exist' }), true);
  assert.equal(esFaltaColumnaModo({ code: '42703', message: 'column "otra" does not exist' }), false);
});

test('fusionarConfig: una pestaña vieja que reenvía «descuentos: no» no sube ofertas de «No permitido»', () => {
  const actual = sanitizarConfig({ modos: { ...MODOS_DEFAULT, OFERTAS: 'NO' } });
  const r = sanitizarConfig(fusionarConfig(actual, { maxDiario: 9, descuentosAutomaticos: false }));
  assert.equal(r.modos.OFERTAS, 'NO');
  assert.equal(r.maxDiario, 9);
});

test('accesoAutopilot: solo la propietaria con el plan que lo incluye; el resto de roles, denegado', () => {
  for (const rol of ['MANAGER', 'RECEPCION', 'INSTRUCTOR', 'SOCIA', '', null, undefined]) {
    assert.equal(accesoAutopilot(rol, true), 'rol', String(rol));
  }
  assert.equal(accesoAutopilot('PROPIETARIO', false), 'plan');
  assert.equal(accesoAutopilot('PROPIETARIO', true), 'ok');
});

test('la ruta de Autopilot decide el acceso con accesoAutopilot y no con una copia propia', async () => {
  const { readFileSync } = await import('node:fs');
  const ruta = readFileSync(new URL('../../app/api/decisiones/autonomia/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /accesoAutopilot\(sesion\.rol, true\) === 'rol'/);
  assert.doesNotMatch(ruta, /rol !== 'PROPIETARIO'/);
  // GET y PUT pasan los dos por el guardia antes de leer o escribir.
  assert.equal((ruta.match(/const g = await guard\(req\);/g) ?? []).length, 2);
});

test('enviaAlgoSolo dice lo mismo que las reglas: para cualquier tipo y combinación de permisos', () => {
  const MODOS = ['NO', 'APROBACION', 'AUTO'] as const;
  const confianza: Recomendacion['confianza'] = { nivel: 'ALTA', evidencia: [], autonomiaMaxima: 2 };
  // Cada tipo con su autonomía declarada; la vuelta con su 15 % y su email, como la crea retencion.ts.
  const todas = (Object.keys(CATEGORIA_DE_TIPO) as TipoRecomendacion[]).flatMap(tipo => {
    const nivelAutonomia = resolverNivelAutonomiaPorTipo(tipo, confianza);
    if (tipo === 'ENVIAR_REACTIVACION') return [rec({ tipo, nivelAutonomia, accion: { tipo: 'ENVIAR_EMAIL', plantilla: 'REACTIVACION', descuentoPct: 15 }, datosUsados: { descuentoPct: 15 } })];
    return [rec({ tipo, nivelAutonomia }), rec({ tipo, nivelAutonomia, accion: { tipo: 'CONTACTO_MANUAL' } as AccionDecision })];
  });
  for (const SEGUIMIENTOS of MODOS) for (const RIESGO of MODOS) for (const OFERTAS of MODOS) {
    for (const tiposPermitidos of [[], ['ENVIAR_EMAIL'], ['CONTACTO_MANUAL'], ['ENVIAR_EMAIL', 'CONTACTO_MANUAL']] as AutonomiaConfig['tiposPermitidos'][]) {
      const c: AutonomiaConfig = { ...ON, tiposPermitidos, modos: { INVITAR_CLASES: 'AUTO', SEGUIMIENTOS, RIESGO, OFERTAS } };
      assert.equal(enviaAlgoSolo(c), todas.some(r => elegibleParaAutonomia(r, c)), JSON.stringify(c));
    }
  }
  assert.equal(enviaAlgoSolo({ ...ON, maxDiario: 0, modos: { ...ON.modos, OFERTAS: 'AUTO' } }), false);
});
