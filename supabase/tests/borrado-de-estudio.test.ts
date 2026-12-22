// Borrar un estudio (migración 20261009173518), contra Postgres de verdad (job `calidad-rls`).
//
//  · el «review boost» (valoración y recompensa) NO bloquea el borrado y sobrevive como
//    histórico con `studio_id` a NULL (antes: 23503 por `review_boost_feedback_studio_id_fkey`);
//  · RED DE SEGURIDAD: ninguna FK nueva a `studios` puede quedarse en NO ACTION/RESTRICT sin
//    que alguien lo decida. Las que hoy bloquean están listadas abajo, cada una con su motivo.
//
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué este fichero vive en `supabase/tests/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(async () => { await sql.end(); });

/**
 * FK a `studios` que HOY bloquean el borrado (NO ACTION o RESTRICT), con el motivo.
 *
 *  · verifactu_*: RESTRICT a propósito. Son registros fiscales con obligación de conservación;
 *    un estudio con registros no se borra, se da de baja.
 *  · el resto: NO ACTION sin decidir (se crearon sin `ON DELETE`, y su otro padre —socios,
 *    suscripciones, salas, recibos— tampoco cascada). Bloquean si el estudio tiene filas en
 *    ellas. Cada una necesita una decisión de negocio (borrar con el estudio o conservar como
 *    histórico), igual que se hizo con el review boost. Al decidirla, se SACA de esta lista.
 */
const BLOQUEAN_A_PROPOSITO = [
  'verifactu_decisiones_anteriores', 'verifactu_envios', 'verifactu_estudios',
  'verifactu_registros', 'verifactu_representacion_eventos', 'verifactu_representaciones',
];
const BLOQUEAN_SIN_DECIDIR = [
  // dpa_aceptaciones (20261218120200): prueba de la aceptación del acuerdo de encargo, inmutable (ni UPDATE ni DELETE, ni en cascada).
  // Un estudio con una aceptación NO se puede borrar hasta que la asesoría legal decida cuánto se conserva y cómo se purga.
  'avisos_hueco', 'bloqueos_maquina', 'congelaciones', 'dpa_aceptaciones', 'mandatos_sepa', 'pagos_historicos',
  'penalizaciones', 'plazas_fijas', 'recuperaciones', 'socio_excepciones',
];

test('ninguna FK nueva a studios bloquea el borrado sin que se haya decidido', async () => {
  const filas = await sql<{ tabla: string; accion: string }[]>`
    select c.conrelid::regclass::text as tabla, c.confdeltype::text as accion
      from pg_constraint c
     where c.contype = 'f' and c.confrelid = 'public.studios'::regclass and c.confdeltype in ('a', 'r')
     order by 1`;
  const hoy = filas.map(f => f.tabla).sort();
  const esperado = [...BLOQUEAN_A_PROPOSITO, ...BLOQUEAN_SIN_DECIDIR].sort();
  assert.deepEqual(hoy, esperado,
    'Una FK a studios sin ON DELETE (o RESTRICT) bloquea el borrado del estudio. Ponle CASCADE (datos del estudio), SET NULL (histórico que debe sobrevivir) o, si de verdad es RESTRICT, añádela a la lista con su motivo.');
  const restrict = filas.filter(f => f.accion === 'r').map(f => f.tabla).sort();
  assert.deepEqual(restrict, [...BLOQUEAN_A_PROPOSITO].sort(), 'solo los registros fiscales son RESTRICT');
});

test('el review boost no bloquea borrar el estudio y se conserva como histórico', async () => {
  const s = await crearStudioConPropietaria(admin);
  const feedbackId = crypto.randomUUID();
  const recompensaId = crypto.randomUUID();
  try {
    const f = await admin.from('review_boost_feedback').insert({ id: feedbackId, studio_id: s.studioId, rating: 5, comentario: 'prueba de borrado' });
    assert.ok(!f.error, f.error?.message);
    const r = await admin.from('review_boost_recompensas').insert({ id: recompensaId, studio_id: s.studioId, feedback_id: feedbackId, stripe_coupon_id: 'coupon_test' });
    assert.ok(!r.error, r.error?.message);

    const borrado = await admin.from('studios').delete().eq('id', s.studioId);
    assert.ok(!borrado.error, `borrar el estudio falló: ${borrado.error?.message}`);

    const { count } = await admin.from('studios').select('id', { count: 'exact', head: true }).eq('id', s.studioId);
    assert.equal(count, 0, 'el estudio se borró');
    const fb = await admin.from('review_boost_feedback').select('studio_id, rating, comentario').eq('id', feedbackId).single();
    assert.deepEqual(fb.data, { studio_id: null, rating: 5, comentario: 'prueba de borrado' }, 'la valoración sigue, sin estudio');
    const rc = await admin.from('review_boost_recompensas').select('studio_id, feedback_id').eq('id', recompensaId).single();
    assert.deepEqual(rc.data, { studio_id: null, feedback_id: feedbackId }, 'la recompensa sigue, sin estudio');
  } finally {
    await admin.from('review_boost_recompensas').delete().eq('id', recompensaId);
    await admin.from('review_boost_feedback').delete().eq('id', feedbackId);
    await limpiarFixtures(admin, [s]);
  }
});

test('«una respuesta por estudio» sigue vigente aunque studio_id admita NULL, y los huérfanos no estorban', async () => {
  const s = await crearStudioConPropietaria(admin);
  const ids: string[] = [];
  try {
    const nuevo = () => { const id = crypto.randomUUID(); ids.push(id); return id; };
    const a = await admin.from('review_boost_feedback').insert({ id: nuevo(), studio_id: s.studioId, rating: 4 });
    assert.ok(!a.error, a.error?.message);
    const dup = await admin.from('review_boost_feedback').insert({ id: nuevo(), studio_id: s.studioId, rating: 2 });
    assert.equal(dup.error?.code, '23505', 'un estudio vivo no puede responder dos veces');
    // Varias huérfanas a la vez: NULL no choca con NULL en un UNIQUE.
    for (let i = 0; i < 2; i++) {
      const o = await admin.from('review_boost_feedback').insert({ id: nuevo(), studio_id: null, rating: 3 });
      assert.ok(!o.error, o.error?.message);
    }
  } finally {
    await admin.from('review_boost_feedback').delete().in('id', ids);
    await limpiarFixtures(admin, [s]);
  }
});

test('ROOM 58 · remesas y banco: son datos operativos, se van con el estudio, pero mientras exista nadie los borra ni los edita', async () => {
  const s = await crearStudioConPropietaria(admin);
  const remesaId = `rem-${crypto.randomUUID()}`;
  try {
    const r = await admin.from('remesas_sepa').insert({ id: remesaId, studio_id: s.studioId, mensaje_id: 'M-BORRADO', estado: 'GENERADA', n_recibos: 1, total_centimos: 5500 });
    assert.ok(!r.error, r.error?.message);
    const rr = await admin.from('remesas_sepa_recibos').insert({ remesa_id: remesaId, recibo_id: 'rec-x', studio_id: s.studioId, end_to_end_id: 'rec-x', importe_centimos: 5500 });
    assert.ok(!rr.error, rr.error?.message);
    const ev = await admin.from('remesas_sepa_eventos').insert({ remesa_id: remesaId, studio_id: s.studioId, estado: 'GENERADA', origen: 'sistema' });
    assert.ok(!ev.error, ev.error?.message);
    const ln = await admin.from('banco_lineas').insert({ studio_id: s.studioId, clave: 'k'.repeat(64), importacion_id: 'imp-x', tipo: 'camt.054', resultado: 'DEVUELTO' });
    assert.ok(!ln.error, ln.error?.message);
    const im = await admin.from('banco_importaciones').insert({ id: `imp-${crypto.randomUUID()}`, studio_id: s.studioId, tipo: 'camt.054', fichero_sha256: 'a'.repeat(64) });
    assert.ok(!im.error, im.error?.message);

    // Con el estudio vivo: inmutables (ni borrar ni editar por la puerta de servicio).
    assert.ok((await admin.from('remesas_sepa_eventos').delete().eq('remesa_id', remesaId)).error, 'no se borran eventos de un estudio vivo');
    assert.ok((await admin.from('banco_lineas').delete().eq('studio_id', s.studioId)).error, 'no se borran líneas del banco de un estudio vivo');
    assert.ok((await admin.from('remesas_sepa_recibos').update({ importe_centimos: 1 }).eq('remesa_id', remesaId)).error, 'no se editan los recibos de una remesa');

    // Eliminar el estudio: la cascada se lleva todo lo operativo (no hay FK que bloquee).
    const borrado = await admin.from('studios').delete().eq('id', s.studioId);
    assert.ok(!borrado.error, `borrar el estudio falló: ${borrado.error?.message}`);
    for (const t of ['remesas_sepa', 'remesas_sepa_recibos', 'remesas_sepa_eventos', 'banco_lineas', 'banco_importaciones']) {
      const { count } = await admin.from(t).select('*', { count: 'exact', head: true }).eq('studio_id', s.studioId);
      assert.equal(count, 0, `${t}: se fue con el estudio`);
    }
  } finally {
    await limpiarFixtures(admin, [s]);
  }
});

test('plantillas de acuerdos: una firma solo apunta a una plantilla de SU estudio, la plantilla con firmas no se borra, y borrar el estudio se lleva todo', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    const socia = await crearSocia(admin, a.studioId);
    const pa = await admin.from('plantillas_acuerdos').insert({ studio_id: a.studioId, nombre: 'Condiciones de Reformer', texto: 'Texto de prueba A', tipos_clase_ids: ['tc-prueba'] }).select('id, hash').single();
    assert.ok(!pa.error && pa.data, pa.error?.message);
    assert.match(pa.data.hash, /^[0-9a-f]{64}$/, 'el servidor fija el hash');
    const pb = await admin.from('plantillas_acuerdos').insert({ studio_id: b.studioId, nombre: 'Otra', texto: 'Texto de prueba B' }).select('id').single();
    assert.ok(!pb.error && pb.data, pb.error?.message);
    const ver = await admin.from('acuerdos_firma_versiones').select('hash').eq('studio_id', a.studioId).eq('hash', pa.data.hash);
    assert.equal(ver.data?.length, 1, 'la versión del texto queda guardada');

    const trazo = [[[10, 500], [200, 300], [400, 600], [700, 350]]];
    const firma = (plantillaId: string | null) => admin.from('firmas_acuerdos').insert({
      studio_id: a.studioId, socio_id: socia, texto_hash: pa.data.hash, plantilla_id: plantillaId, trazo,
    });
    // De otro estudio: la FK compuesta lo impide.
    assert.equal((await firma(pb.data.id)).error?.code, '23503', 'una plantilla de otro estudio no vale');
    assert.ok(!(await firma(pa.data.id)).error, 'una plantilla del estudio vale');
    assert.ok(!(await firma(null)).error, 'sin plantilla (el texto histórico) vale');

    // Con firmas ligadas, la plantilla no se borra.
    assert.equal((await admin.from('plantillas_acuerdos').delete().eq('id', pa.data.id)).error?.code, '23503');

    // Cambiar el texto conserva la versión anterior y crea la nueva.
    const nuevo = await admin.from('plantillas_acuerdos').update({ texto: 'Texto de prueba A v2' }).eq('id', pa.data.id).select('hash').single();
    assert.ok(!nuevo.error && nuevo.data && nuevo.data.hash !== pa.data.hash, nuevo.error?.message);
    const versiones = await admin.from('acuerdos_firma_versiones').select('hash').eq('studio_id', a.studioId);
    assert.equal(versiones.data?.length, 2, 'la versión vieja sigue y la nueva existe');

    // Borrar el estudio: sin error y sin restos.
    const borrado = await admin.from('studios').delete().eq('id', a.studioId);
    assert.ok(!borrado.error, `borrar el estudio falló: ${borrado.error?.message}`);
    for (const t of ['plantillas_acuerdos', 'firmas_acuerdos', 'acuerdos_firma_versiones']) {
      const { count } = await admin.from(t).select('*', { count: 'exact', head: true }).eq('studio_id', a.studioId);
      assert.equal(count, 0, `${t}: se fue con el estudio`);
    }
  } finally {
    await limpiarFixtures(admin, [a, b]);
  }
});

test('firmas de acuerdos: por defecto son de la app; las de recepción exigen quién las registró', async () => {
  const a = await crearStudioConPropietaria(admin);
  try {
    const socia = await crearSocia(admin, a.studioId);
    const p = await admin.from('plantillas_acuerdos').insert({ studio_id: a.studioId, nombre: 'Normas', texto: 'Texto de prueba origen' }).select('id, hash').single();
    assert.ok(!p.error && p.data, p.error?.message);
    const trazo = [[[10, 500], [200, 300], [400, 600], [700, 350]]];
    const base = { studio_id: a.studioId, socio_id: socia, texto_hash: p.data.hash, plantilla_id: p.data.id, trazo };

    const app = await admin.from('firmas_acuerdos').insert(base).select('origen, registrada_por').single();
    assert.ok(!app.error && app.data, app.error?.message);
    assert.equal(app.data.origen, 'app');
    assert.equal(app.data.registrada_por, null);

    // Recepción sin quién la registró, o la app con alguien registrado, o un origen inventado: no.
    assert.equal((await admin.from('firmas_acuerdos').insert({ ...base, origen: 'recepcion' })).error?.code, '23514');
    assert.equal((await admin.from('firmas_acuerdos').insert({ ...base, origen: 'app', registrada_por: a.authUserId })).error?.code, '23514');
    assert.equal((await admin.from('firmas_acuerdos').insert({ ...base, origen: 'otra', registrada_por: a.authUserId })).error?.code, '23514');

    const rec = await admin.from('firmas_acuerdos').insert({ ...base, origen: 'recepcion', registrada_por: a.authUserId }).select('origen').single();
    assert.ok(!rec.error && rec.data, rec.error?.message);
    assert.equal(rec.data.origen, 'recepcion');
  } finally {
    await limpiarFixtures(admin, [a]);
  }
});
