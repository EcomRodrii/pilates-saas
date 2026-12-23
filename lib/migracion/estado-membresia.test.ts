// Un bono «Vencida», «Finalizada», «Inactiva» o «Congelada» se leía como si no dijera nada, y no decir nada es
// «activa»: volvía a entrar vigente y con todas sus sesiones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoMapearMembresia, parseCsv, validarFilasMembresia } from '../csv.ts';
import { analizarConMapeoManual, analizarDeterminista } from './clasificador.ts';
import { EJEMPLOS } from './ejemplos.ts';
import { leerEstadoMembresia } from './estado-membresia.ts';

const leer = (texto: string, cabecera?: string) => leerEstadoMembresia(texto, cabecera).estado;
const revisar = (csv: string) => {
  const { headers, rows } = parseCsv(csv);
  return validarFilasMembresia(rows, autoMapearMembresia(headers), headers);
};

test('los estados de los programas de origen, en español y en inglés, van al que les toca', () => {
  const casos = {
    ACTIVA: ['Activa', 'activo', 'ACTIVE', 'Vigente', 'En vigor', 'Válido', 'De alta', 'Suscrito', ' activa '],
    PAUSADA: ['Pausada', 'paused', 'En pausa', 'EN_PAUSA', 'Congelada', 'congelado', 'frozen', 'Suspendida', 'Suspended', 'on-hold'],
    CANCELADA: ['Cancelada', 'canceled', 'Cancelled', 'Anulada', 'Baja', 'De baja', 'Terminated'],
    EXPIRADA: ['Expirada', 'expired', 'Caducado', 'Vencida', 'VENCIDO', 'Finalizada', 'Terminada', 'Completed', 'Agotado', 'Consumida.'],
  };
  for (const [estado, textos] of Object.entries(casos)) for (const t of textos) assert.equal(leer(t), estado, t);
});

test('⚠️ solo vale el texto completo: nada que contenga «activa» o «alta» se cuela como activa', () => {
  for (const t of ['Inactiva', 'inactivo', 'Inactive', 'No activa', 'Desactivada', 'Pendiente de activar', 'Activa (impagada)', 'Active - past due', 'Falta pago', 'Not valid', 'No vigente', 'Inválido']) {
    const r = leerEstadoMembresia(t);
    assert.equal(r.estado, null, t);
    assert.ok(r.motivo?.includes(`«${t}»`), t);
  }
});

test('una celda vacía no es un estado ilegible: no hay nada que explicar', () => {
  for (const t of ['', '   ', null, undefined]) assert.deepEqual(leerEstadoMembresia(t), { estado: null });
});

test('«Sí» solo es activa en una columna que lo pregunta; «No» no lo es en ninguna', () => {
  for (const c of ['Activa', 'ACTIVO', '¿Activa?', 'Bono activo', 'Active', 'isActive', 'is_active', 'Vigente', 'Activa S/N', 'Activo/a', 'Sigue activa', 'Tiene bono activo', 'Activo a día de hoy', 'Activo este mes', 'Active Membership', 'Has active membership']) {
    for (const si of ['Sí', 'si', 'S', 'Y', 'Yes', 'TRUE', 'Verdadero', '1']) assert.equal(leer(si, c), 'ACTIVA', `${c}: ${si}`);
    for (const no of ['No', 'FALSE', '0']) assert.ok(leerEstadoMembresia(no, c).motivo, `${c}: ${no}`);
  }
  for (const c of [undefined, 'Inactivo', 'Inactiva', 'No activo', 'Non-active', 'Nunca activa', 'Sin bono activo', 'Cancelada', 'Estado', 'Pagado']) assert.ok(leerEstadoMembresia('Sí', c).motivo, String(c));
});

const elegida = (...cabeceras: string[]) => {
  const i = autoMapearMembresia(['Email', 'Bono', 'Sesiones', ...cabeceras]).estado;
  return i === -1 ? null : cabeceras[i - 3];
};

test('⚠️ la columna del estado: la del bono, luego «Estado» a secas, y la de la persona o la del pago las últimas', () => {
  for (const [mejor, peor] of [
    ['Membership Status', 'Status'], ['Estado del bono', 'Estado'], ['Estado', 'Estado actual'], ['Estado', 'Activa'], ['Activa', 'Cliente activo'],
    ['Estado', 'Cliente activo'], ['Estado', 'Estado cliente'], ['Estado', 'Renovación activa'], ['Estado', 'Estado cuota'], ['Estado', 'Estado del pedido'], ['Status', 'Account Status'], ['Estado', 'Estado de pago'], ['Estado cliente', 'paymentStatus'],
  ]) {
    assert.equal(elegida(mejor, peor), mejor, `${mejor} antes que ${peor}`);
    assert.equal(elegida(peor, mejor), mejor, `${mejor} aunque ${peor} vaya delante`);
  }
});

