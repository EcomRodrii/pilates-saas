// Ensayo de despliegue de 20261221130000 (asistencia segura), SOLO contra un Supabase local desechable.
//
// Llama al código REAL del barrido nocturno (`barrerNoShows`) y del check-in automático
// (`marcarAsistidasAutomaticamente`), y a los mismos UPDATE que hace una persona desde el panel con su sesión.
// QUÉ código corre lo decide el `--import <raíz>/scripts/register-test-hooks.mjs` con que se lance: el alias `@/`
// se resuelve contra esa raíz. Así el mismo ensayo sirve para el código de producción (un checkout de `main`) y para
// el de la rama. Todos los datos son ficticios y se crean aquí.
//
// ESCENARIO (variable de entorno) fija qué se espera:
//   hoy            esquema y código de producción, sin la migración: deja escrito lo que se arregla.
//   orden-inverso  código nuevo SIN la migración: lo que pasa si se fusiona antes de aplicarla.
//   ventana        migración aplicada, código de producción aún sin fusionar.
//   correcto       migración aplicada + código nuevo.
//   sin-creditos   como `correcto`, pero sin la migración de créditos (20261214140000).
// Se lanza con `correr.sh`.
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia } from '@/lib/db/rls-test-helpers';
import { barrerNoShows } from '@/lib/db/supabase-data-admin';
import { marcarAsistidasAutomaticamente } from '@/lib/checkin/marcar-asistidas-automatico';

assert.match(process.env.SUPABASE_LOCAL_DB_URL ?? '', /@(127\.0\.0\.1|localhost)[:/]/, 'solo contra un Supabase local');
const ESCENARIO = process.env.ESCENARIO ?? '';
assert.ok(['hoy', 'orden-inverso', 'ventana', 'correcto', 'sin-creditos'].includes(ESCENARIO), `ESCENARIO desconocido: ${ESCENARIO}`);

const admin = clienteAdminLocal();
const uid = () => Math.random().toString(36).slice(2, 10);

