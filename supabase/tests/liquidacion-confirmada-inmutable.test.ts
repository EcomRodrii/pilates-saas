import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  clienteAdminLocal, crearInstructora, crearStudioConPropietaria, limpiarFixtures, sqlLocal,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();

test('liquidación: transiciones válidas; cierre, borrado y escrituras directas protegidas también para service_role', async () => {
  const estudio = await crearStudioConPropietaria(admin);
  const equipo = await crearInstructora(admin, estudio.studioId);
  const id = `liq-inmutable-${randomUUID()}`;
  try {
    const { error: alta } = await admin.from('liquidaciones_instructoras').insert({
      id, studio_id: estudio.studioId, instructor_id: equipo.instructorId,
      periodo_anio: 2026, periodo_mes: 11, base_eur: 100, estado: 'BORRADOR',
    });
    assert.ok(!alta, `no se pudo crear la liquidación de fixture: ${alta?.message}`);

    const creadaCerrada = await admin.from('liquidaciones_instructoras').insert({
      id: `${id}-cerrada`, studio_id: estudio.studioId, instructor_id: equipo.instructorId,
      periodo_anio: 2026, periodo_mes: 10, base_eur: 100, estado: 'PAGADA',
      confirmada_en: new Date().toISOString(), confirmada_por: estudio.authUserId,
      pagada_en: new Date().toISOString(), pagada_por: estudio.authUserId,
    });
    assert.match(creadaCerrada.error?.message ?? '', /debe crearse como BORRADOR/);

    const borrador = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .update({ base_eur: 125 }).eq('id', id);
    assert.ok(!borrador.error, `un borrador debe poder recalcularse: ${borrador.error?.message}`);
    const saltoEstado = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .update({ estado: 'PAGADA', pagada_en: new Date().toISOString(), pagada_por: estudio.authUserId })
      .eq('id', id);
    assert.match(saltoEstado.error?.message ?? '', /Transición de liquidación no permitida/);

    const confirmar = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .update({ estado: 'CONFIRMADA', confirmada_en: new Date().toISOString(), confirmada_por: estudio.authUserId })
      .eq('id', id).eq('estado', 'BORRADOR');
    assert.ok(!confirmar.error, `BORRADOR → CONFIRMADA debe permitirse: ${confirmar.error?.message}`);

    const editarConfirmada = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .update({ base_eur: 200, detalle: [{ motivo: 'alterado' }], confirmada_en: null, confirmada_por: null })
      .eq('id', id);
    assert.match(editarConfirmada.error?.message ?? '', /No se pueden modificar los datos/);
    const cambiarReferenciaConfirmada = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .update({ referencia_pago: 'inventada' }).eq('id', id);
    assert.match(cambiarReferenciaConfirmada.error?.message ?? '', /No se pueden modificar/);
    const borrarConfirmada = await estudio.comoPropietaria.from('liquidaciones_instructoras').delete().eq('id', id);
    assert.match(borrarConfirmada.error?.message ?? '', /No se puede borrar/);

    // El cliente service_role omite RLS, pero el trigger debe seguir aplicándose.
    const adminEditaConfirmada = await admin.from('liquidaciones_instructoras')
      .update({ base_eur: 999, referencia_pago: 'service-role' }).eq('id', id);
    assert.match(adminEditaConfirmada.error?.message ?? '', /No se pueden modificar/);
    const adminBorraConfirmada = await admin.from('liquidaciones_instructoras').delete().eq('id', id);
    assert.match(adminBorraConfirmada.error?.message ?? '', /No se puede borrar/);

    await assert.rejects(
      sql`update public.liquidaciones_instructoras set referencia_pago = 'sql-directo' where id = ${id}`,
      /No se pueden modificar/,
    );
    await assert.rejects(
      sql`delete from public.liquidaciones_instructoras where id = ${id}`,
      /No se puede borrar/,
    );

    // Lo que sí se escribe en una confirmada: la marca de revisión cuando se devuelve una penalización ya
    // repartida (lib/equipo/liquidacion-penalizacion-revertida.ts). Sin colar nada más en el mismo cambio.
    const marcarRevision = await admin.from('liquidaciones_instructoras')
      .update({ requiere_revision: true, revision_motivo: 'penalización reembolsada' })
      .eq('id', id).eq('estado', 'CONFIRMADA').select('id');
    assert.ok(!marcarRevision.error, `una confirmada debe poder marcarse para revisión: ${marcarRevision.error?.message}`);
    assert.equal(marcarRevision.data?.length, 1);
    const colarImporte = await admin.from('liquidaciones_instructoras')
      .update({ requiere_revision: true, revision_motivo: 'otra', base_eur: 1 }).eq('id', id);
    assert.match(colarImporte.error?.message ?? '', /No se pueden modificar los datos/);

    const marcarPagada = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .update({ estado: 'PAGADA', pagada_en: new Date().toISOString(), pagada_por: estudio.authUserId, referencia_pago: 'transferencia test' })
      .eq('id', id).eq('estado', 'CONFIRMADA');
    assert.ok(!marcarPagada.error, `CONFIRMADA → PAGADA debe permitirse: ${marcarPagada.error?.message}`);

    const editarPagada = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .update({ base_eur: 1 }).eq('id', id);
    assert.match(editarPagada.error?.message ?? '', /Una liquidación pagada es inmutable/);
    const alterarAuditoriaPagada = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .update({ pagada_por: equipo.authUserId, referencia_pago: 'cambiada' }).eq('id', id);
    assert.match(alterarAuditoriaPagada.error?.message ?? '', /Una liquidación pagada es inmutable/);
    const reabrir = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .update({ estado: 'BORRADOR' }).eq('id', id);
    assert.match(reabrir.error?.message ?? '', /Una liquidación pagada es inmutable/);
    const revisarPagada = await admin.from('liquidaciones_instructoras')
      .update({ revision_motivo: 'tarde' }).eq('id', id);
    assert.match(revisarPagada.error?.message ?? '', /Una liquidación pagada es inmutable/);
    const borrarPagada = await estudio.comoPropietaria.from('liquidaciones_instructoras').delete().eq('id', id);
    assert.match(borrarPagada.error?.message ?? '', /No se puede borrar/);

    const adminEditaPagada = await admin.from('liquidaciones_instructoras')
      .update({ periodo_mes: 1, pagada_en: null }).eq('id', id);
    assert.match(adminEditaPagada.error?.message ?? '', /Una liquidación pagada es inmutable/);
    const adminBorraPagada = await admin.from('liquidaciones_instructoras').delete().eq('id', id);
    assert.match(adminBorraPagada.error?.message ?? '', /No se puede borrar/);
    await assert.rejects(
      sql`delete from public.liquidaciones_instructoras where id = ${id}`,
      /No se puede borrar/,
    );

    const [directo] = await sql<{ estado: string; base_eur: string; referencia_pago: string }[]>`
      select estado, base_eur::text, referencia_pago from public.liquidaciones_instructoras where id = ${id}`;
    assert.deepEqual(directo, { estado: 'PAGADA', base_eur: '125.00', referencia_pago: 'transferencia test' });

    const borrarBorrador = await admin.from('liquidaciones_instructoras').insert({
      id: `${id}-borrador`, studio_id: estudio.studioId, instructor_id: equipo.instructorId,
      periodo_anio: 2026, periodo_mes: 9, base_eur: 50, estado: 'BORRADOR',
    });
    assert.ok(!borrarBorrador.error, borrarBorrador.error?.message);
    const borradoBorrador = await estudio.comoPropietaria.from('liquidaciones_instructoras')
      .delete().eq('id', `${id}-borrador`);
    assert.ok(!borradoBorrador.error, `se conserva el borrado de borradores: ${borradoBorrador.error?.message}`);
  } finally {
    // El test usa un Postgres efímero. Deshabilita triggers solo para retirar las
    // fixtures cerradas; nunca forma parte de una operación de producto.
    await sql`set session_replication_role = 'replica'`;
    await sql`delete from public.liquidaciones_instructoras where id like ${`${id}%`}`;
    await sql`set session_replication_role = 'origin'`;
    await limpiarFixtures(admin, [estudio]);
    await admin.auth.admin.deleteUser(equipo.authUserId).catch(() => {});
  }
});

test.after(async () => { await sql.end(); });
