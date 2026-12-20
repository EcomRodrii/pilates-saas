import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DECLARACION_REPRESENTACION, constanciaAceptacion, acuerdoPendiente, esVersionVigente, firmanteValido, identidadEstudio, textoDescarga } from './reglas.ts';

// Datos FICTICIOS. Ninguno de estos textos es jurídico ni vigente: son cadenas de prueba.
const v = { version: 'v-prueba-1', hash: 'a'.repeat(64), texto: 'TEXTO DE PRUEBA, no es un acuerdo real.', subencargados: [{ proveedor: 'Proveedor ficticio' }], publicada_en: '2026-12-18T10:00:00Z' };
const a = { id: 'dpa-1', firmante_nombre: 'Ana Ficticia', firmante_cargo: 'Administradora', aceptada_en: '2026-12-18T11:00:00Z', estudio_identidad: { razonSocial: 'Estudio Ficticio SL', nif: 'B00000000', direccion: 'Calle Falsa 1' } };

test('identidad del estudio: sin razón social, NIF o domicilio no se acepta ni se rellena', () => {
  assert.deepEqual(identidadEstudio({ nombre: 'E', razon_social: ' ', nif: null, direccion: 'x' }), { ok: false, faltan: ['razón social', 'NIF'] });
  assert.deepEqual(identidadEstudio(null), { ok: false, faltan: ['razón social', 'NIF', 'domicilio'] });
  const ok = identidadEstudio({ nombre: 'E', razon_social: 'Estudio Ficticio SL', nif: 'B00000000', direccion: 'Calle Falsa 1' });
  assert.equal(ok.ok, true);
});

test('firmante: nombre y cargo obligatorios y acotados', () => {
  assert.equal(firmanteValido('Ana  Ficticia', ' Administradora ').ok, true);
  assert.equal(firmanteValido('', 'x').ok, false);
  assert.equal(firmanteValido('Ana Ficticia', '').ok, false);
  assert.equal(firmanteValido('A'.repeat(200), 'Cargo').ok, false);
});

test('solo se acepta la versión vigente (la última publicada)', () => {
  assert.equal(esVersionVigente('x', { hash: 'x' }), true);
  assert.equal(esVersionVigente('x', { hash: 'y' }), false);
  assert.equal(esVersionVigente('x', null), false);
});

test('la descarga lleva constancia + texto exacto de la versión aceptada + subencargados, sin afirmar nada jurídico', () => {
  const t = textoDescarga(a, v);
  for (const dato of ['dpa-1', 'v-prueba-1', 'a'.repeat(64), 'Ana Ficticia', 'Administradora', '2026-12-18T11:00:00Z', 'Estudio Ficticio SL', 'B00000000', v.texto, 'Proveedor ficticio']) assert.ok(t.includes(dato), dato);
  assert.match(constanciaAceptacion(a, v), /no verifica el poder de representación/);
});

const leer = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
test('la constancia recoge la declaración marcada, el correo y el nivel de autenticación, y dice «sin dato» si no constan', () => {
  const c = constanciaAceptacion({ ...a, declaracion_representacion: DECLARACION_REPRESENTACION, nivel_autenticacion: 'aal2', email_firmante: 'ana@ejemplo.invalid', email_verificado: true }, v);
  assert.match(c, /ana@ejemplo\.invalid \(verificado\)/); assert.match(c, /con segundo factor \(aal2\)/); assert.ok(c.includes(DECLARACION_REPRESENTACION));
  const sin = constanciaAceptacion(a, v);
  assert.match(sin, /sin dato/); assert.match(sin, /no consta/);
  assert.match(constanciaAceptacion({ ...a, nivel_autenticacion: 'aal1', email_verificado: false }, v), /sin segundo factor \(aal1\)/);
});

test('rutas: propietario, sin versión no hay aceptación, aceptación confirmada leyendo y descarga solo de lo aceptado', () => {
  const r = leer('app/api/estudio/dpa/route.ts');
  assert.match(r, /sesion\.rol !== 'PROPIETARIO'/);
  const post = r.slice(r.indexOf('export async function POST'));
  assert.ok(post.indexOf('SIN_VERSION_PUBLICADA') < post.indexOf('.insert('), 'sin versión publicada no se inserta nada');
  assert.ok(post.indexOf('FALTAN_DATOS_DEL_ESTUDIO') < post.indexOf('.insert('), 'sin datos legales no se inserta');
  assert.ok(post.indexOf('YA_ACEPTADA') < post.indexOf('.insert('));
  assert.ok(post.indexOf('FALTA_DECLARACION_REPRESENTACION') < post.indexOf('.insert('), 'sin declaración no se inserta');
  assert.match(post, /no la des por registrada/i);
  assert.doesNotMatch(r, /texto:\s*['"`]/, 'ningún texto jurídico en el código');
  const d = leer('app/api/estudio/dpa/descarga/route.ts');
  assert.match(d, /SIN_ACEPTACION/); assert.match(d, /eq\('studio_id', sesion\.studioId\)/); assert.match(d, /PROPIETARIO/);
});

test('la constancia compara la huella recalculada con la registrada y dice si NO coincide', () => {
  assert.match(constanciaAceptacion(a, v, v.hash), /Comprobación al descargar: .* COINCIDE con la registrada/);
  assert.match(constanciaAceptacion(a, v, 'f'.repeat(64)), /NO COINCIDE con la registrada/);
  assert.doesNotMatch(constanciaAceptacion(a, v), /Comprobación al descargar/);
  assert.match(textoDescarga(a, v, v.hash), /COINCIDE/);
});

test('aviso del panel: solo hay acuerdo pendiente si existe una versión vigente que el estudio no ha aceptado', () => {
  assert.equal(acuerdoPendiente(null, []), false, 'sin versión publicada no hay nada que aceptar');
  assert.equal(acuerdoPendiente(null, [{ version_hash: 'a' }]), false);
  assert.equal(acuerdoPendiente({ hash: 'b' }, []), true);
  assert.equal(acuerdoPendiente({ hash: 'b' }, [{ version_hash: 'a' }]), true, 'haber aceptado una versión anterior no vale');
  assert.equal(acuerdoPendiente({ hash: 'b' }, [{ version_hash: 'a' }, { version_hash: 'b' }]), false);
});
