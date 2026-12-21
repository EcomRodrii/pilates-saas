// ROOM 58 · migración 20261218200000, contra Postgres real y datos ficticios: el IBAN del estudio solo entra cifrado,
// el recifrado masivo REAL no invalida la evidencia del mandato, y la auditoría es append-only y solo de servidor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, sqlLocal } from '../../lib/db/rls-test-helpers.ts';
import { cifrarIban, cifrarIbanEstudio, descifrarIban, leerIbanEstudio } from '../../lib/billing/iban-cifrado.ts';
import { ejecutarRecifrado, verificarEstado } from '../../lib/billing/recifrado-iban.ts';
import { almacenSupabase } from '../../lib/billing/recifrado-iban-supabase.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(async () => { await sql.end(); });
const IBAN = 'ES9121000418450200051332';
const vieja = randomBytes(32), nueva = randomBytes(32);
const cv = { actual: vieja, anterior: null, malformada: false }, rot = { actual: nueva, anterior: vieja, malformada: false }, cn = { actual: nueva, anterior: null, malformada: false };

test('studios.sepa_iban: un IBAN nuevo o cambiado solo entra cifrado; otros cambios en una fila antigua en claro siguen funcionando', async () => {
  const f = await crearStudioConPropietaria(admin);
  const claro = await admin.from('studios').update({ sepa_iban: IBAN }).eq('id', f.studioId);
  assert.match(claro.error?.message ?? '', /solo se guarda cifrado/);
  const cif = await admin.from('studios').update({ sepa_iban: cifrarIbanEstudio(IBAN, f.studioId, cv), sepa_iban_ultimos4: '1332' }).eq('id', f.studioId);
  assert.equal(cif.error, null, cif.error?.message);
  // Fila ANTIGUA con el IBAN en claro (se simula saltando el trigger con la marca interna del recifrado): cambiar otra columna no falla.
  await sql.begin(async tx => { await tx`select set_config('tentare.recifrado_iban', 'on', true)`; await tx`update public.studios set sepa_iban = ${IBAN} where id = ${f.studioId}`; });
  const otra = await admin.from('studios').update({ sepa_titular: 'Titular Ficticio' }).eq('id', f.studioId);
  assert.equal(otra.error, null, 'un cambio de otra columna no debe fallar por tener un IBAN antiguo en claro');
  // Borrar el IBAN limpia el enmascarado.
  assert.equal((await admin.from('studios').update({ sepa_iban: null }).eq('id', f.studioId)).error, null);
  const [r] = await sql<{ u: string | null }[]>`select sepa_iban_ultimos4 as u from public.studios where id = ${f.studioId}`;
  assert.equal(r!.u, null);
});

