// Asistencia segura (Fase 0 de Tentare Manager, migración 20261221130000), contra la base de datos LOCAL real.
//
// Lo que se demuestra aquí, con los triggers de verdad:
//   1. Un no-show que marca el SISTEMA (el barrido nocturno) no abre penalización si el estudio no lo pide.
//   2. Uno que marca una PERSONA con su sesión sí la abre (como siempre) y queda en el libro de auditoría.
//   3. Quitar un no-show deja NO_SHOW_QUITADO: el barrido (con su filtro) ya no lo vuelve a marcar.
//   4. Quitar una asistencia deja ASISTENCIA_QUITADA: el check-in automático no la vuelve a dar, pero el barrido sí
//      la cierra como «sin comprobar» (no se queda CONFIRMADA para siempre).
//   5. Nadie puede escribir la marca de corrección a mano (el equipo tiene UPDATE sobre reservas).
//   6. Una penalización ya cobrada no se toca al quitar el no-show, y la propietaria la puede leer para el aviso.
//   7. Con `penalizar_no_show_automatico` encendido, el no-show del sistema penaliza, pero nunca en una clase sin lista.
//   8. La propietaria puede cambiar el ajuste desde su sesión; la función del trigger sigue cerrada a anon/authenticated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, crearSesion, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(async () => { await sql.end(); });

/** Mismo filtro que `FILTRO_BARRIBLE_POR_NO_SHOW` en lib/db/supabase-data-admin.ts. */
const BARRIBLE = 'asistencia_correccion.is.null,asistencia_correccion.eq.ASISTENCIA_QUITADA';

