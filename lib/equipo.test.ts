import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imparteClases, queImparten, paraAsignar, anadirSiFalta, fichaConEseCorreo, nombreEnLista } from './equipo.ts';

// `instructores` es la tabla del STAFF completo. Recepción es una fila más y
// salía como instructora asignable — incluso en el portal público de socias.

test('recepción no imparte clases', () => {
  assert.equal(imparteClases({ rol: 'RECEPCION' }), false);
});

test('instructor y propietario sí (en un estudio pequeño la dueña da clases)', () => {
  assert.equal(imparteClases({ rol: 'INSTRUCTOR' }), true);
  assert.equal(imparteClases({ rol: 'PROPIETARIO' }), true);
});

test('sin rol se asume INSTRUCTOR, que es el default de la BD', () => {
  assert.equal(imparteClases({}), true);
  assert.equal(imparteClases({ rol: null }), true);
});

test('queImparten quita recepción y a quien está de baja', () => {
  const equipo = [
    { id: 'i1', nombre: 'Marta', rol: 'INSTRUCTOR', activo: true },
    { id: 'i2', nombre: 'Sara (recepción)', rol: 'RECEPCION', activo: true },
    { id: 'i3', nombre: 'Laura de baja', rol: 'INSTRUCTOR', activo: false },
    { id: 'i4', nombre: 'Cloe (dueña)', rol: 'PROPIETARIO', activo: true },
  ];
  assert.deepEqual(queImparten(equipo).map(i => i.id), ['i1', 'i4']);
});

test('sin `activo` se cuenta como en plantilla (lo trata la BD por defecto)', () => {
  assert.deepEqual(queImparten([{ id: 'i1', rol: 'INSTRUCTOR' }]).map(i => i.id), ['i1']);
});

test('no muta la lista original', () => {
  const equipo = [{ id: 'i1', rol: 'RECEPCION', activo: true }];
  queImparten(equipo);
  assert.equal(equipo.length, 1);
});

test('quien no da clases no se ofrece, pero no desaparece de lo que ya tiene asignado', () => {
  const equipo = [
    { id: 'i1', rol: 'INSTRUCTOR', activo: true },
    { id: 'i2', rol: 'MANAGER', activo: true, daClases: false },
  ];
  assert.deepEqual(queImparten(equipo).map(i => i.id), ['i1']);
  assert.deepEqual(paraAsignar(equipo).map(i => i.id), ['i1']);
  assert.deepEqual(paraAsignar(equipo, 'i2').map(i => i.id), ['i2', 'i1']);
});

test('alta: si el aviso en tiempo real llegó antes que la respuesta, no se repite a la persona', () => {
  const deLaBaseDeDatos = { id: 'ins-1', nombre: 'Lucía', authUserId: 'u-1' };
  const local = { id: 'ins-1', nombre: 'Lucía', authUserId: null };
  const lista = anadirSiFalta([deLaBaseDeDatos], local);
  assert.deepEqual(lista, [deLaBaseDeDatos]);
});

test('alta: sin aviso todavía, se añade una sola vez', () => {
  const lista = anadirSiFalta([{ id: 'ins-1' }], { id: 'ins-2' });
  assert.deepEqual(lista.map(x => x.id), ['ins-1', 'ins-2']);
  assert.equal(anadirSiFalta(lista, { id: 'ins-2' }).length, 2);
});

test('correo repetido: se encuentra la ficha sin mirar mayúsculas ni espacios, también de baja', () => {
  const equipo = [{ id: 'a', email: null }, { id: 'b', email: 'Lucia@Estudio.test', activo: false }];
  assert.equal(fichaConEseCorreo(equipo, '  lucia@estudio.TEST ')?.id, 'b');
  assert.equal(fichaConEseCorreo(equipo, 'otra@estudio.test'), null);
  assert.equal(fichaConEseCorreo(equipo, ''), null);
  assert.equal(fichaConEseCorreo(equipo, null), null);
});

test('dos fichas que se llaman igual se distinguen en el desplegable, con las señas tapadas; las demás salen como siempre', () => {
  const equipo = [
    { id: 'i1', nombre: 'Marta Prueba', email: 'marta@example.com', telefono: '+34 600 000 111' },
    { id: 'i2', nombre: ' marta  prueba', email: null, telefono: null },
    { id: 'i3', nombre: 'Julia', email: 'julia@example.com', telefono: null },
  ];
  assert.deepEqual(equipo.map(i => nombreEnLista(i, equipo)), ['Marta Prueba · ma•••@example.com', ' marta  prueba · sin correo', 'Julia']);
});

test('ni con los correos tapados iguales quedan dos opciones idénticas', () => {
  const equipo = [
    { id: 'a', nombre: 'Eva', email: 'eva.uno@example.com', telefono: '600 000 111' },
    { id: 'b', nombre: 'Eva', email: 'eva.dos@example.com', telefono: '600 000 222' },
    { id: 'c', nombre: 'Eva', telefono: '600 000 333' }, { id: 'd', nombre: 'Eva' }, { id: 'e', nombre: 'Eva' },
  ];
  assert.deepEqual(equipo.map(i => nombreEnLista(i, equipo)), [
    'Eva · ev•••@example.com · tel. •••111', 'Eva · ev•••@example.com · tel. •••222', 'Eva · tel. •••333', 'Eva · sin correo (1)', 'Eva · sin correo (2)',
  ]);
});