// Nombres con los que un archivo puede traer el estado del bono, del más claro al más raro.
const COLUMNAS_DE_ESTADO = [
  'Estado', 'Status', 'Estatus', 'Situación', 'Estado del bono', 'Membership Status', 'membership_status', 'Estado actual', 'Último estado', 'Estado a fecha de hoy',
  'Estado a la fecha', 'Status as of date', 'Status (updated)', 'Estado de activación', 'Activation status', 'Estado cuota', 'Activa', 'Activo', 'Active', 'isActive',
  '¿Vigente?', 'Activa (sí/no)', 'Activa S/N', 'Activo/a', 'Activo/Baja', 'Activa/Cancelada', 'Activo / Inactivo', 'Sigue activa', 'Tiene bono activo', 'Currently active', 'Inactivo', 'Situación actual', 'Activo a día de hoy', 'Activo este mes', 'Fecha/Estado', 'Fecha - Estado',
];
const DE_LA_PERSONA = ['Cliente activo', 'Estado cliente', 'Account Status', 'Customer Status'];
const NO_SIGUE_ACTIVO = ['Baja', 'Cancelada', 'Caducado', 'Vencida', 'Expired', 'Congelada', 'Inactiva', 'Impagada'];
const una = (cabeceras: string, valores: string) => revisar(`Email;Bono;${cabeceras}\nana@example.com;Bono 10;${valores}\n`)[0];
const entraActiva = (f: ReturnType<typeof una>) => f.estado === 'ok' && (f.datos.estado ?? 'ACTIVA') === 'ACTIVA';

test('⚠️ se llame como se llame la columna, lo que no sigue activo nunca entra activo', () => {
  for (const c of [...COLUMNAS_DE_ESTADO, ...DE_LA_PERSONA]) for (const v of NO_SIGUE_ACTIVO) assert.ok(!entraActiva(una(c, v)), `${c} = ${v}`);
});

test('⚠️ con dos columnas del estado del bono, basta con que una diga que no sigue activo', () => {
  for (const a of COLUMNAS_DE_ESTADO) for (const b of COLUMNAS_DE_ESTADO) if (a !== b) {
    for (const v of NO_SIGUE_ACTIVO.slice(0, 6)) for (const otra of ['Activo', '']) {
      assert.ok(!entraActiva(una(`${a};${b}`, `${otra};${v}`)), `${a} = «${otra}», ${b} = ${v}`);
    }
  }
});

test('⚠️ si la del bono viene vacía, lo que diga la de la persona es lo único que hay', () => {
  for (const c of DE_LA_PERSONA) for (const v of NO_SIGUE_ACTIVO) for (const f of [una(`${c};Estado del bono`, `${v};`), una(`Estado;${c}`, `;${v}`)]) assert.ok(!entraActiva(f), `${c} = ${v}`);
  // Pero si la del bono dice que está activo, la persona puede estar de baja o deber algo.
  assert.ok(entraActiva(una('Estado;Estado cliente;Estado de pago', 'Activo;Baja;Vencido')));
  // Y la del pago no cuenta ni así: «Vencido» es que debe.
  assert.ok(entraActiva(una('Estado;Estado de pago', ';Vencido')));
});

// Cabeceras que seguramente hablan de otra cosa. No se descartan: si el archivo dice «Baja» en alguna, tampoco entra activo.
const DUDOSAS = [
  'Fecha de activación', 'Fecha de estado', 'Status date', 'Estado civil', 'Email status', 'Estado suscripción newsletter', 'Meses activo', 'Días activa', 'Bonos activos', 'Active since',
  'Renovación activa', 'Estado renovación', 'Estado bono anterior', 'Estado tarjeta', 'Waiver Status', 'Estado cuestionario', 'Last class status', 'Código de activación',
];

