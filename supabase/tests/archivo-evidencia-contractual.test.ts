// ROOM 58 · Archivo independiente de evidencia contractual (migración 20261218150000), contra Postgres de verdad.
// ENSAYO TÉCNICO con datos ficticios: comprueba el MECANISMO (archivar, cerrar acceso, retención, suspensión de
// purga). NO fija ni activa ningún plazo de conservación: los de abajo son fechas de ensayo pasadas a las funciones
// como parámetro, no una política. Los plazos reales, los contratos de proveedores y el texto del acuerdo siguen
// pendientes de validación jurídica.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(async () => { await sql.end(); });

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}
const rpcFalla = async (fn: string, args: Record<string, unknown>) => (await admin.rpc(fn, args)).error?.message ?? null;

/** Estudio ficticio con aceptación del acuerdo (texto de ensayo) y un mandato SEPA con evidencia. */
async function estudioConEvidencia() {
  const f = await crearStudioConPropietaria(admin);
  const socioId = await crearSocia(admin, f.studioId);
  const texto = `*** TEXTO DE ENSAYO SIN VALOR JURÍDICO ${randomUUID()} ***`;
  const hash = createHash('sha256').update(texto, 'utf8').digest('hex');
  let r = await admin.from('dpa_versiones').insert({ hash, version: `ENSAYO-ARCHIVO-${hash.slice(0, 8)}`, texto, subencargados: [{ proveedor: 'ficticio' }] });
  assert.equal(r.error, null, r.error?.message);
  const aceptacionId = `dpa-${randomUUID()}`;
  r = await admin.from('dpa_aceptaciones').insert({
    id: aceptacionId, studio_id: f.studioId, version_hash: hash, firmante_user_id: f.authUserId,
    firmante_nombre: 'Persona Ficticia', firmante_cargo: 'Administradora',
    estudio_identidad: { razonSocial: 'Estudio Ficticio SL', nif: 'B00000000', domicilio: 'Calle Inventada 1' },
    ip_huella: 'huella-ficticia', user_agent: 'AgenteDeEnsayo/1.0',
    declaracion_representacion: 'Declaro (ensayo)', nivel_autenticacion: 'aal2', email_firmante: 'firmante@ensayo.invalid', email_verificado: true,
  });
  assert.equal(r.error, null, r.error?.message);
  const mandatoId = `man-${randomUUID()}`;
  r = await admin.from('mandatos_sepa').insert({
    id: mandatoId, studio_id: f.studioId, socio_id: socioId, iban: 'enc:v1:CIFRADO-FICTICIO-NO-ES-UN-IBAN', iban_ultimos4: '1234',
    ref_mandato: `REF-${mandatoId}`.slice(0, 35), fecha_firma: '2026-01-15', estado: 'VIGENTE',
    evidencia_tipo: 'PAPEL_FIRMADO_ARCHIVADO', evidencia_referencia: 'Archivador de ensayo, caja 1',
  });
  assert.equal(r.error, null, r.error?.message);
  return { f, socioId, hash, aceptacionId, mandatoId };
}
const cerrar = async (studioId: string) => {
  const r = await admin.from('studios').update({ subscription_status: 'canceled' }).eq('id', studioId).select('contrato_terminado_en').single();
  assert.equal(r.error, null, r.error?.message);
  assert.ok(r.data?.contrato_terminado_en, 'el estudio quedó con el contrato terminado');
};
const filasArchivo = (studioId: string) => sql<{ id: string; tipo: string; contenido: Record<string, unknown>; huella_sha256: string; retener_hasta: Date | null; purga_suspendida: boolean }[]>`
  select id, tipo, contenido, huella_sha256, retener_hasta, purga_suspendida from public.archivo_evidencia_contractual where studio_id = ${studioId} order by tipo`;

test('no se archiva ni se cierra el acceso de un estudio vivo', async () => {
  const { f } = await estudioConEvidencia();
  assert.match(await rpcFalla('archivar_evidencia_estudio', { p_studio_id: f.studioId, p_ejecutar: true }) ?? '', /no tiene el contrato terminado/);
  assert.match(await rpcFalla('cerrar_acceso_estudio', { p_studio_id: f.studioId, p_ejecutar: true }) ?? '', /no tiene el contrato terminado/);
  assert.equal((await filasArchivo(f.studioId)).length, 0);
});

