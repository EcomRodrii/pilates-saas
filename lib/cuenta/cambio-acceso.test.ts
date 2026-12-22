import test from 'node:test';
import assert from 'node:assert/strict';
import { comprobarCodigo, comprobarCodigoActual, hashCodigo, pedirCodigo } from './cambio-acceso.ts';
import { cerrarOtrasSesiones } from './contrasena-gotrue.ts';
import { emailNormalizado, emailOculto, MAX_INTENTOS } from './cambio-acceso-reglas.ts';

// Una base de datos en memoria con lo justo. Las RPC imitan las de la migración 20261219130000; las de verdad
// las prueba supabase/tests/rls-codigos-cambio-cuenta.test.ts contra Postgres.
type Fila = Record<string, unknown>;
const ANA = '11111111-1111-4111-8111-111111111111';
const SECRETO = 'secreto-de-prueba';
const HOY = new Date('2026-12-19T10:00:00Z');
const seg = (n: number) => new Date(HOY.getTime() + n * 1000);

function bdFalsa() {
  const filas: Fila[] = [];
  const estado = { ahora: HOY };
  const buscar = (u: unknown, p: unknown) => filas.find((f) => f.auth_user_id === u && f.proposito === p);
  function from(tabla: string) {
    assert.equal(tabla, 'codigos_cambio_cuenta');
    const filtros: Record<string, unknown> = {};
    let op: 'select' | 'delete' = 'select';
    const q = {
      select() { return q; },
      delete() { op = 'delete'; return q; },
      eq(c: string, v: unknown) { filtros[c] = v; return q; },
      maybeSingle() { return Promise.resolve({ data: buscar(filtros.auth_user_id, filtros.proposito) ?? null, error: null }); },
      upsert(v: Fila) {
        const i = filas.findIndex((f) => f.auth_user_id === v.auth_user_id && f.proposito === v.proposito);
        if (i >= 0) filas.splice(i, 1);
        filas.push({ ...v });
        return Promise.resolve({ error: null });
      },
      then(res: (v: unknown) => unknown) {
        if (op === 'delete') {
          const i = filas.findIndex((f) => f.auth_user_id === filtros.auth_user_id && f.proposito === filtros.proposito);
          if (i >= 0) filas.splice(i, 1);
        }
        return Promise.resolve({ error: null }).then(res);
      },
    };
    return q;
  }
  function rpc(nombre: string, a: Record<string, unknown>) {
    const f = buscar(a.p_usuario, a.p_proposito);
    if (nombre === 'intento_codigo_cambio_cuenta') {
      const fila = (estado: string, f2?: Fila) => ({ data: [{ estado, codigo_hash: f2?.codigo_hash ?? null, codigo_nuevo_hash: f2?.codigo_nuevo_hash ?? null, email_nuevo: f2?.email_nuevo ?? null }], error: null });
      if (!f || f.usado_en) return Promise.resolve(fila('sin_codigo'));
      if (new Date(f.caduca_en as string) <= estado.ahora) return Promise.resolve(fila('caducado'));
      if ((f.intentos as number) >= (a.p_max_intentos as number)) return Promise.resolve(fila('agotado'));
      f.intentos = (f.intentos as number) + 1;
      return Promise.resolve(fila('vivo', f));
    }
    assert.equal(nombre, 'gastar_codigo_cambio_cuenta');
    if (!f || f.usado_en || f.codigo_hash !== a.p_hash || (f.intentos as number) < 1) return Promise.resolve({ data: false, error: null });
    f.usado_en = estado.ahora.toISOString();
    return Promise.resolve({ data: true, error: null });
  }
  return { db: { from, rpc } as never, filas, estado };
}

const CUENTA = 'ana@example.com';

test('contraseña: un código al email de la cuenta; guardado como HMAC, nunca en claro', async () => {
  const { db, filas } = bdFalsa();
  const p = await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', secreto: SECRETO, ahora: HOY });
  assert.ok('codigo' in p && /^\d{6}$/.test(p.codigo));
  assert.equal(p.codigoNuevo, null);
  assert.equal(filas.length, 1);
  assert.notEqual(filas[0].codigo_hash, p.codigo);
  assert.equal(filas[0].codigo_hash, hashCodigo(SECRETO, { userId: ANA, proposito: 'contrasena', destino: CUENTA, codigo: p.codigo }));
  assert.equal(filas[0].email_nuevo, null);
});