async function ok<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>, que: string): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${que}: ${error.message}`);
  return data;
}

const { error: sinCorreccion } = await admin.from('reservas').select('asistencia_correccion').limit(1);
const conF0 = !sinCorreccion;
assert.equal(conF0, !['hoy', 'orden-inverso'].includes(ESCENARIO), 'el esquema no es el que pide el escenario');

type Cliente = Awaited<ReturnType<typeof crearStudioConPropietaria>>['comoPropietaria'];
interface Estudio { studioId: string; owner: Cliente; A: string; B: string }
interface Reserva { id: string; socio: string }

/** Estudio que pasa lista, cobra 5 € por no-show y da 3 créditos por asistir. A = clase con lista, B = sin lista. */
async function estudio(penalizarLoDelSistema: boolean): Promise<Estudio> {
  const f = await crearStudioConPropietaria(admin);
  const cambios: Record<string, unknown> = { requiere_checkin_qr: true, penalizacion_importe_eur: 5, penalizacion_aplica_no_show: true };
  if (penalizarLoDelSistema) cambios.penalizar_no_show_automatico = true;
  await ok(admin.from('studios').update(cambios).eq('id', f.studioId), 'studio');
  const tcLista = `tc-lista-${uid()}`, tcSin = `tc-sin-${uid()}`;
  await ok(admin.from('tipos_clase').insert([
    { id: tcLista, studio_id: f.studioId, nombre: 'Reformer (con lista)' },
    { id: tcSin, studio_id: f.studioId, nombre: 'Mat (sin lista)', requiere_checkin_qr: false },
  ]), 'tipos_clase');
  await ok(admin.from('reward_rules').insert({ id: `rr-${uid()}`, studio_id: f.studioId, trigger: 'ASISTENCIA_CLASE', nombre: 'Asistir', creditos: 3, activa: true }), 'reward_rules');
  // Terminadas hace 1 h: dentro de la ventana del check-in automático (2 h) y de la del barrido (30 días).
  const inicio = new Date(Date.now() - 110 * 60_000).toISOString(), fin = new Date(Date.now() - 60 * 60_000).toISOString();
  const A = `ses-a-${uid()}`, B = `ses-b-${uid()}`;
  await ok(admin.from('sesiones').insert([
    { id: A, studio_id: f.studioId, tipo_clase_id: tcLista, inicio, fin },
    { id: B, studio_id: f.studioId, tipo_clase_id: tcSin, inicio, fin },
  ]), 'sesiones');
  return { studioId: f.studioId, owner: f.comoPropietaria, A, B };
}

async function reserva(e: Estudio, sesion: string): Promise<Reserva> {
  const socio = await crearSocia(admin, e.studioId);
  const id = `res-ensayo-${uid()}`;
  await ok(admin.from('reservas').insert({ id, studio_id: e.studioId, sesion_id: sesion, socio_id: socio, estado: 'CONFIRMADA' }), 'reserva');
  return { id, socio };
}

// Lo que hace una PERSONA desde el panel con su sesión (los mismos UPDATE que lib/studio-context.tsx).
const persona = {
  noVino: (e: Estudio, id: string) => ok(e.owner.from('reservas').update({ estado: 'NO_ASISTIO' }).eq('id', id).select('id'), 'no vino'),
  quitarNoVino: (e: Estudio, id: string) => ok(e.owner.from('reservas').update({ estado: 'CONFIRMADA' }).eq('id', id).select('id'), 'quitar no vino'),
  deshacerAsistencia: (e: Estudio, id: string) => ok(e.owner.from('reservas').update({ estado: 'CONFIRMADA', check_in_en: null }).eq('id', id).select('id'), 'deshacer asistencia'),
  async checkin(e: Estudio, r: Reserva) {
    await ok(e.owner.from('reservas').update({ estado: 'ASISTIDA', check_in_en: new Date().toISOString() }).eq('id', r.id).select('id'), 'check-in');
    for (let i = 0; i < 2; i++) { // dos veces: conceder tiene que ser idempotente
      await e.owner.rpc('otorgar_credito_disparador', { p_studio_id: e.studioId, p_socio_id: r.socio, p_trigger: 'ASISTENCIA_CLASE', p_ref_id: r.id, p_config_id: null });
    }
  },
};

interface Foto { estado: string; origen: string; correccion: string; penalizacion: string; saldo: number; ganancias: number; reversiones: number }
async function foto(e: Estudio, r: Reserva): Promise<Foto> {
  const cols = conF0 ? 'estado, asistencia_origen, asistencia_correccion' : 'estado, asistencia_origen';
  const fila = (await ok(admin.from('reservas').select(cols).eq('id', r.id).single(), 'foto')) as unknown as Record<string, string | null>;
  const pen = (await ok(admin.from('penalizaciones').select('estado').eq('reserva_id', r.id).eq('tipo', 'NO_SHOW'), 'penalización')) as { estado: string }[];
  const mc = (await ok(admin.from('member_credits').select('saldo').eq('socio_id', r.socio).eq('studio_id', e.studioId).maybeSingle(), 'saldo')) as { saldo: number } | null;
  const tx = (await ok(admin.from('credit_transactions').select('tipo, creditos').eq('socio_id', r.socio).eq('studio_id', e.studioId), 'movimientos')) as { tipo: string; creditos: number }[];
  const suma = tx.reduce((s, t) => s + t.creditos, 0);
  assert.equal(mc?.saldo ?? 0, suma, `${r.id}: el saldo no cuadra con sus movimientos`);
  return {
    estado: fila.estado ?? '', origen: fila.asistencia_origen ?? '-', correccion: conF0 ? (fila.asistencia_correccion ?? '-') : 'n/a',
    penalizacion: pen.map(p => p.estado).join('+') || '-', saldo: mc?.saldo ?? 0,
    ganancias: tx.filter(t => t.tipo === 'GANANCIA').length, reversiones: tx.filter(t => t.tipo === 'REVERSION').length,
  };
}

async function proceso(fn: () => Promise<unknown>): Promise<{ resultado?: unknown; error?: string }> {
  try { return { resultado: await fn() }; } catch (err) { return { error: (err as Error).message.slice(0, 200) }; }
}

// ── Guion ────────────────────────────────────────────────────────────────────────────────────────────────────
const E1 = await estudio(false);
const r = {
  sinTocar: await reserva(E1, E1.A),           // clase con lista y nadie la pasa
  noVino: await reserva(E1, E1.A),             // una persona marca «no vino»
  noVinoQuitado: await reserva(E1, E1.A),      // una persona marca «no vino» y luego lo quita
  yaCobrada: await reserva(E1, E1.A),          // «no vino», penalización ya cobrada, y luego se quita
  checkinPersona: await reserva(E1, E1.A),     // una persona hace check-in (créditos por el camino del panel)
  asistenciaQuitada: await reserva(E1, E1.B),  // clase sin lista: check-in automático y una persona lo deshace
  sinListaNormal: await reserva(E1, E1.B),     // clase sin lista: check-in automático y nadie lo toca
};
const E2 = conF0 ? await estudio(true) : null; // este estudio enciende «penalizar también lo del sistema»
const r2 = E2 ? { sinTocar: await reserva(E2, E2.A), asistenciaQuitada: await reserva(E2, E2.B) } : null;

await persona.noVino(E1, r.noVino.id);
await persona.noVino(E1, r.noVinoQuitado.id);
await persona.quitarNoVino(E1, r.noVinoQuitado.id);
await persona.noVino(E1, r.yaCobrada.id);
await ok(admin.from('penalizaciones').update({ estado: 'COBRADA' }).eq('reserva_id', r.yaCobrada.id).eq('tipo', 'NO_SHOW').select('id'), 'simular cobro');
await persona.quitarNoVino(E1, r.yaCobrada.id);
await persona.checkin(E1, r.checkinPersona);

const checkin1 = await proceso(() => marcarAsistidasAutomaticamente());
await persona.deshacerAsistencia(E1, r.asistenciaQuitada.id);
if (E2 && r2) await persona.deshacerAsistencia(E2, r2.asistenciaQuitada.id);
const checkin2 = await proceso(() => marcarAsistidasAutomaticamente());
const barrido1 = await proceso(() => barrerNoShows(new Date().toISOString()));
const barrido2 = await proceso(() => barrerNoShows(new Date().toISOString()));

const f = Object.fromEntries(await Promise.all(Object.entries(r).map(async ([k, v]) => [k, await foto(E1, v)] as const))) as Record<keyof typeof r, Foto>;
const f2 = E2 && r2 ? { sinTocar: await foto(E2, r2.sinTocar), asistenciaQuitada: await foto(E2, r2.asistenciaQuitada) } : null;
console.log(JSON.stringify({ ESCENARIO, procesos: { checkin1, checkin2, barrido1, barrido2 }, E1: f, E2: f2 }, null, 1));

// ── Lo que se exige en cada escenario ────────────────────────────────────────────────────────────────────────
const comprobaciones: [string, boolean][] = [];
const exige = (que: string, cumple: boolean) => comprobaciones.push([que, cumple]);
const conMigracionCreditos = ESCENARIO !== 'sin-creditos';

// En todos: lo que marca una persona penaliza igual que siempre, y lo ya cobrado no se toca.
exige('«no vino» de una persona sigue penalizando', f.noVino.penalizacion === 'DETECTADA');
exige('la penalización ya cobrada no se toca', f.yaCobrada.penalizacion === 'COBRADA');
exige('check-in de una persona: créditos una sola vez', f.checkinPersona.saldo === 3 && f.checkinPersona.ganancias === 1);
exige('ninguna reserva recibe créditos dos veces sin retirarlos antes', Object.values(f).every(x => x.ganancias - x.reversiones <= 1));

if (ESCENARIO === 'hoy') {
  // Lo que se arregla (queda escrito para comparar):
  exige('HOY se cobra un no-show que nadie comprobó', f.sinTocar.penalizacion === 'DETECTADA');
  exige('HOY el barrido pisa el «no vino» que quitó una persona', f.noVinoQuitado.estado === 'NO_ASISTIO');
  exige('HOY el check-in automático devuelve la asistencia (y los créditos) que una persona quitó', f.asistenciaQuitada.estado === 'ASISTIDA' && f.asistenciaQuitada.ganancias === 2);
} else if (ESCENARIO === 'orden-inverso') {
  exige('el barrido falla con error', !!barrido1.error);
  exige('el check-in automático no marca nada (y no avisa)', (checkin1.resultado as { marcadas?: number })?.marcadas === 0);
  exige('las clases sin lista se quedan sin asistencia ni créditos', f.sinListaNormal.estado === 'CONFIRMADA' && f.sinListaNormal.saldo === 0);
  exige('no se cobra nada que no marcara una persona', f.sinTocar.penalizacion === '-');
} else {
  exige('«sin comprobar» (lo marcó el sistema) no se cobra', f.sinTocar.estado === 'NO_ASISTIO' && f.sinTocar.origen === 'SISTEMA' && f.sinTocar.penalizacion === '-');
  exige('quitar un «no vino» revierte su penalización', f.noVinoQuitado.penalizacion === 'OMITIDA_REVERTIDA');
  exige('el barrido repetido no hace nada', (barrido2.resultado as { reservasMarcadas?: number })?.reservasMarcadas === 0);
  exige('estudio que lo pide: «sin comprobar» con lista sí se cobra', f2?.sinTocar.penalizacion === 'DETECTADA');
  exige('estudio que lo pide: nunca en una clase sin lista', f2?.asistenciaQuitada.penalizacion === '-');
  if (ESCENARIO === 'ventana') {
    // Con el código de producción, la corrección se sigue pisando como hoy (pero ya no se cobra).
    exige('VENTANA: el barrido de producción aún pisa el «no vino» quitado, sin cobrar', f.noVinoQuitado.estado === 'NO_ASISTIO' && f.noVinoQuitado.penalizacion === 'OMITIDA_REVERTIDA');
  } else {
    exige('el «no vino» que quitó una persona se respeta', f.noVinoQuitado.estado === 'CONFIRMADA' && f.noVinoQuitado.correccion === 'NO_SHOW_QUITADO');
    exige('la asistencia que quitó una persona no vuelve: queda «sin comprobar» y no se cobra',
      f.asistenciaQuitada.estado === 'NO_ASISTIO' && f.asistenciaQuitada.origen === 'SISTEMA' && f.asistenciaQuitada.penalizacion === '-' && f.asistenciaQuitada.ganancias === 1);
    exige(conMigracionCreditos ? 'y sus créditos se retiran (saldo 0)' : 'sin la migración de créditos, sus créditos se quedan (saldo 3), como hoy',
      f.asistenciaQuitada.saldo === (conMigracionCreditos ? 0 : 3));
  }
}

let fallos = 0;
for (const [que, cumple] of comprobaciones) { console.log(`${cumple ? '✔' : '✘'} ${que}`); if (!cumple) fallos++; }
console.log(`${ESCENARIO}: ${comprobaciones.length - fallos}/${comprobaciones.length}`);
process.exit(fallos ? 1 : 0);