test('archivar: informe sin escribir, copia mínima con huella, idempotente, y sin lo no imprescindible', async () => {
  const { f, aceptacionId, mandatoId, hash } = await estudioConEvidencia();
  await cerrar(f.studioId);
  const informe = await rpc<{ modo: string; dpa: { por_archivar: number }; mandatos: { por_archivar: number } }>('archivar_evidencia_estudio', { p_studio_id: f.studioId });
  assert.deepEqual([informe.modo, informe.dpa.por_archivar, informe.mandatos.por_archivar], ['informe', 1, 1]);
  assert.equal((await filasArchivo(f.studioId)).length, 0, 'el informe no escribe');

  await rpc('archivar_evidencia_estudio', { p_studio_id: f.studioId, p_ejecutar: true });
  await rpc('archivar_evidencia_estudio', { p_studio_id: f.studioId, p_ejecutar: true });   // idempotente
  const filas = await filasArchivo(f.studioId);
  assert.equal(filas.length, 2, 'una fila por evidencia, sin duplicar al repetir');
  const dpa = filas.find(x => x.tipo === 'DPA_ACEPTACION')!, man = filas.find(x => x.tipo === 'MANDATO_SEPA')!;
  assert.equal(dpa.contenido.aceptacion_id, aceptacionId);
  assert.equal(dpa.contenido.version_hash, hash);
  assert.equal(dpa.contenido.nivel_autenticacion, 'aal2');
  assert.equal(dpa.contenido.firmante_nombre, 'Persona Ficticia');
  assert.equal(man.contenido.mandato_id, mandatoId);
  assert.equal(man.contenido.iban_ultimos4, '1234');
  // Solo lo imprescindible: ni user-agent ni IBAN (ni cifrado).
  assert.ok(!('user_agent' in dpa.contenido), 'el user-agent no se archiva');
  assert.ok(!('iban' in man.contenido), 'el IBAN no se archiva');
  assert.ok(!JSON.stringify(filas).includes('CIFRADO-FICTICIO'), 'ni rastro del IBAN cifrado');
  assert.ok(!JSON.stringify(filas).includes('AgenteDeEnsayo'), 'ni rastro del user-agent');
  assert.ok(Array.isArray(man.contenido.historial) && (man.contenido.historial as unknown[]).length >= 1, 'el historial del mandato viaja con él');
  // Integridad: la huella es la de su contenido.
  const [{ ok }] = await sql<{ ok: boolean }[]>`
    select bool_and(huella_sha256 = encode(sha256(convert_to(contenido::text, 'UTF8')), 'hex')) as ok
      from public.archivo_evidencia_contractual where studio_id = ${f.studioId}`;
  assert.equal(ok, true, 'huella SHA-256 coherente con el contenido');
  // El original no se ha tocado y el texto exacto del acuerdo sigue reconstruible por su hash.
  const orig = await admin.from('dpa_aceptaciones').select('id').eq('studio_id', f.studioId);
  assert.equal(orig.data?.length, 1);
  const v = await admin.from('dpa_versiones').select('hash, texto').eq('hash', hash).single();
  assert.equal(createHash('sha256').update(v.data!.texto, 'utf8').digest('hex'), hash);
});

test('el archivo es inmutable fuera de sus funciones y ninguna sesión de usuario lo ve', async () => {
  const { f } = await estudioConEvidencia();
  await cerrar(f.studioId);
  await rpc('archivar_evidencia_estudio', { p_studio_id: f.studioId, p_ejecutar: true });
  const [fila] = await filasArchivo(f.studioId);
  // Ni siquiera con service_role: el contenido no se edita ni se borra a mano.
  const upd = await admin.from('archivo_evidencia_contractual').update({ contenido: { falsificado: true } }).eq('id', fila!.id);
  assert.match(upd.error?.message ?? '', /inmutable/);
  const upd2 = await admin.from('archivo_evidencia_contractual').update({ retener_hasta: new Date(Date.now() + 1e10).toISOString() }).eq('id', fila!.id);
  assert.match(upd2.error?.message ?? '', /inmutable|retención/, 'la retención solo cambia con su función');
  const del = await admin.from('archivo_evidencia_contractual').delete().eq('id', fila!.id);
  assert.match(del.error?.message ?? '', /archivo_purgar_vencidas/);
  assert.equal((await filasArchivo(f.studioId)).length, 2);
  // La propietaria (sesión de usuario) no ve nada del archivo ni puede escribir.
  const lee = await f.comoPropietaria.from('archivo_evidencia_contractual').select('id');
  assert.ok(lee.error || (lee.data ?? []).length === 0, 'la propietaria no lee el archivo');
  const escribe = await f.comoPropietaria.from('archivo_evidencia_contractual').delete().eq('id', fila!.id);
  assert.ok(escribe.error || (escribe.data ?? []).length === 0);
  // Y no puede llamar a las funciones de custodia.
  for (const [fn, args] of [
    ['archivar_evidencia_estudio', { p_studio_id: f.studioId, p_ejecutar: true }],
    ['cerrar_acceso_estudio', { p_studio_id: f.studioId, p_ejecutar: true }],
    ['archivo_fijar_retencion', { p_studio_id: f.studioId, p_retener_hasta: null }],
    ['archivo_suspender_purga', { p_studio_id: f.studioId, p_suspender: false }],
    ['archivo_purgar_vencidas', { p_ejecutar: true }],
  ] as const) {
    const r = await f.comoPropietaria.rpc(fn, args);
    assert.ok(r.error, `${fn} no es ejecutable por una sesión de usuario`);
  }
});

