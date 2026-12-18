// El código de la app, ANTES y DESPUÉS de la migración 20261217030000 (tope de clientes con clase fija). FASE=antes|despues.
// Se lanza con `correr.sh`, SOLO contra un Supabase local desechable: escribe y llega a revocar un permiso un momento.
// No está en supabase/tests a propósito: necesita una base SIN la migración y los alias `@/` (tsx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia } from '../../../lib/db/rls-test-helpers.ts';
import { sinTopeSiFaltaLaColumna } from '../../../lib/tipos-clase-tope.ts';
import { previsualizarClaseFija } from '../../../lib/db/plazas-fijas-previsualizacion.ts';
import { guardarPlazaFijaStaff, solicitarPlazaFijaAlumna } from '../../../lib/db/supabase-data-admin.ts';

assert.match(process.env.SUPABASE_LOCAL_DB_URL ?? '', /@(127\.0\.0\.1|localhost)[:/]/, 'solo contra un Supabase local');
const admin = clienteAdminLocal();
const DESPUES = process.env.FASE === 'despues';
const t = `${process.env.FASE}-${Date.now()}`;
const psql = (sql: string) => execFileSync('psql', [process.env.SUPABASE_LOCAL_DB_URL!, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: 'inherit' });

test(`flujos con el código tolerante (${process.env.FASE})`, async () => {
  const st = await crearStudioConPropietaria(admin);
  const studioId = st.studioId;
  const meter = async (tabla: string, fila: Record<string, unknown>) => {
    const { error } = await admin.from(tabla).insert(fila);
    assert.ok(!error, `${tabla}: ${error?.message}`);
  };
  const sala = `sala-${t}`, tipo = `tipo-${t}`, plan = `plan-${t}`;
  await meter('salas', { id: sala, studio_id: studioId, nombre: 'Sala', capacidad: 4 });

  // 1) Tipo de clase: alta y edición con el tope vacío, como las manda el panel.
  const alta = await sinTopeSiFaltaLaColumna({ id: tipo, studio_id: studioId, nombre: 'Reformer', max_plazas_fijas: null }, (f) => st.comoPropietaria.from('tipos_clase').insert(f));
  assert.ifError(alta.error);
  const edicion = await sinTopeSiFaltaLaColumna({ nombre: 'Reformer 2', max_plazas_fijas: null }, (f) => st.comoPropietaria.from('tipos_clase').update(f).eq('id', tipo).select('id'));
  assert.ifError(edicion.error);
  const conNumero = await sinTopeSiFaltaLaColumna({ max_plazas_fijas: 9 }, (f) => st.comoPropietaria.from('tipos_clase').update(f).eq('id', tipo).select('id'));
  assert.equal(conNumero.error?.code ?? null, DESPUES ? null : 'PGRST204', 'un número no se descarta en silencio');

  const inicio = (dias: number) => { const d = new Date(Date.now() + dias * 86_400_000); d.setUTCHours(10, 0, 0, 0); return d; };
  const sesiones: string[] = [];
  for (const dias of [8, 15, 22]) {
    const id = `ses-${t}-${dias}`; sesiones.push(id);
    await meter('sesiones', { id, studio_id: studioId, sala_id: sala, tipo_clase_id: tipo, inicio: inicio(dias).toISOString(), fin: new Date(inicio(dias).getTime() + 3_000_000).toISOString(), aforo_maximo: 4 });
  }
  await meter('planes_tarifa', { id: plan, studio_id: studioId, nombre: 'Mensual', precio: 10, tipo: 'MENSUAL', limite_mensual: null });
  const socias: string[] = [];
  for (let i = 0; i < 4; i++) {
    const s = await crearSocia(admin, studioId); socias.push(s);
    await meter('suscripciones', { id: `sus-${t}-${i}`, studio_id: studioId, socio_id: s, plan_id: plan, estado: 'ACTIVA', fecha_inicio: new Date().toISOString().slice(0, 10), sesiones_restantes: null });
  }
  const hoy = new Date().toISOString().slice(0, 10);
  const previa = (i: number) => previsualizarClaseFija(admin, { studioId, socioId: socias[i], sesionId: sesiones[0], quien: 'ALUMNA' });

  // 2) Vista previa válida y asignación desde recepción.
  const p0 = await previa(0);
  assert.ok(p0.ok, JSON.stringify(p0));
  assert.equal(p0.plan.fechas.length, 3);
  const dada = await guardarPlazaFijaStaff(admin, { studioId, datos: { socioId: socias[0], sesionId: sesiones[0], spotId: null, vigenciaDesde: hoy, vigenciaHasta: null } });
  assert.ok(dada.ok, JSON.stringify(dada));

  // 3) Reserva: el motor la materializa.
  assert.ifError((await admin.rpc('materializar_plazas_fijas_interno', { p_horizonte_dias: null, p_plaza_id: null, p_sesion_ids: null })).error);
  const reservas = await admin.from('reservas').select('id').eq('studio_id', studioId).eq('socio_id', socias[0]).eq('estado', 'CONFIRMADA');
  assert.equal(reservas.data?.length, 3, JSON.stringify(reservas));

  // 4) Umbral automático: 50 % de 4 = 2. La 2.ª entra sola; la 3.ª la decide el estudio.
  assert.ifError((await admin.from('studios').update({ plaza_fija_aprobacion: 'AUTOMATICA', plaza_fija_auto_tope_pct: 50, plaza_fija_solicitar_desde_app: true }).eq('id', studioId)).error);
  const pedir = (i: number) => solicitarPlazaFijaAlumna(admin, { studioId, socioId: socias[i], sesionId: sesiones[0] });
  const p1 = await previa(1); assert.ok(p1.ok && p1.aprobacion === 'INMEDIATA', JSON.stringify(p1));
  const r1 = await pedir(1); assert.ok('ok' in r1 && r1.resuelta, JSON.stringify(r1));
  const p2 = await previa(2); assert.ok(p2.ok && p2.aprobacion === 'ESTUDIO', JSON.stringify(p2));
  const r2 = await pedir(2); assert.ok(!('resuelta' in r2 && r2.resuelta), JSON.stringify(r2));
  // Autoaprobación EN EL LÍMITE (2 de 2) para quien ya es del grupo: sin vista previa válida (la app no deja confirmar), y si la
  // petición llega igualmente al servidor, no se aprueba sola ni crea petición o plaza.
  const cuenta = async (tabla: string) => (await admin.from(tabla).select('id').eq('studio_id', studioId).eq('socio_id', socias[0])).data?.length;
  const antesDeRepetir = [await cuenta('plazas_fijas'), await cuenta('solicitudes_plaza_fija')];
  const sinPrevia = await previa(0); assert.ok(!sinPrevia.ok && /Ya tienes/i.test(sinPrevia.error), JSON.stringify(sinPrevia));
  const rep = await pedir(0); assert.ok('error' in rep && /Ya tienes/i.test(rep.error), JSON.stringify(rep));
  assert.deepEqual([await cuenta('plazas_fijas'), await cuenta('solicitudes_plaza_fija')], antesDeRepetir);
  // La función del umbral, directa: con 2 ocupadas y cupo 2.
  const fila = (i: number, id: string) => ({ id, socio_id: socias[i], dia_semana: inicio(8).getUTCDay(), hora_inicio: p0.ok ? '11:00' : '', sala_id: sala, tipo_clase_id: tipo, spot_id: null, vigencia_desde: hoy, vigencia_hasta: null });
  const { data: pf } = await admin.from('plazas_fijas').select('hora_inicio').eq('studio_id', studioId).limit(1).single();
  const dar = (i: number) => admin.rpc('dar_plaza_fija_con_cupo', { p_studio_id: studioId, p_fila: { ...fila(i, `pf-${t}-${i}`), hora_inicio: pf!.hora_inicio }, p_cupo: 2 });
  const ajena = await dar(3); assert.equal(ajena.data?.codigo, 'SIN_CUPO', JSON.stringify(ajena));
  const propia = await dar(0);
  console.log(`UMBRAL ${process.env.FASE}: ajena=${ajena.data?.codigo} propia=${propia.data?.codigo ?? propia.error?.code}`);
  assert.equal(propia.data?.codigo ?? propia.error?.code, DESPUES ? '23505' : 'SIN_CUPO');

  // 5) Tope explícito: solo existe después.
  if (DESPUES) {
    assert.ifError((await admin.from('tipos_clase').update({ max_plazas_fijas: 2 }).eq('id', tipo)).error);
    const llena = await previa(3); assert.ok(!llena.ok && llena.status === 409, JSON.stringify(llena));
  }

  // 6) Un error de lectura que no es «falta la migración» no se traga.
  psql('revoke select on public.tipos_clase from service_role');
  try { await assert.rejects(previa(3)); } finally { psql('grant select on public.tipos_clase to service_role'); }
});
