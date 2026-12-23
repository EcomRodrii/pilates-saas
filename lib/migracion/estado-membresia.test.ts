// Un bono «Vencida», «Finalizada», «Inactiva» o «Congelada» se leía como si no dijera nada, y no decir nada es
// «activa»: volvía a entrar vigente y con todas sus sesiones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoMapearMembresia, parseCsv, validarFilasMembresia } from '../csv.ts';
import { analizarDeterminista } from './clasificador.ts';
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
  for (const c of ['Activa', 'ACTIVO', '¿Activa?', 'Bono activo', 'Active', 'isActive', 'is_active', 'Vigente']) {
    for (const si of ['Sí', 'si', 'Yes', 'TRUE', 'Verdadero', '1']) assert.equal(leer(si, c), 'ACTIVA', `${c}: ${si}`);
    for (const no of ['No', 'FALSE', '0']) assert.ok(leerEstadoMembresia(no, c).motivo, `${c}: ${no}`);
  }
  for (const c of [undefined, 'Inactivo', 'Inactiva', 'No activo', 'Cancelada', 'Estado', 'Pagado']) assert.ok(leerEstadoMembresia('Sí', c).motivo, String(c));
});

test('la columna del estado: manda la del bono, y ni una fecha ni el estado civil lo son', () => {
  const elegida = (...cabeceras: string[]) => {
    const i = autoMapearMembresia(['Email', 'Bono', 'Sesiones', ...cabeceras]).estado;
    return i === -1 ? null : cabeceras[i - 3];
  };
  assert.equal(elegida('Estado'), 'Estado');
  assert.equal(elegida('Status', 'Membership Status'), 'Membership Status');
  assert.equal(elegida('Estado de pago', 'Estado'), 'Estado');
  assert.equal(elegida('Estado de pago'), 'Estado de pago'); // si es la única, se ve y se explica; no se ignora
  for (const otra of ['Activation Date', 'Fecha de activación', 'Activo hasta', 'Estado civil', 'Email status']) assert.equal(elegida(otra), null, otra);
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
