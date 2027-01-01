// `docs/sql-propuesto/conservacion.sql` contra Postgres de verdad (job `calidad-rls`), SIN ser una migración: se
// aplica dentro de una transacción que siempre se deshace. Cuando se apruebe como migración, se quita la carga.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora, sqlLocal, type InstructoraFixture } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(async () => { await sql.end(); });

const PROPUESTA = readFileSync(new URL('../../docs/sql-propuesto/conservacion.sql', import.meta.url), 'utf8')
  .replace(/^begin;$/m, '').replace(/^commit;$/m, '');
const DESHACER = new Error('deshacer');

test('apagada no segrega; fiscal para sus roles, bloqueado para nadie; el cierre exige evidencia', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  const equipo: InstructoraFixture[] = [];
  const sello = Date.now();
  const [cobrado, pendiente, factura, solicitud] = ['rec-c', 'rec-p', 'fac', 'sol'].map((x) => `${x}-cons-${sello}`);
  try {
    const socio = await crearSocia(admin, a.studioId);
    const fila = { studio_id: a.studioId, socio_id: socio, concepto: 'Prueba', importe: 15, fecha_vencimiento: '2026-01-10' };
    assert.ifError((await admin.from('recibos').insert([
      { ...fila, id: cobrado, estado: 'COBRADO', fecha_cobro: '2026-01-10' },
      { ...fila, id: pendiente, estado: 'PENDIENTE' },
    ])).error);
    assert.ifError((await admin.from('facturas').insert({
      id: factura, tipo: 'F2', studio_id: a.studioId, recibo_id: cobrado, numero_completo: `A-${sello}`, fecha_emision: '2026-01-10',
      receptor_nombre: 'RLS Test', base_imponible: 12.4, cuota_iva: 2.6, total: 15,
    })).error);
    assert.ifError((await admin.rpc('anonimizar_socio', { p_studio_id: a.studioId, p_socio_id: socio, p_ejecutada_por: null, p_origen: 'panel' })).error);
    const recepcion = await crearInstructora(admin, a.studioId, 'RECEPCION'); equipo.push(recepcion);
    const { data: u } = await recepcion.comoInstructora.auth.getUser();

    // La propuesta cambia tablas que otros ficheros usan a la vez (40P01). Como `ddlSinBloquear`: aquí no se espera
    // más de 250 ms por un bloqueo, así que cede siempre esta prueba, y repite entera (se deshace siempre).
    const ensayo = () => sql.begin(async (tx) => {
      await tx.unsafe(`set local lock_timeout = '250ms'`);
      await tx.unsafe(PROPUESTA);
      await tx.unsafe('set local lock_timeout = 0');
      // Dos personas del equipo de Tentare, inventadas sobre usuarios de prueba.
      const t1 = b.authUserId;
      const t2 = u.user!.id;
      for (const t of [t1, t2]) {
        await tx`insert into public.plataforma_admin (auth_user_id, nombre) values (${t}::uuid, 'Prueba') on conflict do nothing`;
        await tx`insert into public.plataforma_permiso (auth_user_id, permiso) values (${t}::uuid, 'admin.full') on conflict do nothing`;
      }
      const [consent] = await tx`insert into public.consentimientos_marketing_eventos (studio_id, socio_id, accion, origen, texto)
        values (${a.studioId}, ${socio}, 'DAR', 'MOSTRADOR', 'Prueba') returning id::text as id`;
      await tx`insert into public.solicitudes_derechos (id, studio_id, socio_id, tipo, estado, solicitada_en, plazo_hasta, resuelta_en)
               values (${solicitud}, ${a.studioId}, ${socio}, 'supresion', 'resuelta', now() - interval '2 days', now() + interval '28 days', now())`;

      // Falla y no deja la transacción rota.
      const rechaza = async (consulta: (s: typeof tx) => unknown, patron: RegExp) =>
        assert.rejects(async () => { await tx.savepoint(async (s) => { await consulta(s as unknown as typeof tx); }); }, patron);
      const segregar = (s: typeof tx) => s`select public.registrar_segregacion_solicitud(${a.studioId}, ${solicitud}, ${a.authUserId}::uuid) as n`;
      await rechaza(segregar, /SIN_POLITICA/);
      await rechaza(async (s) => { await s.unsafe('set local role service_role'); await s`update public.solicitudes_derechos set retenciones_segregadas_en = now() where id = ${solicitud}`; }, /registro de cierre/);
      await tx`insert into public.conservacion_politicas (studio_id, circuito, version, activa, aprobacion_ref, anos_registro_solicitud)
               values (${a.studioId}, 'B2C_ESTUDIO', 'prueba', true, 'PRUEBA-1', 5)`;
      const [{ n }] = await segregar(tx);
      assert.ok(n >= 3, 'el recibo cobrado, su factura y el consentimiento');

      const leidas = async (usuario: string) => {
        let r: string[] = [];
        await tx.savepoint(async (s) => {
          await s`select set_config('request.jwt.claims', ${JSON.stringify({ sub: usuario, role: 'authenticated', aal: 'aal1' })}, true)`;
          await s.unsafe('set local role authenticated');
          const filas = await s`select id from public.recibos where id in (${cobrado}, ${pendiente})
                                union all select id from public.facturas where id = ${factura}
                                union all select id::text from public.consentimientos_marketing_eventos where studio_id = ${a.studioId}`;
          r = filas.map((f) => f.id as string).sort();
          throw DESHACER;
        }).catch((e) => { if (e !== DESHACER) throw e; });
        return r;
      };
      assert.deepEqual(await leidas(a.authUserId), [factura, cobrado, pendiente].sort(), 'la propietaria: lo fiscal, no lo bloqueado');
      assert.deepEqual(await leidas(u.user!.id), [pendiente], 'recepción solo ve lo que sigue en uso');
      assert.deepEqual(await leidas(b.authUserId), [], 'otro estudio no ve nada');

      // Sin aprobación de otra persona no se abre nada, tampoco para la propietaria.
      const pedir = async (tipo: string, finalidad: string | null, organismo: string | null) => (await tx`
        select public.solicitar_acceso_bloqueado(${a.studioId}, ${a.authUserId}::uuid, ${tipo}, ${finalidad}, ${organismo},
          'EXP-1', 'consentimientos_marketing_eventos', ${[consent.id]}) as id`)[0].id as string;
      const version = async (tabla: string, id: string) => (await tx.unsafe(
        `select public.conservacion_version(to_jsonb(t)) as v from public.${tabla} t where t.id = $1`, [id]))[0].v as string;
      const aprobarAcceso = async (s: typeof tx, id: string, actor: string, v?: string) =>
        s`select public.aprobar_acceso_bloqueado(${id}, ${actor}::uuid, ${v ?? await version('conservacion_autorizaciones', id)})`;
      const usar = (id: string) => (s: typeof tx) => s`select public.usar_acceso_bloqueado(${a.studioId}, ${id}, ${consent.id}, ${a.authUserId}::uuid) as fila`;
      await rechaza((s) => s`select public.solicitar_acceso_bloqueado(${a.studioId}, ${a.authUserId}::uuid, 'consulta', 'porque_si', 'x y z',
        'EXP-1', 'consentimientos_marketing_eventos', ${[consent.id]})`, /check/);
      const consulta = await pedir('consulta', 'juzgados_tribunales', 'Juzgado de prueba');
      await rechaza(usar(consulta), /SIN_AUTORIZACION/);
      await rechaza((s) => aprobarAcceso(s, consulta, a.authUserId), /SOLO_EQUIPO/);
      await rechaza((s) => aprobarAcceso(s, consulta, t1, 'otra'), /VERSION_CAMBIADA/);
      // Ni siendo del equipo aprueba quien lo pidió.
      await rechaza(async (x) => {
        await x`insert into public.plataforma_admin (auth_user_id, nombre) values (${a.authUserId}::uuid, 'Prueba')`;
        await x`insert into public.plataforma_permiso (auth_user_id, permiso) values (${a.authUserId}::uuid, 'admin.full')`;
        await aprobarAcceso(x, consulta, a.authUserId);
      }, /NO_ENCONTRADA/);
      await aprobarAcceso(tx, consulta, t1);
      const [{ fila: vista }] = await usar(consulta)(tx);
      assert.equal(vista.id, consent.id);
      await rechaza(async (x) => {
        await x`update public.conservacion_autorizaciones set caduca_en = now() - interval '1 second' where id = ${consulta}`;
        await usar(consulta)(x);
      }, /SIN_AUTORIZACION/);
      const correccion = await pedir('correccion', null, null);
      await aprobarAcceso(tx, correccion, t1);
      await usar(correccion)(tx);
      assert.ok((await leidas(a.authUserId)).includes(consent.id));
      // La corrección abre una ventana; al vencer, el bloqueo vuelve sin que nadie haga nada.
      await tx`update public.conservacion_bloqueos set abierto_hasta = now() - interval '1 second' where fila_id = ${consent.id}`;
      assert.ok(!(await leidas(a.authUserId)).includes(consent.id));
      // Lo que llega después de segregar se trata igual; y si vuelve a quedar por cobrar, se suelta.
      const bloqueado = async (tabla: string, fila: string) =>
        (await tx`select clase from public.conservacion_bloqueos where tabla = ${tabla} and fila_id = ${fila}
                     and anulado_en is null and not suelto and (abierto_hasta is null or abierto_hasta <= now())`)[0]?.clase ?? null;
      const [nuevoCobro, nuevaFactura] = [`rec-n-${sello}`, `fac-n-${sello}`];
      await tx`insert into public.recibos (id, studio_id, socio_id, concepto, importe, estado, fecha_vencimiento)
               values (${nuevoCobro}, ${a.studioId}, ${socio}, 'Posterior', 10, 'PENDIENTE', '2026-02-01')`;
      assert.equal(await bloqueado('recibos', nuevoCobro), null);
      await tx`update public.recibos set estado = 'COBRADO', fecha_cobro = '2026-02-01' where id = ${nuevoCobro}`;
      assert.equal(await bloqueado('recibos', nuevoCobro), 'fiscal');
      await tx`insert into public.facturas (id, tipo, studio_id, recibo_id, numero_completo, fecha_emision, receptor_nombre, base_imponible, tipo_iva, cuota_iva, total)
               values (${nuevaFactura}, 'F2', ${a.studioId}, ${nuevoCobro}, ${`B-${sello}`}, '2026-02-01', 'RLS Test', 8.26, 21, 1.74, 10)`;
      assert.equal(await bloqueado('facturas', nuevaFactura), 'fiscal');
      const [posterior] = await tx`insert into public.consentimientos_marketing_eventos (studio_id, socio_id, accion, origen, texto)
        values (${a.studioId}, ${socio}, 'RETIRAR', 'MOSTRADOR', 'Prueba') returning id::text as id`;
      assert.equal(await bloqueado('consentimientos_marketing_eventos', posterior.id), 'bloqueado');
      // Rectificativa sin recibo: se reconoce por la original.
      const rectificativa = `rect-n-${sello}`;
      await tx`insert into public.facturas (id, tipo, studio_id, rectifica_a, serie, tipo_rectificativa, importe_rectificacion, numero_completo, fecha_emision, receptor_nombre, base_imponible, tipo_iva, cuota_iva, total)
               values (${rectificativa}, 'R1', ${a.studioId}, ${nuevaFactura}, 'R', 'I', -10, ${`R-${sello}`}, '2026-02-02', 'RLS Test', -8.26, 21, -1.74, -10)`;
      assert.equal(await bloqueado('facturas', rectificativa), 'fiscal');
      // Devuelto por el banco: vuelve a poder cobrarse, se suelta.
      await tx`update public.recibos set estado = 'DEVUELTO' where id = ${nuevoCobro}`;
      assert.equal(await bloqueado('recibos', nuevoCobro), null);
      assert.equal(await bloqueado('facturas', nuevaFactura), null);
      await tx`update public.recibos set estado = 'COBRADO' where id = ${nuevoCobro}`;
      assert.equal(await bloqueado('recibos', nuevoCobro), 'fiscal');
      assert.equal(await bloqueado('facturas', nuevaFactura), 'fiscal');

      // Reembolso total: ya no queda nada vivo, se queda bloqueado.
      await tx`update public.recibos set estado = 'DEVUELTO', importe_devuelto = 10 where id = ${nuevoCobro}`;
      assert.equal(await bloqueado('recibos', nuevoCobro), 'fiscal');

      // Anulado sin factura: bloqueado. Venta pagada de la Caja: fiscal; la que espera pago, no se toca.
      const anulado = `rec-a-${sello}`;
      await tx`insert into public.recibos (id, studio_id, socio_id, concepto, importe, estado, fecha_vencimiento, anulado_en)
               values (${anulado}, ${a.studioId}, ${socio}, 'Anulado', 5, 'ANULADO', '2026-02-01', now())`;
      assert.equal(await bloqueado('recibos', anulado), 'bloqueado');
      const [venta, enCurso] = [`ven-${sello}`, `ven-p-${sello}`];
      for (const [id, estado] of [[venta, 'PAGADA'], [enCurso, 'PENDIENTE_PAGO']]) {
        await tx`insert into public.ventas_pos (id, studio_id, socio_id, subtotal, total, metodo_pago, estado, pago_estado)
                 values (${id}, ${a.studioId}, ${socio}, 5, 5, 'EFECTIVO', ${estado}, ${estado === 'PAGADA' ? 'PAGADO' : 'PENDIENTE'})`;
      }
      assert.equal(await bloqueado('ventas_pos', venta), 'fiscal');
      assert.equal(await bloqueado('ventas_pos', enCurso), null);

      // Un fallo al segregar no deshace el cobro: queda anotado y se repara.
      const roto = `rec-f-${sello}`;
      await tx.savepoint(async (s) => {
        await s.unsafe(`create or replace function public.conservacion_bloquear_de(p_studio_id text, p_socio_id text, p_roles text[], p_actor uuid)
          returns integer language plpgsql security definer set search_path = '' as $f$ begin raise exception 'roto'; end $f$`);
        await s`insert into public.recibos (id, studio_id, socio_id, concepto, importe, estado, fecha_vencimiento, fecha_cobro)
                values (${roto}, ${a.studioId}, ${socio}, 'Con fallo', 5, 'COBRADO', '2026-02-01', '2026-02-01')`;
        assert.equal((await s`select 1 from public.recibos where id = ${roto}`).length, 1, 'el cobro queda');
        assert.equal((await s`select 1 from public.conservacion_incidencias where studio_id = ${a.studioId} and resuelta_en is null`).length, 1);
        throw DESHACER;
      }).catch((e) => { if (e !== DESHACER) throw e; });

      // Falla justo al soltar un cobro devuelto: queda la incidencia y la reparación lo suelta.
      await tx`update public.recibos set importe_devuelto = 0, estado = 'COBRADO' where id = ${nuevoCobro}`;
      await tx.savepoint(async (s) => {
        await s.unsafe(`alter function public.conservacion_bloquear_de(text, text, text[], uuid) rename to conservacion_bloquear_ok`);
        await s`update public.recibos set estado = 'DEVUELTO' where id = ${nuevoCobro}`;
        assert.equal((await s`select 1 from public.conservacion_incidencias where studio_id = ${a.studioId} and resuelta_en is null`).length, 1);
        // El bloqueo sigue puesto, pero el cobro vivo no se oculta tampoco a las rutas de servidor.
        await s.unsafe('set local role service_role');
        assert.equal((await s`select 1 from public.conservacion_vigentes where fila_id = ${nuevoCobro}`).length, 0);
        await s.unsafe('reset role');
        await s.unsafe(`alter function public.conservacion_bloquear_ok(text, text, text[], uuid) rename to conservacion_bloquear_de`);
        await s`select public.conservacion_reparar_incidencias(${t1}::uuid)`;
        assert.equal((await s`select 1 from public.conservacion_bloqueos where fila_id = ${nuevoCobro} and suelto`).length, 1);
        assert.equal((await s`select 1 from public.conservacion_incidencias where studio_id = ${a.studioId} and resuelta_en is null`).length, 0);
        throw DESHACER;
      }).catch((e) => { if (e !== DESHACER) throw e; });

      // Bloqueo puesto por error: se retira con dos personas y no vuelve, ni al repetir la segregación.
      const [{ id: retirada }] = await tx`select public.solicitar_acceso_bloqueado(${a.studioId}, ${a.authUserId}::uuid, 'retirada',
        null, null, 'EXP/RET-1', 'recibos', ${[anulado]}) as id`;
      await aprobarAcceso(tx, retirada, t1);
      await tx`select public.usar_acceso_bloqueado(${a.studioId}, ${retirada}, ${anulado}, ${a.authUserId}::uuid)`;
      await tx`select public.conservacion_bloquear_de(${a.studioId}, ${socio}, array['PROPIETARIO'], null)`;
      assert.equal(await bloqueado('recibos', anulado), null);
      const veLaPropietaria = async () => {
        let ve = false;
        await tx.savepoint(async (s) => {
          await s`select set_config('request.jwt.claims', ${JSON.stringify({ sub: a.authUserId, role: 'authenticated', aal: 'aal1' })}, true)`;
          await s.unsafe('set local role authenticated');
          ve = (await s`select 1 from public.recibos where id = ${anulado}`).length === 1;
          throw DESHACER;
        }).catch((e) => { if (e !== DESHACER) throw e; });
        return ve;
      };
      assert.equal(await veLaPropietaria(), true, 'retirado: se vuelve a ver');

      const rastro = await tx`select accion from public.conservacion_accesos where studio_id = ${a.studioId}`;
      assert.deepEqual(rastro.map((r) => r.accion).sort(), ['consulta', 'levantamiento', 'retirada']);

      // Cierre B2C por llamada directa: sin justificación o con otro rol, no; con todo, sí.
      const final = (actor: string, nota: string | null) => (x: typeof tx) => x`select public.registrar_cierre_solicitud(
        ${a.studioId}, ${solicitud}, ${actor}::uuid, 'msg-1', now() - interval '1 hour', ${nota})`;
      const NOTA = 'Comprobado el envío y que no queda nada pendiente.';
      await rechaza(final(t2, NOTA), /SOLO_PROPIETARIA/);
      await rechaza(final(a.authUserId, null), /SIN_JUSTIFICACION/);
      await tx`update public.supresiones set terceros_verificados_en = now(), terceros_pendientes = '[]'::jsonb where studio_id = ${a.studioId} and socio_id = ${socio}`;
      await final(a.authUserId, NOTA)(tx);

      // Resolver una supresión escribiendo la fila directamente.
      const otra = `${solicitud}-b`;
      await tx`insert into public.solicitudes_derechos (id, studio_id, socio_id, tipo, estado, solicitada_en, plazo_hasta)
               values (${otra}, ${a.studioId}, ${socio}, 'supresion', 'pendiente', now(), now() + interval '30 days')`;
      await tx`update public.supresiones set terceros_verificados_en = null, terceros_revisados_en = now(),
               terceros_pendientes = '[{"tercero":"stripe_customer","ref":"sin-verificar:historico","motivo":"Sin comprobar"}]'::jsonb where studio_id = ${a.studioId} and socio_id = ${socio}`;
      const resolver = (actor: string | null, nota: string | null) => async (x: typeof tx) => {
        await x.unsafe('set local role service_role');
        await x`update public.solicitudes_derechos set estado = 'resuelta', resuelta_en = now(), resuelta_por = ${actor}, nota = ${nota} where id = ${otra}`;
        await x.unsafe('reset role');
      };
      await rechaza(resolver(null, NOTA), /ROL_NO_AUTORIZADO/);
      await rechaza(resolver(t2, NOTA), /ROL_NO_AUTORIZADO/);
      await rechaza(resolver(a.authUserId, 'corta'), /SIN_JUSTIFICACION/);
      await resolver(a.authUserId, NOTA)(tx);

      // Tercero que no se puede verificar (compra histórica): abierta hasta una excepción aprobada por otra persona.
      await tx`select public.registrar_segregacion_solicitud(${a.studioId}, ${otra}, ${a.authUserId}::uuid)`;
      const cerrarOtra = (x: typeof tx) => x`select public.registrar_cierre_solicitud(
        ${a.studioId}, ${otra}, ${a.authUserId}::uuid, 'msg-2', now(), ${NOTA})`;
      await rechaza(cerrarOtra, /TERCEROS_PENDIENTES/);
      const proponerExcepcion = (actor: string, detalle: string) => (x: typeof tx) => x`select public.proponer_excepcion_terceros(
        ${a.studioId}, ${otra}, ${actor}::uuid, 'no_verificable', ${detalle}, current_date + 90) as id`;
      await rechaza(proponerExcepcion(u.user!.id, NOTA), /SOLO_PROPIETARIA/);
      await rechaza(proponerExcepcion(a.authUserId, 'corta'), /check/);
      const [{ id: excepcion }] = await proponerExcepcion(a.authUserId, NOTA)(tx);
      await rechaza(cerrarOtra, /TERCEROS_PENDIENTES/);
      const aprobarExc = (actor: string, v: string) => (x: typeof tx) => x`select public.aprobar_excepcion_terceros(${excepcion}, ${actor}::uuid, ${v})`;
      const vistaExc = await version('conservacion_excepciones_terceros', excepcion);
      await rechaza(aprobarExc(a.authUserId, vistaExc), /SOLO_EQUIPO/);
      await rechaza(aprobarExc(t1, 'otra'), /VERSION_CAMBIADA/);
      await rechaza(async (x) => {
        await x`update public.supresiones set terceros_pendientes = '[]'::jsonb where studio_id = ${a.studioId} and socio_id = ${socio}`;
        await aprobarExc(t1, vistaExc)(x);
      }, /VERSION_CAMBIADA/);
      await aprobarExc(t1, vistaExc)(tx);
      const vigente = async (soloSinAcceso: boolean) =>
        (await tx`select public.excepcion_terceros_vigente(${a.studioId}, ${otra}, ${soloSinAcceso}) as en`)[0].en;
      assert.ok(await vigente(false));
      assert.equal(await vigente(true), null, 'no verificable no dispensa de preguntar a Stripe');
      // Misma referencia con otro motivo: es otro pendiente.
      await rechaza(async (x) => {
        await x`update public.supresiones set terceros_pendientes = '[{"ref":"sin-verificar:historico","motivo":"otro"}]'::jsonb
                where studio_id = ${a.studioId} and socio_id = ${socio}`;
        await cerrarOtra(x);
      }, /TERCEROS_PENDIENTES/);
      // Un pendiente que aparece después no queda cubierto.
      await rechaza(async (x) => {
        await x`update public.supresiones set terceros_pendientes = terceros_pendientes || '[{"tercero":"stripe_customer","ref":"","motivo":"Nuevo"}]'::jsonb
                where studio_id = ${a.studioId} and socio_id = ${socio}`;
        await cerrarOtra(x);
      }, /TERCEROS_PENDIENTES/);
      await cerrarOtra(tx);

      // Circuito Tentare: dos personas del equipo; nunca con una sola ni desde fuera.
      const [{ id: saas }] = await tx`select public.registrar_alta_saas(${a.studioId}, ${t1}::uuid, current_date - 2) as id`;
      await rechaza((x) => x`select public.registrar_alta_saas(${a.studioId}, ${t1}::uuid, current_date - 1)`, /YA_REGISTRADA/);
      // El estudio de prueba no tiene cliente ni suscripción anotados.
      const EXCEPCION = 'Cuenta gratuita sin alta en Stripe, cotejada a mano.';
      const proponer = (actor: string, refTerceros: string | null, nota: string, resultado = 'sin_referencia_justificada', detalle: string | null = EXCEPCION) =>
        (x: typeof tx) => x`select public.proponer_cierre_saas(${saas}, ${actor}::uuid,
          current_date - 1, 'r1', current_date - 1, 'r2', current_date - 1, ${refTerceros}, current_date - 1, 'r4', ${nota}, ${resultado}, ${detalle})`;
      const aprobar = (actor: string, v?: string) => async (x: typeof tx) => x`select public.registrar_cierre_saas(${saas}, ${actor}::uuid,
        ${v ?? await version('conservacion_solicitudes_saas', saas)})`;
      await rechaza(aprobar(t2), /SIN_PROPUESTA/);
      await rechaza(proponer(a.authUserId, 'r3', NOTA), /SOLO_EQUIPO/);
      await rechaza(proponer(t1, null, NOTA), /SIN_EVIDENCIA/);
      await rechaza(proponer(t1, 'r3', 'corta'), /SIN_JUSTIFICACION/);
      await rechaza(proponer(t1, 'r3', NOTA, 'eliminado'), /STRIPE_PENDIENTE/);
      await rechaza(proponer(t1, 'r3', NOTA, 'retenido_fiscal'), /STRIPE_PENDIENTE/);
      await rechaza(proponer(t1, 'r3', NOTA, 'sin_referencia_justificada', null), /SIN_JUSTIFICACION/);
      await proponer(t1, 'r3', NOTA)(tx);
      await rechaza(aprobar(t1), /MISMA_PERSONA/);
      await rechaza(aprobar(a.authUserId), /SOLO_EQUIPO/);
      await rechaza(aprobar(t2, 'otra'), /VERSION_CAMBIADA/);
      await rechaza(async (x) => { await x.unsafe('set local role service_role'); await x`update public.conservacion_solicitudes_saas set cierre_efectivo = current_date where id = ${saas}`; }, /permission denied/);
      await aprobar(t2)(tx);
      const circuitos = await tx`select circuito from public.conservacion_constancias where studio_id = ${a.studioId}`;
      assert.deepEqual(circuitos.map((c) => c.circuito).sort(), ['B2C_ESTUDIO', 'B2C_ESTUDIO', 'SAAS_TENTARE']);
      throw DESHACER;
    });
    for (let intento = 0; ; intento++) {
      try { await ensayo(); break; } catch (e) {
        if (e === DESHACER) break;
        const code = (e as { code?: string }).code;
        if ((code !== '55P03' && code !== '40P01') || intento >= 60) throw e;
        await new Promise((r) => setTimeout(r, 50 + Math.random() * 150));
      }
    }
  } finally {
    for (const e of equipo) await limpiarInstructora(admin, e);
    await limpiarFixtures(admin, [a, b]);
  }
});