test('cierre: no se cierra el acceso sin el justificante archivado; al cerrar, el estudio ya no entra y el justificante sigue', async () => {
  const { f, aceptacionId } = await estudioConEvidencia();
  await cerrar(f.studioId);
  // Antes de cerrar, la propietaria lee su propia aceptación.
  const antes = await f.comoPropietaria.from('dpa_aceptaciones').select('id').eq('studio_id', f.studioId);
  assert.equal(antes.data?.length, 1, 'con el estudio abierto, la propietaria ve su aceptación');

  assert.match(await rpcFalla('cerrar_acceso_estudio', { p_studio_id: f.studioId, p_ejecutar: true }) ?? '', /faltan 2 evidencia/);
  const intacto = await admin.from('studios').select('owner_auth_user_id').eq('id', f.studioId).single();
  assert.equal(intacto.data?.owner_auth_user_id, f.authUserId, 'sin archivo no se corta nada');

  await rpc('archivar_evidencia_estudio', { p_studio_id: f.studioId, p_ejecutar: true });
  const informe = await rpc<{ modo: string; propietaria_con_acceso: boolean }>('cerrar_acceso_estudio', { p_studio_id: f.studioId });
  assert.deepEqual([informe.modo, informe.propietaria_con_acceso], ['informe', true]);
  assert.equal((await admin.from('studios').select('owner_auth_user_id').eq('id', f.studioId).single()).data?.owner_auth_user_id, f.authUserId, 'el informe no corta nada');

  await rpc('cerrar_acceso_estudio', { p_studio_id: f.studioId, p_ejecutar: true });
  const cerrado = await admin.from('studios').select('owner_auth_user_id, contrato_terminado_en').eq('id', f.studioId).single();
  assert.equal(cerrado.data?.owner_auth_user_id, null, 'nadie es ya propietaria del estudio cerrado');
  assert.ok(cerrado.data?.contrato_terminado_en, 'sigue constando el cierre');

  // La misma sesión de la antigua propietaria: ni el estudio, ni su aceptación, ni el mandato, ni el archivo.
  const [ctx] = await f.comoPropietaria.rpc('current_studio_id').then(r => [r.data as string | null]);
  assert.equal(ctx, null, 'current_studio_id() ya no resuelve el estudio cerrado');
  for (const tabla of ['studios', 'dpa_aceptaciones', 'mandatos_sepa', 'archivo_evidencia_contractual'] as const) {
    const r = await f.comoPropietaria.from(tabla).select('*').limit(5);
    assert.ok(r.error || (r.data ?? []).length === 0, `la antigua propietaria no ve ${tabla}`);
  }
  // El justificante necesario sigue: original y archivo.
  assert.equal((await admin.from('dpa_aceptaciones').select('id').eq('id', aceptacionId)).data?.length, 1);
  assert.equal((await filasArchivo(f.studioId)).length, 2);
  // Repetir el cierre es inocuo.
  await rpc('cerrar_acceso_estudio', { p_studio_id: f.studioId, p_ejecutar: true });
});