async function reservaConfirmada(studioId: string, sesionId: string): Promise<string> {
  const socioId = await crearSocia(admin, studioId);
  const id = `res-asis-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const { error } = await admin.from('reservas').insert({ id, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado: 'CONFIRMADA' });
  assert.ok(!error, `no se pudo crear la reserva de fixture: ${error?.message}`);
  return id;
}

/** El UPDATE del barrido nocturno (`barrerNoShows`), con los mismos filtros. */
async function barrer(reservaId: string): Promise<number> {
  const { data, error } = await admin.from('reservas')
    .update({ estado: 'NO_ASISTIO', asistencia_origen: 'SISTEMA' })
    .eq('id', reservaId).eq('estado', 'CONFIRMADA').or(BARRIBLE)
    .select('id');
  assert.ok(!error, error?.message);
  return data?.length ?? 0;
}

/** El UPDATE del check-in automático (`checkinPublico` con origen SISTEMA), con los mismos filtros. */
async function checkinAutomatico(reservaId: string): Promise<number> {
  const { data, error } = await admin.from('reservas')
    .update({ estado: 'ASISTIDA', check_in_en: new Date().toISOString(), asistencia_origen: 'SISTEMA' })
    .eq('id', reservaId).eq('estado', 'CONFIRMADA').is('asistencia_correccion', null)
    .select('id');
  assert.ok(!error, error?.message);
  return data?.length ?? 0;
}

async function penalizacion(reservaId: string): Promise<{ estado: string } | null> {
  const { data } = await admin.from('penalizaciones').select('estado').eq('reserva_id', reservaId).eq('tipo', 'NO_SHOW').maybeSingle();
  return data as { estado: string } | null;
}

async function reserva(reservaId: string) {
  const { data } = await admin.from('reservas').select('estado, asistencia_origen, asistencia_correccion').eq('id', reservaId).single();
  return data as { estado: string; asistencia_origen: string | null; asistencia_correccion: string | null };
}

test('asistencia segura: el sistema no penaliza por defecto, la persona sí, y su corrección no se pisa', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { error: eStudio } = await admin.from('studios').update({ penalizacion_importe_eur: 10 }).eq('id', studio.studioId);
    assert.ok(!eStudio, eStudio?.message);
    const sesionId = await crearSesion(admin, studio.studioId);
    const [rSistema, rPersona, rAjuste, rDeshecha] = [
      await reservaConfirmada(studio.studioId, sesionId),
      await reservaConfirmada(studio.studioId, sesionId),
      await reservaConfirmada(studio.studioId, sesionId),
      await reservaConfirmada(studio.studioId, sesionId),
    ];

    // 1) Barrido: no-show del sistema, sin penalización ni marca de corrección.
    assert.equal(await barrer(rSistema), 1);
    assert.equal(await penalizacion(rSistema), null, 'un no-show del sistema no debe abrir penalización por defecto');
    const trasBarrido = await reserva(rSistema);
    assert.equal(trasBarrido.asistencia_origen, 'SISTEMA');
    assert.equal(trasBarrido.asistencia_correccion, null);

    // 2) La propietaria marca un no-show con su sesión: penaliza y queda en el libro.
    const { data: marcadas, error: eMarca } = await studio.comoPropietaria.from('reservas')
      .update({ estado: 'NO_ASISTIO', check_in_en: null }).eq('id', rPersona).eq('estado', 'CONFIRMADA').select('id');
    assert.ok(!eMarca, eMarca?.message);
    assert.equal(marcadas?.length, 1);
    assert.equal((await penalizacion(rPersona))?.estado, 'DETECTADA');
    assert.equal((await reserva(rPersona)).asistencia_origen, 'PERSONA');
    const { data: libro } = await admin.from('auditoria_estudio').select('actor_rol, tabla, contexto, despues')
      .eq('studio_id', studio.studioId).eq('fila_id', rPersona);
    assert.equal(libro?.length, 1, 'marcar un no-show debe quedar en el libro');
    assert.equal(libro?.[0]?.actor_rol, 'PROPIETARIO');
    assert.equal((libro?.[0]?.contexto as Record<string, unknown>)?.sesion_id, sesionId);
    assert.equal((libro?.[0]?.despues as Record<string, unknown>)?.estado, 'NO_ASISTIO');

    // 3) La propietaria quita el no-show del sistema: NO_SHOW_QUITADO, en el libro, y ningún automático la vuelve a tocar.
    const { error: eRevertir } = await studio.comoPropietaria.from('reservas')
      .update({ estado: 'CONFIRMADA', check_in_en: null }).eq('id', rSistema).eq('estado', 'NO_ASISTIO');
    assert.ok(!eRevertir, eRevertir?.message);
    const trasRevertir = await reserva(rSistema);
    assert.equal(trasRevertir.estado, 'CONFIRMADA');
    assert.equal(trasRevertir.asistencia_correccion, 'NO_SHOW_QUITADO');
    assert.equal(await barrer(rSistema), 0, 'el barrido pisó un no-show quitado por una persona');
    assert.equal(await checkinAutomatico(rSistema), 0, 'el check-in automático pisó una corrección de una persona');
    const { data: libroRev } = await admin.from('auditoria_estudio').select('antes')
      .eq('studio_id', studio.studioId).eq('fila_id', rSistema);
    assert.equal((libroRev?.[0]?.antes as Record<string, unknown>)?.asistencia_origen, 'SISTEMA', 'el libro debe decir que lo había marcado el sistema');

    // 4) La propietaria quita una asistencia: ASISTENCIA_QUITADA; el check-in automático no se la devuelve, el barrido
    //    sí la cierra como «sin comprobar» (y al cambiar de estado la marca se limpia).
    const { error: eCheckin } = await studio.comoPropietaria.from('reservas')
      .update({ estado: 'ASISTIDA', check_in_en: new Date().toISOString() }).eq('id', rDeshecha).eq('estado', 'CONFIRMADA');
    assert.ok(!eCheckin, eCheckin?.message);
    const { error: eDeshacer } = await studio.comoPropietaria.from('reservas')
      .update({ estado: 'CONFIRMADA', check_in_en: null }).eq('id', rDeshecha).eq('estado', 'ASISTIDA');
    assert.ok(!eDeshacer, eDeshacer?.message);
    assert.equal((await reserva(rDeshecha)).asistencia_correccion, 'ASISTENCIA_QUITADA');
    assert.equal(await checkinAutomatico(rDeshecha), 0, 'el check-in automático devolvió una asistencia que una persona quitó');
    assert.equal(await barrer(rDeshecha), 1, 'una asistencia quitada no puede quedarse CONFIRMADA para siempre');
    const trasCerrar = await reserva(rDeshecha);
    assert.deepEqual(trasCerrar, { estado: 'NO_ASISTIO', asistencia_origen: 'SISTEMA', asistencia_correccion: null });
    assert.equal(await penalizacion(rDeshecha), null, 'el cierre «sin comprobar» no se cobra por defecto');

    // 5) Nadie escribe la marca a mano: ni borrarla para que el barrido vuelva a pasar, ni inventarla.
    const { error: eBorrar } = await studio.comoPropietaria.from('reservas')
      .update({ asistencia_correccion: null }).eq('id', rSistema);
    assert.ok(!eBorrar, eBorrar?.message);
    assert.equal((await reserva(rSistema)).asistencia_correccion, 'NO_SHOW_QUITADO', 'el cliente pudo borrar la marca de corrección');
    const { error: eInventar } = await studio.comoPropietaria.from('reservas')
      .update({ asistencia_correccion: 'NO_SHOW_QUITADO' }).eq('id', rAjuste);
    assert.ok(!eInventar, eInventar?.message);
    assert.equal((await reserva(rAjuste)).asistencia_correccion, null, 'el cliente pudo inventarse una marca de corrección');

    // 6) Penalización ya cobrada: quitar el no-show no la toca, y la propietaria la lee (lo que usa el aviso del panel).
    const { error: eCobrada } = await admin.from('penalizaciones').update({ estado: 'COBRADA' }).eq('reserva_id', rPersona);
    assert.ok(!eCobrada, eCobrada?.message);
    const { error: eRev2 } = await studio.comoPropietaria.from('reservas')
      .update({ estado: 'CONFIRMADA', check_in_en: null }).eq('id', rPersona).eq('estado', 'NO_ASISTIO');
    assert.ok(!eRev2, eRev2?.message);
    assert.equal((await penalizacion(rPersona))?.estado, 'COBRADA', 'una penalización cobrada no se revierte sola');
    const { data: vista } = await studio.comoPropietaria.from('penalizaciones').select('estado, importe')
      .eq('reserva_id', rPersona).eq('tipo', 'NO_SHOW').maybeSingle();
    assert.equal(vista?.estado, 'COBRADA', 'la propietaria debe poder leer la penalización para el aviso');

    // 7) Con el ajuste encendido (desde la sesión de la propietaria), el no-show del sistema sí penaliza…
    const { data: ajustado, error: eAjuste } = await studio.comoPropietaria.from('studios')
      .update({ penalizar_no_show_automatico: true }).eq('id', studio.studioId).select('id');
    assert.ok(!eAjuste, `la propietaria debe poder cambiar el ajuste: ${eAjuste?.message}`);
    assert.equal(ajustado?.length, 1);
    assert.equal(await barrer(rAjuste), 1);
    assert.equal((await penalizacion(rAjuste))?.estado, 'DETECTADA', 'con el ajuste encendido, el no-show del sistema penaliza');

    // …pero nunca en una clase donde no se pasa lista (el estudio deja de pasarla; el ajuste sigue guardado).
    const rSinLista = await reservaConfirmada(studio.studioId, sesionId);
    const { error: eSinLista } = await admin.from('studios').update({ requiere_checkin_qr: false }).eq('id', studio.studioId);
    assert.ok(!eSinLista, eSinLista?.message);
    assert.equal(await barrer(rSinLista), 1);
    assert.equal(await penalizacion(rSinLista), null, 'un no-show del sistema en una clase sin lista no se cobra nunca');
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

test('asistencia segura: la función del trigger de penalización sigue cerrada a anon y authenticated', async () => {
  const filas = await sql<{ anon: boolean; auth: boolean; svc: boolean }[]>`
    select has_function_privilege('anon', 'public.trigger_detectar_penalizacion_no_show()', 'execute') as anon,
           has_function_privilege('authenticated', 'public.trigger_detectar_penalizacion_no_show()', 'execute') as auth,
           has_function_privilege('service_role', 'public.trigger_detectar_penalizacion_no_show()', 'execute') as svc`;
  assert.deepEqual(filas[0], { anon: false, auth: false, svc: true });
});
