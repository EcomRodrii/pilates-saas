import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { claveRecordatorioPagoMensual, resolverRecordatorioPagoMensual } from './recordatorio-pago-mensual.ts';

// El recordatorio de cuota mensual no puede anotar como hecho lo que no se hizo: el motor da por avisada
// a quien tiene un log que no sea FALLIDO, y un fallo tragado la dejaría sin aviso todo el mes.

const P = { studioId: 'st-1', socioId: 'soc-1', mes: '2026-12' };

interface Falso { previa?: unknown[] | null; errPrevia?: boolean; socio?: { auth_user_id: string | null } | null; errSocio?: boolean }

/** Un cliente mínimo: cada tabla contesta lo que se le diga, y se apuntan las consultas. */
function adminFalso(f: Falso) {
  const consultas: string[] = [];
  const cadena = (resultado: unknown) => {
    const c: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'like', 'limit']) c[m] = () => c;
    c.maybeSingle = async () => resultado;
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve(resultado).then(ok);
    return c;
  };
  const admin = {
    from(tabla: string) {
      consultas.push(tabla);
      if (tabla === 'notification') {
        return cadena(f.errPrevia ? { data: null, error: { message: 'caída' } } : { data: f.previa ?? [], error: null });
      }
      if (tabla === 'socios') {
        return cadena(f.errSocio ? { data: null, error: { message: 'caída' } } : { data: f.socio ?? null, error: null });
      }
      throw new Error(`tabla inesperada ${tabla}`);
    },
  } as unknown as SupabaseClient;
  return { admin, consultas };
}

test('la clave lleva estudio, cliente y mes: una por cliente y mes', () => {
  assert.equal(claveRecordatorioPagoMensual(P), 'pago-mensual-pendiente:st-1:soc-1:2026-12');
});

test('si el aviso ya existía no se publica otro', async () => {
  const { admin } = adminFalso({ previa: [{ id: 'n-1' }] });
  let publicados = 0;
  const r = await resolverRecordatorioPagoMensual(admin, P, async () => { publicados += 1; return 1; });
  assert.equal(r, 'ya-existia');
  assert.equal(publicados, 0);
});

test('sin cuenta en la app no se publica: es un fallo visible, no un éxito', async () => {
  const { admin } = adminFalso({ socio: { auth_user_id: null } });
  let publicados = 0;
  const r = await resolverRecordatorioPagoMensual(admin, P, async () => { publicados += 1; return 1; });
  assert.equal(r, 'sin-cuenta');
  assert.equal(publicados, 0);
});

test('con cuenta y sin aviso previo se publica y cuenta como creado', async () => {
  const { admin } = adminFalso({ socio: { auth_user_id: 'u-1' } });
  let publicados = 0;
  const r = await resolverRecordatorioPagoMensual(admin, P, async () => { publicados += 1; return 1; });
  assert.equal(r, 'creado');
  assert.equal(publicados, 1);
});

test('⚠️ si publicar no crea nada (error o preferencia apagada) NO es creado', async () => {
  const { admin } = adminFalso({ socio: { auth_user_id: 'u-1' } });
  assert.equal(await resolverRecordatorioPagoMensual(admin, P, async () => 0), 'no-creado');
});

test('⚠️ un error al comprobar o al publicar tampoco es éxito ni «ya existía»', async () => {
  assert.equal(await resolverRecordatorioPagoMensual(adminFalso({ errPrevia: true }).admin, P, async () => 1), 'no-creado');
  assert.equal(await resolverRecordatorioPagoMensual(adminFalso({ errSocio: true }).admin, P, async () => 1), 'no-creado');
  assert.equal(await resolverRecordatorioPagoMensual(adminFalso({ socio: null }).admin, P, async () => 1), 'no-creado');
  assert.equal(
    await resolverRecordatorioPagoMensual(adminFalso({ socio: { auth_user_id: 'u-1' } }).admin, P, async () => { throw new Error('boom'); }),
    'no-creado',
  );
});