test('no se reenvía antes de 30 s; después, el código anterior deja de valer', async () => {
  const { db, estado } = bdFalsa();
  const a = await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', secreto: SECRETO, ahora: HOY });
  assert.deepEqual(await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', secreto: SECRETO, ahora: seg(10) }), { espera: 20 });
  const b = await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', secreto: SECRETO, ahora: seg(31) });
  assert.ok('codigo' in a && 'codigo' in b);
  estado.ahora = seg(32);
  if (a.codigo !== b.codigo) {
    assert.equal((await comprobarCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', codigo: a.codigo, secreto: SECRETO })).resultado, 'incorrecto');
  }
  assert.equal((await comprobarCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', codigo: b.codigo, secreto: SECRETO })).resultado, 'ok');
});

test('el código bueno pasa una sola vez; el de un propósito no vale para el otro', async () => {
  const { db } = bdFalsa();
  const p = await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', secreto: SECRETO, ahora: HOY });
  assert.ok('codigo' in p);
  const probar = () => comprobarCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', codigo: p.codigo, secreto: SECRETO });
  assert.equal((await comprobarCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'email', codigo: p.codigo, codigoNuevo: p.codigo, secreto: SECRETO })).resultado, 'sin_codigo');
  assert.deepEqual(await probar(), { resultado: 'ok', emailNuevo: null });
  assert.deepEqual(await probar(), { resultado: 'sin_codigo' });
});

test('el código va atado al email de la cuenta: si cambió entre medias, no vale', async () => {
  const { db } = bdFalsa();
  const p = await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', secreto: SECRETO, ahora: HOY });
  assert.ok('codigo' in p);
  assert.equal((await comprobarCodigo(db, { userId: ANA, emailCuenta: 'otra@example.com', proposito: 'contrasena', codigo: p.codigo, secreto: SECRETO })).resultado, 'incorrecto');
});

test('email: hacen falta los dos códigos; el email nuevo sale de la fila', async () => {
  const { db, filas } = bdFalsa();
  const p = await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'email', emailNuevo: 'nueva@example.com', secreto: SECRETO, ahora: HOY });
  assert.ok('codigo' in p && p.codigoNuevo);
  assert.equal(filas[0].email_nuevo, 'nueva@example.com');
  const base = { userId: ANA, emailCuenta: CUENTA, proposito: 'email' as const, secreto: SECRETO };
  assert.equal((await comprobarCodigo(db, { ...base, codigo: p.codigo, codigoNuevo: p.codigo })).resultado, p.codigo === p.codigoNuevo ? 'ok' : 'incorrecto');
  if (p.codigo !== p.codigoNuevo) {
    assert.equal((await comprobarCodigo(db, { ...base, codigo: p.codigoNuevo, codigoNuevo: p.codigo })).resultado, 'incorrecto', 'cruzados no valen');
    assert.deepEqual(await comprobarCodigo(db, { ...base, codigo: p.codigo, codigoNuevo: p.codigoNuevo }), { resultado: 'ok', emailNuevo: 'nueva@example.com' });
  }
});

test('primer paso del email: dice si el código actual vale, sin gastarlo', async () => {
  const { db } = bdFalsa();
  const p = await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'email', emailNuevo: 'nueva@example.com', secreto: SECRETO, ahora: HOY });
  if ('espera' in p) throw new Error('no debía esperar');
  const base = { userId: ANA, emailCuenta: CUENTA, secreto: SECRETO };
  const malo = p.codigo === '000000' ? '111111' : '000000';
  assert.equal(await comprobarCodigoActual(db, { ...base, codigo: malo }), 'incorrecto');
  assert.equal(await comprobarCodigoActual(db, { ...base, codigo: p.codigo }), 'ok');
  assert.equal((await comprobarCodigo(db, { ...base, proposito: 'email', codigo: p.codigo, codigoNuevo: p.codigoNuevo })).resultado, 'ok');
  assert.equal(await comprobarCodigoActual(db, { ...base, codigo: p.codigo }), 'sin_codigo');
});

test('intentos: a partir del tope, ni el bueno; y caducado no vale', async () => {
  const { db, estado } = bdFalsa();
  const p = await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', secreto: SECRETO, ahora: HOY });
  assert.ok('codigo' in p);
  const malo = p.codigo === '000000' ? '111111' : '000000';
  for (let n = 0; n < MAX_INTENTOS; n++) {
    assert.equal((await comprobarCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', codigo: malo, secreto: SECRETO })).resultado, 'incorrecto');
  }
  assert.equal((await comprobarCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', codigo: p.codigo, secreto: SECRETO })).resultado, 'agotado');
  const q = await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', secreto: SECRETO, ahora: seg(60) });
  assert.ok('codigo' in q);
  estado.ahora = seg(60 + 11 * 60);
  assert.equal((await comprobarCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', codigo: q.codigo, secreto: SECRETO })).resultado, 'caducado');
});

test('un código con formato raro ni siquiera cuenta intento', async () => {
  const { db, filas } = bdFalsa();
  await pedirCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', secreto: SECRETO, ahora: HOY });
  for (const raro of ['', '12345', '1234567', 'abcdef', null, 123456]) {
    assert.equal((await comprobarCodigo(db, { userId: ANA, emailCuenta: CUENTA, proposito: 'contrasena', codigo: raro, secreto: SECRETO })).resultado, 'incorrecto');
  }
  assert.equal(filas[0].intentos, 0);
});

test('emails: normaliza, rechaza lo que no es un email y oculta al mostrar', () => {
  assert.equal(emailNormalizado('  Ana.Perez@Gmail.COM '), 'ana.perez@gmail.com');
  for (const malo of ['', 'ana', 'ana@', '@gmail.com', 'ana@gmail', 'a b@gmail.com', null, 42]) assert.equal(emailNormalizado(malo), null);
  assert.equal(emailOculto('lucia@example.com'), 'lu•••@example.com');
  assert.equal(emailOculto('a@example.com'), 'a•••@example.com');
});

test('cerrar las demás sesiones: solo «others», reintenta una vez y dice si no pudo', async () => {
  const con = (respuestas: ('ok' | 'error' | 'lanza')[]) => {
    const llamadas: string[] = [];
    const admin = { auth: { admin: { signOut: async (token: string, scope: 'others') => {
      llamadas.push(`${token}:${scope}`);
      const r = respuestas[llamadas.length - 1];
      if (r === 'lanza') throw new Error('red');
      return { error: r === 'ok' ? null : new Error('gotrue') };
    } } } };
    return { admin, llamadas };
  };
  const bien = con(['ok']);
  assert.equal(await cerrarOtrasSesiones(bien.admin, 't'), true);
  assert.deepEqual(bien.llamadas, ['t:others']);
  const segunda = con(['lanza', 'ok']);
  assert.equal(await cerrarOtrasSesiones(segunda.admin, 't'), true);
  const nunca = con(['error', 'error']);
  assert.equal(await cerrarOtrasSesiones(nunca.admin, 't'), false);
  assert.equal(nunca.llamadas.length, 2);
});