test('⚠️ una columna dudosa solo cuenta con una palabra clara: su «Baja» no entra activo, y su «3» o su fecha no estorban', () => {
  for (const c of [...DUDOSAS, 'Activa en el centro', 'Pausa activa', 'Descuento activo', 'Activado', 'Activos/Bajas', 'Activas', 'Last Active']) {
    for (const v of ['Baja', 'Cancelada', 'Caducado', 'Inactiva']) assert.ok(!entraActiva(una(c, v)), `${c} = ${v}`);
    for (const v of ['3', '12/03/2026', 'No', 'Sí', 'Soltera', 'Completado', '']) assert.ok(entraActiva(una(c, v)), `${c} = ${v}`);
  }
  for (const c of ['Fecha de alta', 'Provincia']) assert.equal(elegida(c), null, c);
});

test('⚠️ un «No» en la columna que pregunta si sigue activo no entra activo, se pregunte como se pregunte', () => {
  for (const c of ['Activo o no', 'Activo (Sí o No)', 'Activo/No activo', 'Vigente o no', 'Paquete activo', 'Mensualidad activa', 'Activo a fecha de hoy', 'Activo 2026']) {
    for (const v of ['No', 'N', 'False', '0']) for (const f of [una(c, v), una(`Estado;${c}`, `;${v}`)]) assert.ok(!entraActiva(f), `${c} = ${v}`);
    assert.ok(entraActiva(una(c, 'Sí')), c);
  }
  // Lo que pregunta por otra cosa no cuenta, ni contradice a la del bono.
  for (const c of ['Desactivado', 'Pausa activa', 'Descuento activo', 'Acceso activo']) assert.ok(entraActiva(una(c, 'No')), c);
  assert.ok(entraActiva(una('Estado;Taquilla activa', 'Activo;No')));
});

test('una columna dudosa nunca le gana a la del estado ni la contradice', () => {
  for (const c of DUDOSAS) {
    for (const otra of ['Estado', 'Estado actual', 'Activa', 'Estado cliente', 'Estado de pago']) assert.equal(elegida(c, otra), otra, `${otra} antes que ${c}`);
    for (const v of ['Baja', 'Caducado', 'No', 'Completado']) assert.ok(entraActiva(una(`Estado;${c}`, `Activo;${v}`)), `${c} = ${v}`);
  }
  // «Domiciliación activa: No» tampoco dice nada del bono, ni «Descuento activo: No».
  for (const c of ['Domiciliación activa', 'Auto-renew active', 'Pausa activa', 'Descuento activo']) assert.ok(entraActiva(una(`Estado;${c}`, 'Activo;No')), c);
  // Pero «Activado» o «Activa en el centro» sí pueden ser del bono: su «Baja» se contrasta.
  for (const c of ['Activado', 'Activas', 'Activa en el centro']) for (const v of ['Activo', '']) assert.ok(!entraActiva(una(`Activa;${c}`, `${v};Baja`)), c);
});

test('«Completado» solo es un bono gastado donde se sabe que se habla del bono', () => {
  for (const c of ['Estado', 'Status', 'Estado del bono', 'Membership Status']) assert.equal(leer('Completado', c), 'EXPIRADA', c);
  for (const c of ['Estado actual', 'Estado cliente']) assert.ok(leerEstadoMembresia('Completed', c).motivo, c);
});

test('⚠️ la columna del pago o de otra cosa no se interpreta: «Completado» es pagado, no terminado', () => {
  for (const c of ['Estado de pago', 'paymentStatus', 'Estado del pedido', 'Order status', 'Purchase status', 'Transaction Status', 'Estado de la compra', 'Estado facturación', 'Estado recibo', 'Estado reserva']) {
    assert.equal(elegida(c), c); // si es la única, se ve y se explica; no se ignora
    for (const t of ['Completado', 'Completed', 'Vencido', 'Activo', 'Pagado']) {
      const f = una(c, t);
      assert.deepEqual([f.estado, f.datos.estado, f.estadoIlegible], ['error', null, true], `${c} = ${t}`);
      assert.ok(f.motivo!.includes(`«${c}» no habla`), f.motivo);
    }
  }
});