test('recifrado real: mandato y cuenta del estudio pasan a la clave nueva SIN invalidar la evidencia ni anotar cambio de datos', async () => {
  const f = await crearStudioConPropietaria(admin);
  const socioId = await crearSocia(admin, f.studioId);
  const mandatoId = `man-${randomUUID()}`;
  const ins = await admin.from('mandatos_sepa').insert({
    id: mandatoId, studio_id: f.studioId, socio_id: socioId, iban: cifrarIban(IBAN, f.studioId, mandatoId, cv), iban_ultimos4: '1332',
    ref_mandato: `REF-${mandatoId}`.slice(0, 35), fecha_firma: '2026-01-15', estado: 'VIGENTE',
    evidencia_tipo: 'PAPEL_FIRMADO_ARCHIVADO', evidencia_referencia: 'Archivador de ensayo',
  });
  assert.equal(ins.error, null, ins.error?.message);
  await sql.begin(async tx => { await tx`select set_config('tentare.recifrado_iban', 'on', true)`; await tx`update public.studios set sepa_iban = ${IBAN} where id = ${f.studioId}`; }); // legado en claro
  const antes = (await sql<{ datos_version: number; evidencia_datos_version: number; n: string }[]>`
    select m.datos_version, m.evidencia_datos_version, (select count(*) from public.mandatos_sepa_historial h where h.mandato_id = m.id)::text as n from public.mandatos_sepa m where m.id = ${mandatoId}`)[0]!;

  const almacen = almacenSupabase(admin);
  const valor = async () => (await sql<{ i: string; s: string }[]>`select (select iban from public.mandatos_sepa where id = ${mandatoId}) as i, (select sepa_iban from public.studios where id = ${f.studioId}) as s`)[0]!;
  const v0 = await valor();
  const sim = await ejecutarRecifrado({ almacen, claves: rot, modo: 'SIMULACION', ejecucionId: `sim-${randomUUID()}` });
  assert.ok(sim.recifradas >= 1 && sim.cifradasLegado >= 1);
  assert.deepEqual(await valor(), v0, 'la simulación no escribió nada');

  const ej = `ej-${randomUUID()}`;
  const r = await ejecutarRecifrado({ almacen, claves: rot, modo: 'EJECUCION', ejecucionId: ej });
  assert.equal(r.completo, true); // los totales son GLOBALES (otras pruebas dejan filas con otras claves): aquí solo se mira lo de ESTE estudio
  const propias = await sql<{ resultado: string }[]>`select resultado from public.iban_recifrado_auditoria where ejecucion_id = ${ej} and studio_id = ${f.studioId}`;
  assert.equal(propias.length, 2); assert.ok(propias.every(x => x.resultado === 'RECIFRADO' || x.resultado === 'CIFRADO_LEGADO'), JSON.stringify(propias));
  const [m] = await sql<{ iban: string; datos_version: number; evidencia_datos_version: number; n: string }[]>`
    select iban, datos_version, evidencia_datos_version, (select count(*) from public.mandatos_sepa_historial h where h.mandato_id = ${mandatoId})::text as n from public.mandatos_sepa where id = ${mandatoId}`;
  assert.equal(descifrarIban(m!.iban, f.studioId, mandatoId, cn), IBAN, 'se descifra con la clave nueva SOLA');
  assert.deepEqual([m!.datos_version, m!.evidencia_datos_version, m!.n], [antes.datos_version, antes.evidencia_datos_version, antes.n], 'la evidencia del mandato sigue vigente y no hay evento de cambio de datos');
  const [s] = await sql<{ sepa_iban: string; u: string }[]>`select sepa_iban, sepa_iban_ultimos4 as u from public.studios where id = ${f.studioId}`;
  assert.equal(leerIbanEstudio(s!.sepa_iban, f.studioId, cn)?.iban, IBAN);
  assert.equal(s!.u, '1332');
  assert.ok((await sql`select 1 from public.iban_recifrado_auditoria where ejecucion_id = ${ej}`).length >= 2, 'queda auditoría de cada fila');
  assert.equal((await sql`select 1 from public.iban_recifrado_auditoria where ejecucion_id = ${ej} and (detalle ilike ${'%' + IBAN + '%'} or registro_id ilike ${'%' + IBAN + '%'})`).length, 0, 'la auditoría no lleva el IBAN');

  // Idempotente y verificable.
  const v1 = await valor();
  await ejecutarRecifrado({ almacen, claves: rot, modo: 'EJECUCION', ejecucionId: `ej-${randomUUID()}` });
  assert.deepEqual(await valor(), v1, 'repetir el recifrado no vuelve a tocar lo que ya está con la clave nueva');
  const estado = await verificarEstado({ almacen, claves: cn, copiasVerificadas: null });
  assert.equal(estado.claveAnteriorRetirable, false, 'sin atestiguar las copias no se retira');
});

test('auditoría bancaria: append-only y ninguna sesión de usuario la lee ni escribe', async () => {
  const f = await crearStudioConPropietaria(admin);
  const r = await admin.from('banco_accesos_auditoria').insert({ studio_id: f.studioId, user_id: f.authUserId, rol: 'PROPIETARIO', operacion: 'DESCIFRADO', objeto: 'MANDATO_SEPA', cantidad: 2, finalidad: 'ensayo', origen: 'test' });
  assert.equal(r.error, null, r.error?.message);
  assert.ok((await admin.from('banco_accesos_auditoria').insert({ studio_id: f.studioId, operacion: 'INVENTADA', objeto: 'MANDATO_SEPA', finalidad: 'x' })).error, 'operación fuera de lista');
  assert.ok((await admin.from('banco_accesos_auditoria').insert({ studio_id: f.studioId, operacion: 'LECTURA', objeto: 'MANDATO_SEPA', finalidad: '  ' })).error, 'finalidad obligatoria');
  await assert.rejects(sql`update public.banco_accesos_auditoria set cantidad = 9 where studio_id = ${f.studioId}`, /inmutable/);
  await assert.rejects(sql`delete from public.banco_accesos_auditoria where studio_id = ${f.studioId}`, /inmutable/);
  for (const t of ['banco_accesos_auditoria', 'iban_recifrado_auditoria']) {
    const lee = await f.comoPropietaria.from(t).select('*').limit(3);
    assert.ok(lee.error || (lee.data ?? []).length === 0, `${t}: la propietaria no lee`);
    const esc = await f.comoPropietaria.from(t).insert({ studio_id: f.studioId, operacion: 'LECTURA', objeto: 'MANDATO_SEPA', finalidad: 'x' } as never);
    assert.ok(esc.error, `${t}: la propietaria no escribe`);
  }
  const rpc = await f.comoPropietaria.rpc('iban_cambiar_cifrado', { p_tabla: 'studios', p_id: f.studioId, p_esperado: 'x', p_nuevo: 'enc:v1:y' });
  assert.ok(rpc.error, 'iban_cambiar_cifrado solo para service_role');
});