test('retención y suspensión de purga, probadas SIN ningún plazo aprobado: sin fecha nada se purga; con fecha de ensayo, la suspensión lo impide', async () => {
  const a = await estudioConEvidencia(), b = await estudioConEvidencia();
  for (const e of [a, b]) { await cerrar(e.f.studioId); await rpc('archivar_evidencia_estudio', { p_studio_id: e.f.studioId, p_ejecutar: true }); }

  // Por defecto NO hay plazo: ninguna fila lo tiene y, aunque «pasen mil años», no se purga nada de estos estudios.
  for (const e of [a, b]) for (const x of await filasArchivo(e.f.studioId)) assert.equal(x.retener_hasta, null);
  const lejano = new Date('9999-01-01T00:00:00Z').toISOString();
  const sinPlazo = await rpc<{ a_purgar: number; purgadas: number; sin_plazo_no_se_purgan: number }>('archivo_purgar_vencidas', { p_ahora: lejano, p_ejecutar: true });
  assert.equal(sinPlazo.purgadas, 0, 'sin plazo aprobado no se purga nada, ni con la fecha más lejana');
  assert.ok(sinPlazo.sin_plazo_no_se_purgan >= 4);
  assert.equal((await filasArchivo(a.f.studioId)).length + (await filasArchivo(b.f.studioId)).length, 4);

  // Plazo DE ENSAYO (fecha arbitraria pasada como parámetro; no es una política) sobre los dos estudios.
  const plazoEnsayo = new Date(Date.now() + 86_400_000 * 3650).toISOString();
  assert.equal(await rpc<number>('archivo_fijar_retencion', { p_studio_id: a.f.studioId, p_retener_hasta: plazoEnsayo }), 2);
  assert.equal(await rpc<number>('archivo_fijar_retencion', { p_studio_id: b.f.studioId, p_retener_hasta: plazoEnsayo }), 2);
  // Una fecha anterior al archivado no tiene sentido.
  assert.ok(await rpcFalla('archivo_fijar_retencion', { p_studio_id: a.f.studioId, p_retener_hasta: '2000-01-01T00:00:00Z' }));

  // Antes de vencer: nada. Suspender sin motivo: se rechaza. Suspender el estudio B (responsabilidades).
  const antes = await rpc<{ a_purgar: number; plazo_no_vencido: number }>('archivo_purgar_vencidas', { p_ahora: new Date().toISOString(), p_ejecutar: true });
  assert.equal(antes.a_purgar, 0);
  assert.match(await rpcFalla('archivo_suspender_purga', { p_studio_id: b.f.studioId, p_suspender: true }) ?? '', /motivo/);
  assert.equal(await rpc<number>('archivo_suspender_purga', { p_studio_id: b.f.studioId, p_suspender: true, p_motivo: 'Responsabilidad pendiente (ensayo)' }), 2);

  // Con el plazo ya vencido: se purga A, y B se conserva por estar suspendida; el informe no borra.
  const tarde = new Date(Date.now() + 86_400_000 * 3651).toISOString();
  const informe = await rpc<{ modo: string; a_purgar: number; vencidas_suspendidas_no_se_purgan: number }>('archivo_purgar_vencidas', { p_ahora: tarde });
  assert.deepEqual([informe.modo, informe.a_purgar, informe.vencidas_suspendidas_no_se_purgan], ['informe', 2, 2]);
  assert.equal((await filasArchivo(a.f.studioId)).length, 2, 'el informe no borra');
  const ejecutada = await rpc<{ purgadas: number }>('archivo_purgar_vencidas', { p_ahora: tarde, p_ejecutar: true });
  assert.equal(ejecutada.purgadas, 2);
  assert.equal((await filasArchivo(a.f.studioId)).length, 0, 'A vencido y sin suspensión: purgado');
  assert.equal((await filasArchivo(b.f.studioId)).length, 2, 'B vencido pero suspendido: se conserva');

  // Levantada la suspensión, ya se puede purgar.
  await rpc('archivo_suspender_purga', { p_studio_id: b.f.studioId, p_suspender: false });
  const [fb] = await filasArchivo(b.f.studioId);
  assert.equal(fb!.purga_suspendida, false);
  assert.equal((await rpc<{ purgadas: number }>('archivo_purgar_vencidas', { p_ahora: tarde, p_ejecutar: true })).purgadas, 2);
  assert.equal((await filasArchivo(b.f.studioId)).length, 0);
  // Las evidencias originales no las toca la purga del archivo.
  assert.equal((await admin.from('dpa_aceptaciones').select('id').eq('studio_id', a.f.studioId)).data?.length, 1);
});