test('⚠️ si dos columnas del bono no dicen lo mismo, no se elige la que lo deja activo', () => {
  const filas = revisar(
    'Email;Bono;Membership Status;Status\n' +
    'ana@example.com;Bono 10;Active;Expired\nbea@example.com;Bono 10;;Cancelled\neva@example.com;Bono 10;Active;Active\nlia@example.com;Bono 10;Expired;Active\numa@example.com;Bono 10;Active;otra cosa\n',
  );
  assert.deepEqual(filas.map((f) => [f.estado, f.datos.estado]), [['error', null], ['error', null], ['ok', 'ACTIVA'], ['ok', 'EXPIRADA'], ['ok', 'ACTIVA']]);
  assert.match(filas[0].motivo!, /«Status» dice «Expired»/);
  // «No» en «Activa» también lo dice, y «Sí» en «Inactivo». El nombre de un plan en «Plan activo» no contesta nada.
  for (const [cabeceras, valores] of [['Estado;Active', 'Activo;false'], ['Estado;Activa', ';Inactiva'], ['Estado;Inactivo', 'Activo;Sí']]) assert.ok(!entraActiva(una(cabeceras, valores)), valores);
  for (const [cabeceras, valores] of [['Estado;Inactivo', 'Activo;No'], ['Estado;Plan activo', 'Activo;Bono 10'], ['Estado;Plan activo', ';Bono 10'], ['Inactivo', 'No']]) assert.ok(entraActiva(una(cabeceras, valores)), valores);
});

test('las filas buenas se quedan y las otras dicen qué estado traían', () => {
  const filas = revisar(
    'Email;Bono;Sesiones restantes;Estado\n' +
    'ana@example.com;Bono 10;;Activo\nbea@example.com;Bono 10;;Inactiva\neva@example.com;Bono 10;;Congelado\nlia@example.com;Bono 10;;\n',
  );
  assert.deepEqual(filas.map((f) => [f.estado, f.datos.estado]), [['ok', 'ACTIVA'], ['error', null], ['ok', 'PAUSADA'], ['ok', null]]);
  assert.match(filas[1].motivo!, /«Inactiva»/);
});

test('una columna «Activa» con Sí y No: entran las del Sí', () => {
  const filas = revisar('Email;Bono;Activa\nana@example.com;Bono 10;Sí\nbea@example.com;Bono 10;No\n');
  assert.deepEqual(filas.map((f) => [f.estado, f.datos.estado]), [['ok', 'ACTIVA'], ['error', null]]);
});

test('un archivo con muchos estados sin reconocer sigue siendo de bonos, con el aviso de cuántas filas entran', () => {
  const csv = 'Nombre;Apellidos;Email;Teléfono;Bono;Sesiones restantes;Estado\n' +
    ['Activo', 'Inactiva', 'Inactiva', 'Inactiva'].map((e, i) => `Ana;Prueba;ana${i}@example.com;60000000${i};Bono 10;4;${e}`).join('\n');
  const bonos = analizarDeterminista([{ nombre: 'todo.csv', contenido: csv }], { planes: ['Bono 10'] } as never).archivos.find((a) => a.entidad === 'membresias');
  assert.equal(bonos?.ok, 1);
  assert.ok(bonos!.cuarentena.every((c) => c.motivo.includes('«Inactiva»')));
  // El porcentaje cuenta las que entran, no las que solo sirven para reconocer el archivo.
  const soloBonos = 'Email;Bono;Estado\n' + ['Activo', 'Inactiva', 'Inactiva', 'Inactiva'].map((e, i) => `ana${i}@example.com;Bono 10;${e}`).join('\n');
  const [a] = analizarDeterminista([{ nombre: 'bonos.csv', contenido: soloBonos }], { planes: ['Bono 10'] } as never).archivos;
  assert.equal(a.entidad, 'membresias');
  assert.ok(a.avisos.some((t) => t.startsWith('Solo 25% de las filas')), a.avisos.join(' | '));
});

test('con las columnas elegidas a mano también se entiende «Activa» con Sí y No', () => {
  const a = analizarConMapeoManual(
    { nombre: 'bonos.csv', contenido: 'Email;Bono;Activa\nana@example.com;Bono 10;Sí\nbea@example.com;Bono 10;No\n' },
    'membresias', { email: 0, plan: 1, sesiones: -1, fecha_inicio: -1, fecha_fin: -1, estado: 2 }, { planes: ['Bono 10'] } as never,
  );
  assert.deepEqual([a.ok, a.cuarentena.length], [1, 1]);
});

test('los archivos de ejemplo de cada programa no pierden ningún bono', () => {
  for (const e of EJEMPLOS) for (const a of e.archivos) {
    const { headers, rows } = parseCsv(a.contenido);
    const mapeo = autoMapearMembresia(headers);
    if (mapeo.email === -1 || mapeo.plan === -1 || mapeo.estado === -1) continue;
    const conEstado = validarFilasMembresia(rows, mapeo, headers).filter((f) => f.estadoIlegible);
    assert.deepEqual(conEstado.map((f) => f.motivo), [], a.nombre);
  }
});
