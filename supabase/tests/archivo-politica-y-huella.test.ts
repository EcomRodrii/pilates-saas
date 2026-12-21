// ROOM 58 · migración 20261218190000: huella = SHA-256 del texto, política de conservación configurable (apagada por
// defecto) y auditoría del archivo. Datos ficticios; los plazos usados aquí son de ENSAYO, no una política aprobada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { clienteAdminLocal, crearStudioConPropietaria, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(async () => { await sql.end(); });
const rpc = async <T = unknown>(fn: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
};

test('una versión del acuerdo solo se publica si su huella es el SHA-256 de su texto', async () => {
  const texto = `*** ENSAYO ${randomUUID()} ***`;
  const hash = createHash('sha256').update(texto, 'utf8').digest('hex');
  const mala = await admin.from('dpa_versiones').insert({ hash: 'a'.repeat(64), version: `MALA-${hash.slice(0, 8)}`, texto, subencargados: [] });
  assert.match(mala.error?.message ?? '', /dpa_hash_es_sha256_del_texto/);
  const buena = await admin.from('dpa_versiones').insert({ hash, version: `BUENA-${hash.slice(0, 8)}`, texto, subencargados: [] });
  assert.equal(buena.error, null, buena.error?.message);
  // Con tildes y saltos de línea: el hash es del UTF-8 exacto.
  const t2 = `Cláusula ñ\r\n€ ${randomUUID()}`;
  const h2 = createHash('sha256').update(t2, 'utf8').digest('hex');
  assert.equal((await admin.from('dpa_versiones').insert({ hash: h2, version: `UTF8-${h2.slice(0, 8)}`, texto: t2, subencargados: [] })).error, null);
});

test('la auditoría registra configurar, fijar y suspender, y es inmutable; nadie con sesión de usuario la ve', async () => {
  const f = await crearStudioConPropietaria(admin);
  await rpc('archivo_configurar_politica', { p_tipo: 'MANDATO_SEPA', p_plazo_meses: 36, p_activa: false });
  await rpc('archivo_suspender_purga', { p_studio_id: f.studioId, p_suspender: false });
  const filas = await sql<{ accion: string }[]>`select accion from public.archivo_evidencia_auditoria order by id desc limit 5`;
  assert.ok(filas.some((x) => x.accion === 'CONFIGURAR_POLITICA') && filas.some((x) => x.accion === 'SUSPENDER_PURGA'));
  await rpc('archivo_configurar_politica', { p_tipo: 'MANDATO_SEPA', p_plazo_meses: null, p_activa: false });
  await assert.rejects(sql`update public.archivo_evidencia_auditoria set accion = 'X'`, /inmutable/);
  await assert.rejects(sql`delete from public.archivo_evidencia_auditoria`, /inmutable/);
  for (const tabla of ['archivo_evidencia_auditoria', 'archivo_politica_conservacion']) {
    const r = await f.comoPropietaria.from(tabla).select('*').limit(5);
    assert.ok(r.error || (r.data ?? []).length === 0, `${tabla}: la propietaria no la lee`);
  }
  for (const fn of ['archivo_configurar_politica', 'archivo_aplicar_politica']) {
    const r = await f.comoPropietaria.rpc(fn, fn === 'archivo_aplicar_politica' ? {} : { p_tipo: 'MANDATO_SEPA', p_plazo_meses: 1, p_activa: false });
    assert.ok(r.error, `${fn}: una sesión de usuario no puede ejecutarla`);
  }
});