// Va en ESTE fichero (y el último) porque la política actúa sobre TODO el archivo: en otro fichero, en paralelo,
// rellenaría plazos a las filas de los demás ensayos. Plazos de ENSAYO, no una política aprobada.
test('política de conservación configurable: nace apagada y solo rellena filas sin plazo, sin acortar las que ya lo tienen', async () => {
  const pol = await sql<{ tipo: string; plazo_meses: number | null; activa: boolean }[]>`select tipo, plazo_meses, activa from public.archivo_politica_conservacion order by tipo`;
  assert.deepEqual(pol.map((p) => [p.tipo, p.plazo_meses, p.activa]), [['DPA_ACEPTACION', null, false], ['MANDATO_SEPA', null, false]]);
  assert.ok((await admin.rpc('archivo_configurar_politica', { p_tipo: 'DPA_ACEPTACION', p_plazo_meses: null, p_activa: true })).error, 'activa sin plazo: no');
  assert.ok((await admin.rpc('archivo_configurar_politica', { p_tipo: 'OTRO', p_plazo_meses: 12, p_activa: false })).error);

  const f = await crearStudioConPropietaria(admin);
  const contenido = { ensayo: true };
  const huella = createHash('sha256').update(JSON.stringify(contenido)).digest('hex');
  const inserta = async (o: string) => {
    const r = await admin.from('archivo_evidencia_contractual').insert({ id: `DPA_ACEPTACION:${o}`, studio_id: f.studioId, tipo: 'DPA_ACEPTACION', origen_id: o, contenido, huella_sha256: huella });
    assert.equal(r.error, null, r.error?.message);
  };
  const conPlazo = `ENS-${randomUUID()}`, sinPlazo = `ENS-${randomUUID()}`;
  await inserta(conPlazo);
  const lejano = new Date(Date.now() + 86_400_000 * 9000).toISOString();
  assert.equal(await rpc<number>('archivo_fijar_retencion', { p_studio_id: f.studioId, p_retener_hasta: lejano }), 1);
  await inserta(sinPlazo);

  assert.equal((await rpc<{ a_fijar: number }>('archivo_aplicar_politica', { p_ejecutar: true })).a_fijar, 0, 'apagada: no hace nada');
  const nulos = await sql`select 1 from public.archivo_evidencia_contractual where origen_id = ${sinPlazo} and retener_hasta is null`;
  assert.equal(nulos.length, 1);

  // La política es GLOBAL: se anotan las filas sin plazo para devolverlas a su estado al terminar (el test debe poder repetirse).
  const sinPlazoAntes = (await sql<{ id: string }[]>`select id from public.archivo_evidencia_contractual where retener_hasta is null`).map((x) => x.id);
  await rpc('archivo_configurar_politica', { p_tipo: 'DPA_ACEPTACION', p_plazo_meses: 60, p_activa: true });
  const informe = await rpc<{ modo: string; a_fijar: number }>('archivo_aplicar_politica');
  assert.equal(informe.modo, 'informe');
  assert.ok(informe.a_fijar >= 1);
  assert.equal((await sql`select 1 from public.archivo_evidencia_contractual where origen_id = ${sinPlazo} and retener_hasta is null`).length, 1, 'el informe no escribe');
  await rpc('archivo_aplicar_politica', { p_ejecutar: true });
  const filas = await sql<{ origen_id: string; retener_hasta: Date; archivado_en: Date }[]>`
    select origen_id, retener_hasta, archivado_en from public.archivo_evidencia_contractual where studio_id = ${f.studioId} order by origen_id`;
  const nueva = filas.find((x) => x.origen_id === sinPlazo)!, vieja = filas.find((x) => x.origen_id === conPlazo)!;
  const meses = (nueva.retener_hasta.getUTCFullYear() - nueva.archivado_en.getUTCFullYear()) * 12 + nueva.retener_hasta.getUTCMonth() - nueva.archivado_en.getUTCMonth();
  assert.equal(meses, 60);
  assert.equal(vieja.retener_hasta.toISOString(), lejano, 'no toca un plazo ya fijado');
  await rpc('archivo_configurar_politica', { p_tipo: 'DPA_ACEPTACION', p_plazo_meses: null, p_activa: false });
  await sql.begin(async (tx) => {
    await tx`select set_config('tentare.archivo_gestion', 'on', true)`;
    await tx`update public.archivo_evidencia_contractual set retener_hasta = null where id = any(${sinPlazoAntes})`;
    await tx`update public.archivo_evidencia_contractual set retener_hasta = null where studio_id = ${f.studioId}`;
  });
});
