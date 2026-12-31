import 'server-only';
import { PREFIJO_RESERVA_WHATSAPP } from '../reservas-canal.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import {
  enviarWhatsAppBotones, enviarWhatsAppEnlace, enviarWhatsAppLista, enviarWhatsAppTexto, type WhatsAppCredenciales,
} from '../whatsapp.ts';
import { dbGetIntegracionConfig } from '../db/supabase-data-admin.ts';
import { whatsappDelEstudio } from '../whatsapp-estudio.ts';
import { rutaApp, rutaPaginaReservas, urlAbsoluta } from '../enlaces-estudio.ts';
import { tarifasPublicas } from '../descubrir/ficha-google.ts';
import { conVentaCerrada } from '../planes/venta-cerrada.ts';
import { estudiosEnPausa } from '../publico/estudio-en-pausa.ts';
import { hoyEnEstudio, uid } from '../utils.ts';
import { telefonoE164 } from '../decision/mensajes-socia.ts';
import {
  cancelarReservaPublica, comprobarPlazaAntesDeCobrar, crearReservaPublica, previsualizarReservaPublica, solicitarPlazaFijaAlumna,
} from '../db/supabase-data-admin.ts';
import { bloqueoPorSuspension } from '../billing/billing-guard.ts';
import { bloqueoPorPreguntasAlta } from '../db/preguntas-alta-admin.ts';
import { bloqueoPorFirmaAcuerdos, bloqueoPorFirmaEnTanda } from '../db/firma-acuerdos-admin.ts';
import { hidratarTiposDePlanes, mapPlanTarifa } from '../supabase-data.ts';
import { planDeClaseSuelta } from '../reservas/clase-suelta.ts';
import { caducaAntesDeLaClase } from '../bono-logic.ts';
import { IMPORTE_MINIMO_EUR, tienePrecioEspecial } from '../reservar/opciones-de-clase.ts';
import type { RowPlanesTarifa } from '../db-types.ts';
import { CODIGO_FALTA_FIRMA } from '../firma-acuerdos.ts';
import { type MensajeEntrante } from './dialogo.ts';
import { type Contacto, refsDeBusqueda, refBsuid, vinculosFiables, esBaja } from './contacto.ts';
import { expiraEn, hashDestino, hashToken, MINUTOS_ENLACE_PAGO, MINUTOS_VINCULACION, nuevoToken, rutaPagar, rutaVincular, tokenVinculacion } from './enlaces.ts';
import {
  menuAccion, pasoDeMensaje, pasoDeTexto, responder, T,
  type Accion, type Clase, type Modo, type OfertaPago, type Paso, type PuertaCerrada, type Puertos, type ReservaMia, type ResultadoReserva, type SaldoActividad,
} from './motor.ts';
import { controlesWhatsapp, fichaVerificada, reservasWhatsappAutorizadas } from './interruptor.ts';
import { pausar } from './pausa-servidor.ts';
import { mesFacturacion } from './contador.ts';
import { COLUMNAS_PLAN, planDeFila, tieneFeature } from '../billing/entitlements.ts';
import { enviarUnaVez } from './salidas.ts';
import { almacenSalidasSupabase } from './salidas-servidor.ts';

// Reservar por WhatsApp (menú, clases, pago, plaza fija) — la parte que habla con la base de datos. La lógica de qué se dice
// vive en `motor.ts` (sin estado, probada con `node --test`); aquí solo se conectan los puertos con las MISMAS funciones que
// usa la app de la alumna. Encendido solo si el estudio lo activó (`reservasMenu`) y la plataforma lo autoriza
// (`WHATSAPP_RESERVAS_ACTIVO`, ./interruptor.ts): ver `reservasWhatsappActivas`.
//
// MINIMIZACIÓN: no se guarda el texto de ningún mensaje, ni el nombre de perfil, ni nada de salud. En los logs, solo ids
// internos. Nada de esto llega a una IA.

const HORIZONTE_DIAS = 7;
const MAX_CANDIDATAS = 40;

/** Las dos condiciones: la plataforma autoriza a ESTE estudio y el estudio encendió el menú. */
export function reservasWhatsappActivas(config: { reservasMenu: boolean }, studioId: string): boolean {
  return config.reservasMenu && reservasWhatsappAutorizadas(process.env.WHATSAPP_RESERVAS_ACTIVO, studioId);
}

/** Lo anterior y además que el plan del estudio lo incluya. Sin poder leer el plan, lanza: «no lo sé» no es «sin plan». */
export async function menuDisponible(admin: SupabaseClient, config: { reservasMenu: boolean }, studioId: string): Promise<boolean> {
  if (!reservasWhatsappActivas(config, studioId)) return false;
  const { data, error } = await admin.from('studios').select(COLUMNAS_PLAN).eq('id', studioId).maybeSingle();
  if (error) throw new Error(`whatsapp: plan del estudio: ${error.message}`);
  return tieneFeature(planDeFila(data), 'chatWhatsapp');
}

/** Cupo del mes gastado: una vez por chat y mes, el enlace para seguir en la app. No se le habla de cupos. */
export async function avisarCupoAgotado(
  admin: SupabaseClient, studioId: string, creds: WhatsAppCredenciales, destino: string, baseUrl: string,
): Promise<void> {
  const { data } = await admin.from('studios').select('slug').eq('id', studioId).maybeSingle();
  const slug = data?.slug as string | null | undefined;
  if (!slug) return;
  await enviarAcciones(admin, studioId, creds, destino, `tope:${mesFacturacion(new Date())}:${hashDestino(destino)}`, [{
    t: 'enlace', texto: 'Ahora mismo no podemos seguir por aquí. Puedes reservar y cancelar en la app del estudio.',
    boton: 'Entrar en mi app', url: urlAbsoluta(baseUrl, rutaApp(slug)),
  }]);
}

export interface EntradaReservas {
  studioId: string;
  creds: WhatsAppCredenciales;
  mensaje: MensajeEntrante;
  contacto: Contacto;
  baseUrl: string;
  /** Lo que el webhook no pudo enviar al estudio: quién avisa del «hablar con el estudio». */
  avisarConsulta: (p: { contacto: Contacto; nombre: string; verificada: boolean }) => Promise<void>;
}

type Socia = { id: string; nombre: string | null; authUserId: string | null };

// ── Identidad ────────────────────────────────────────────────────────────────────────────────────
/**
 * Quién es, dentro de ESTE estudio. Solo vale lo que la persona confirmó con un enlace de un solo uso y su sesión, sobre el
 * identificador estable que Meta da por persona (BSUID). Un teléfono puede acabar en otras manos: sin BSUID no se reconoce a
 * nadie. Y la ficha tiene que seguir en la lista de las verificadas por el estudio.
 */
export async function identificar(admin: SupabaseClient, studioId: string, c: Contacto): Promise<Socia | 'sin-identificar'> {
  if (!c.bsuid) return 'sin-identificar';
  const { data: filas, error } = await admin.from('whatsapp_identidades').select('socio_id, origen')
    .eq('studio_id', studioId).in('contacto_ref', [refBsuid(c.bsuid)]);
  if (error) throw new Error(`whatsapp: identidades: ${error.message}`);
  const confirmada = vinculosFiables(filas ?? [])[0];
  if (!confirmada || !fichaVerificada(process.env.WHATSAPP_VINCULACION_FICHAS, confirmada.socio_id as string)) return 'sin-identificar';
  return (await fichaVigente(admin, studioId, confirmada.socio_id as string)) ?? 'sin-identificar';
}

/**
 * Meta avisa de un cambio de número o de usuario, o la persona pide la baja: esas confirmaciones se borran. Sin la tabla (el
 * chat de reservas nunca se activó) no hay nada que retirar; cualquier otro fallo lanza.
 */
export async function anularPorAvisoDeMeta(admin: SupabaseClient, studioId: string, refs: string[]): Promise<void> {
  if (!refs.length) return;
  const { error } = await admin.from('whatsapp_identidades').delete().eq('studio_id', studioId).in('contacto_ref', refs);
  if (error && !sinTabla(error)) throw new Error(`whatsapp: anular identidades: ${error.message}`);
}
const sinTabla = (e: { code?: string }) => e.code === '42P01' || e.code === 'PGRST205';

/**
 * La baja que escribe la persona. Si Meta no manda su BSUID, el vínculo no se puede buscar por el contacto: se retiran los de
 * las fichas que hoy tienen ese número (puede retirar de más; volver a unirlo es un enlace). Si la ficha ya cambió de teléfono no se
 * encuentra, y por eso ahí no se le asegura nada.
 */
export async function retirarPorBaja(admin: SupabaseClient, studioId: string, c: Contacto): Promise<void> {
  await anularPorAvisoDeMeta(admin, studioId, refsDeBusqueda(c));
  if (c.bsuid || !c.telefono) return;
  const fichas = await fichasConElNumero(admin, studioId, c.telefono);
  if (!fichas.length) return;
  const { error } = await admin.from('whatsapp_identidades').delete().eq('studio_id', studioId).in('socio_id', fichas);
  if (error && !sinTabla(error)) throw new Error(`whatsapp: baja: ${error.message}`);
}

/** Con menos de 9 cifras no se busca: un patrón corto o vacío casaría con cualquiera. */
async function fichasConElNumero(admin: SupabaseClient, studioId: string, telefono: string): Promise<string[]> {
  const cifras = telefono.replace(/\D/g, '').slice(-9);
  if (cifras.length < 9) return [];
  const { data, error } = await admin.from('socios').select('id, telefono')
    .eq('studio_id', studioId).ilike('telefono', `%${cifras.split('').join('%')}%`);
  if (error) throw new Error(`whatsapp: fichas: ${error.message}`);
  return (data ?? []).filter((x) => telefonoE164(x.telefono as string) === telefono).map((x) => x.id as string);
}

async function fichaVigente(admin: SupabaseClient, studioId: string, socioId: string): Promise<Socia | null> {
  const { data } = await admin.from('socios').select('id, nombre, auth_user_id')
    .eq('id', socioId).eq('studio_id', studioId).is('borrado_en', null).maybeSingle();
  return data ? { id: data.id as string, nombre: (data.nombre as string | null) ?? null, authUserId: (data.auth_user_id as string | null) ?? null } : null;
}

async function crearVinculacion(admin: SupabaseClient, studioId: string, c: Contacto, baseUrl: string): Promise<string> {
  const token = tokenVinculacion(c.telefono);
  const { error } = await admin.from('whatsapp_vinculaciones').insert({
    // Se confirma el BSUID cuando Meta lo da: es de la persona, no del número.
    id: `wv-${uid()}`, studio_id: studioId, contacto_ref: c.bsuid ? refBsuid(c.bsuid) : c.ref, token_hash: hashToken(token),
    expira_en: expiraEn(Date.now(), MINUTOS_VINCULACION).toISOString(),
  });
  if (error) throw new Error(`whatsapp: vinculación: ${error.message}`);
  return urlAbsoluta(baseUrl, rutaVincular(token));
}

/** Lo que queda por actividad en sus cuotas repartidas, con la MISMA cuenta que decide si puede reservar. */
async function saldoReparto(admin: SupabaseClient, studioId: string, socioId: string): Promise<SaldoActividad[]> {
  const { data: sus, error } = await admin.from('suscripciones').select('id')
    .eq('studio_id', studioId).eq('socio_id', socioId).eq('estado', 'ACTIVA');
  if (error) throw new Error(`whatsapp: cuotas: ${error.message}`);
  const filas: { tipos: string[]; sesiones: number; usadas: number; hasta: string }[] = [];
  for (const s of sus ?? []) {
    const r = await admin.rpc('saldo_cuota_reparto', { p_studio_id: studioId, p_suscripcion_id: s.id as string });
    if (r.error) throw new Error(`whatsapp: saldo: ${r.error.message}`);
    filas.push(...((r.data ?? []) as typeof filas));
  }
  if (!filas.length) return [];
  const { data: tipos, error: errorTipos } = await admin.from('tipos_clase').select('id, nombre')
    .eq('studio_id', studioId).in('id', filas.flatMap((f) => f.tipos));
  if (errorTipos) throw new Error(`whatsapp: tipos: ${errorTipos.message}`);
  const nombre = new Map((tipos ?? []).map((t) => [t.id as string, t.nombre as string]));
  return filas.map((f) => ({
    actividad: f.tipos.map((id) => nombre.get(id)).filter(Boolean).join(' y ') || 'tus clases',
    quedan: Math.max(0, f.sesiones - f.usadas), hasta: f.hasta,
  }));
}

// ── Clases con plaza real ───────────────────────────────────────────────────────────────────────
// «Con plaza real» = lo que decide el MISMO motor que reserva (`comprobarPlazaAntesDeCobrar`: aforo efectivo, plazas apartadas,
// averías, topes de ella): lo que sale en una lista es lo que se podrá reservar o pagar. Fallo al comprobar = no se ofrece.
const SIN_PLAZA = new Set(['llena-con-espera', 'aforo-lleno', 'estudio-cerrado', 'sesion-no-encontrada', 'ya-reservada', 'conflicto-horario', 'error']);

async function clasesProximas(admin: SupabaseClient, studioId: string, limite: number): Promise<Clase[]> {
  const { data: ses } = await admin.from('sesiones').select('id, inicio, tipo_clase_id, sala_id')
    .eq('studio_id', studioId).eq('cancelada', false)
    .gt('inicio', new Date().toISOString()).lt('inicio', new Date(Date.now() + HORIZONTE_DIAS * 86_400_000).toISOString())
    .order('inicio', { ascending: true }).limit(limite);
  const filas = ses ?? [];
  const tipoIds = [...new Set(filas.map((s) => s.tipo_clase_id as string | null).filter((x): x is string => !!x))];
  const salaIds = [...new Set(filas.map((s) => s.sala_id as string | null).filter((x): x is string => !!x))];
  const [tipos, salas, st] = await Promise.all([
    tipoIds.length ? admin.from('tipos_clase').select('id, nombre').eq('studio_id', studioId).in('id', tipoIds) : { data: [] },
    salaIds.length ? admin.from('salas').select('id, nombre').eq('studio_id', studioId).in('id', salaIds) : { data: [] },
    admin.from('studios').select('direccion, ciudad').eq('id', studioId).maybeSingle(),
  ]);
  const nombreTipo = new Map((tipos.data ?? []).map((t) => [t.id as string, t.nombre as string]));
  const nombreSala = new Map((salas.data ?? []).map((s) => [s.id as string, s.nombre as string]));
  const lugar = [st.data?.direccion, st.data?.ciudad].filter(Boolean).join(', ') || null;
  return filas
    .filter((s) => s.tipo_clase_id)
    .map((s) => {
      const sala = s.sala_id ? nombreSala.get(s.sala_id as string) ?? null : null;
      return {
        sesionId: s.id as string, tipoId: s.tipo_clase_id as string, tipo: nombreTipo.get(s.tipo_clase_id as string) ?? 'Clase',
        inicioISO: s.inicio as string, ubicacion: [sala, lugar].filter(Boolean).join(' · ') || null,
      };
    });
}

async function conPlazaReal(admin: SupabaseClient, studioId: string, socioId: string, cand: Clase[]): Promise<Clase[]> {
  const out: Clase[] = [];
  for (let i = 0; i < cand.length; i += 8) {
    const trozo = cand.slice(i, i + 8);
    const rs = await Promise.all(trozo.map((c) => comprobarPlazaAntesDeCobrar(admin, { studioId, sesionId: c.sesionId, socioId, email: null, spotId: null, conCompra: true })));
    trozo.forEach((c, k) => { const r = rs[k]; if (r.ok || !SIN_PLAZA.has(r.codigo)) out.push(c); });
  }
  return out;
}

// ── Puertas (lo que impide EMPEZAR por aquí) ────────────────────────────────────────────────────
async function puertaCerrada(admin: SupabaseClient, studioId: string, socioId: string, modo: Modo, sesionId: string): Promise<PuertaCerrada | null> {
  if (await bloqueoPorSuspension(studioId)) return 'cerrado';
  const { data: st } = await admin.from('studios').select('pagina_publica_oculta').eq('id', studioId).maybeSingle();
  // Con la página oculta no se reserva desde fuera de Tentare (decisión ya tomada para el widget): tampoco por aquí.
  if (!st || st.pagina_publica_oculta) return 'cerrado';
  if (await bloqueoPorPreguntasAlta(studioId, socioId, 'reservar')) return 'preguntas';
  const firma = modo === 'r' ? await bloqueoPorFirmaAcuerdos(studioId, socioId, sesionId) : await bloqueoPorFirmaEnTanda(studioId, socioId, sesionId);
  if (firma) {
    const cuerpo = (await firma.json().catch(() => null)) as { codigo?: string } | null;
    return cuerpo?.codigo === CODIGO_FALTA_FIRMA ? 'firma' : 'cerrado';
  }
  return null;
}

// ── Pago: enlace al checkout web ligado a alumna + clase + tarifa ──────────────────────────────
async function ofrecerPago(admin: SupabaseClient, c: { studioId: string; socia: Socia; contacto: Contacto; baseUrl: string }, sesionId: string): Promise<OfertaPago> {
  const nada = (motivo: string): OfertaPago => ({ tipo: 'no-disponible', motivo });
  const plaza = await comprobarPlazaAntesDeCobrar(admin, { studioId: c.studioId, sesionId, socioId: c.socia.id, email: null, spotId: null, conCompra: true });
  if (!plaza.ok) return nada(plaza.error);
  const [{ data: ses }, { data: planRows }] = await Promise.all([
    admin.from('sesiones').select('inicio, tipo_clase_id, precio_puntual').eq('id', sesionId).eq('studio_id', c.studioId).maybeSingle(),
    admin.from('planes_tarifa').select('*').eq('studio_id', c.studioId),
  ]);
  if (!ses) return nada('No encuentro esa clase.');
  const planes = await hidratarTiposDePlanes(admin as never, c.studioId, ((planRows ?? []) as RowPlanesTarifa[]).map(mapPlanTarifa));
  const tipoClaseId = (ses.tipo_clase_id as string | null) ?? null;
  const plan = planDeClaseSuelta(planes, tipoClaseId);
  if (!plan) return nada('Esta clase no se puede pagar online.');
  if (caducaAntesDeLaClase(plan, ses.inicio as string)) return nada('La clase suelta caducaría antes de ese día: podrás pagarla más cerca de la fecha.');
  const precioPuntual = ses.precio_puntual as number | null;
  if (typeof precioPuntual === 'number' && precioPuntual > 0 && tienePrecioEspecial(precioPuntual, plan)) {
    return nada('Esta clase tiene un precio especial: se reserva en el estudio.');
  }
  if (Number(plan.precio) < IMPORTE_MINIMO_EUR) return nada('Este importe es demasiado bajo para pagarlo online.');
  const importeCentimos = Math.round(Number(plan.precio) * 100);
  const token = nuevoToken();
  const expira = expiraEn(Date.now(), MINUTOS_ENLACE_PAGO);
  const { error } = await admin.from('whatsapp_enlaces_pago').insert({
    id: `wp-${uid()}`, studio_id: c.studioId, socio_id: c.socia.id, sesion_id: sesionId, plan_id: plan.id,
    // El mismo identificador que se unió a la ficha: tras su baja, este enlace deja de valer aunque queden otros vínculos.
    contacto_ref: c.contacto.bsuid ? refBsuid(c.contacto.bsuid) : c.contacto.ref, token_hash: hashToken(token), importe_centimos: importeCentimos, expira_en: expira.toISOString(),
  });
  if (error) throw new Error(`whatsapp: enlace de pago: ${error.message}`);
  return { tipo: 'enlace', url: urlAbsoluta(c.baseUrl, rutaPagar(token)), importeCentimos, expira };
}

// ── Puertos ─────────────────────────────────────────────────────────────────────────────────────
function puertos(admin: SupabaseClient, e: EntradaReservas, estudio: { nombre: string; slug: string | null }, socia: Socia): Puertos {
  const urlApp = estudio.slug ? urlAbsoluta(e.baseUrl, rutaApp(estudio.slug)) : null;
  const misReservas = async (): Promise<ReservaMia[]> => {
    const { data, error } = await admin.from('reservas').select('id, sesion_id, estado')
      .eq('studio_id', e.studioId).eq('socio_id', socia.id).in('estado', ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION']);
    if (error) throw new Error(`whatsapp: reservas: ${error.message}`);
    const porSesion = new Map((data ?? []).map((r) => [r.sesion_id as string, r]));
    if (!porSesion.size) return [];
    return (await clasesDe(admin, e.studioId, [...porSesion.keys()]))
      .sort((a, b) => a.inicioISO.localeCompare(b.inicioISO))
      .map((clase) => {
        const r = porSesion.get(clase.sesionId)!;
        return { reservaId: r.id as string, clase, enEspera: r.estado === 'LISTA_ESPERA', porAprobar: r.estado === 'PENDIENTE_APROBACION' };
      });
  };
  return {
    controles: controlesWhatsapp(process.env, e.studioId),
    misReservas,
    async anular(reservaId) {
      const r = await cancelarReservaPublica({ studioId: e.studioId, reservaId, socioId: socia.id, authUserId: socia.authUserId });
      if ('error' in r) return { ok: false, error: String(r.error) };
      return { ok: true, tardia: r.tardia === true, bonoDevuelto: r.bonoDevuelto === true };
    },
    async bonos() {
      const hoy = hoyEnEstudio();
      const { data, error } = await admin.from('suscripciones')
        .select('sesiones_restantes, fecha_fin, bolsas, planes_tarifa(nombre, tipo, reparto_sesiones)')
        .eq('studio_id', e.studioId).eq('socio_id', socia.id).eq('estado', 'ACTIVA');
      if (error) throw new Error(`whatsapp: bonos: ${error.message}`);
      return (data ?? []).flatMap((s) => {
        const plan = [s.planes_tarifa].flat()[0] as { nombre?: string; tipo?: string; reparto_sesiones?: unknown[] | null } | undefined;
        const fin = (s.fecha_fin as string | null) ?? null;
        if (!plan?.nombre || (fin && fin.slice(0, 10) < hoy)) return [];
        const cuota = plan.tipo === 'MENSUAL';
        return [{
          nombre: plan.nombre,
          quedan: cuota ? null : (s.sesiones_restantes as number | null),
          // En una cuota `fecha_fin` es el próximo cobro, no una caducidad.
          caducaEl: cuota ? null : fin,
          repartido: !!plan.reparto_sesiones?.length || Array.isArray(s.bolsas),
        }];
      });
    },
    saldoReparto: () => saldoReparto(admin, e.studioId, socia.id),
    async detalle(sesionId) {
      const [c, pol, ses, reparto] = await Promise.all([
        previsualizarReservaPublica(admin, { studioId: e.studioId, socioId: socia.id, sesionId }),
        admin.from('studios').select('cancelacion_ventana_horas').eq('id', e.studioId).maybeSingle(),
        admin.from('sesiones').select('tipos_clase(ventana_cancelacion_horas)').eq('id', sesionId).eq('studio_id', e.studioId).maybeSingle(),
        saldoReparto(admin, e.studioId, socia.id),
      ]);
      if (pol.error || ses.error) throw new Error(`whatsapp: plazo: ${(pol.error ?? ses.error)?.message}`);
      const tipo = [ses.data?.tipos_clase].flat()[0] as { ventana_cancelacion_horas?: number | null } | undefined;
      // Misma herencia que el motor: la del tipo de clase o, sin ella, la del estudio (12 h de serie).
      const plazoHoras = tipo?.ventana_cancelacion_horas ?? (pol.data?.cancelacion_ventana_horas as number | null) ?? 12;
      return { cobertura: c.puede ? { puede: true, ...c.paga } : c, plazoHoras, reparto };
    },
    estudio: { nombre: estudio.nombre, urlApp },
    socia: { nombre: socia.nombre },
    async clasesConPlaza() {
      return conPlazaReal(admin, e.studioId, socia.id, await clasesProximas(admin, e.studioId, MAX_CANDIDATAS));
    },
    async clasesParaFija() { return clasesProximas(admin, e.studioId, 60); },
    async clase(sesionId) { return (await clasesDe(admin, e.studioId, [sesionId]))[0] ?? null; },
    puerta: (modo, sesionId) => puertaCerrada(admin, e.studioId, socia.id, modo, sesionId),
    async reservar(sesionId, o): Promise<ResultadoReserva> {
      const r = await crearReservaPublica({
        studioId: e.studioId, sesionId, socioId: socia.id, authUserId: socia.authUserId, soloSiHayPlaza: !o.permitirEspera,
        reservaId: `${PREFIJO_RESERVA_WHATSAPP}${uid()}`,
      });
      if ('error' in r) return { ok: false, codigo: String((r as { codigo?: string }).codigo ?? 'error'), error: String(r.error ?? 'error') };
      const gastado = (r as { gastado?: { nombre: string; quedan: number | null } }).gastado;
      return { ok: true, estado: String((r as { estado?: string }).estado ?? 'CONFIRMADA'), ...(gastado ? { gastado } : {}) };
    },
    ofrecerPago: (sesionId) => ofrecerPago(admin, { studioId: e.studioId, socia, contacto: e.contacto, baseUrl: e.baseUrl }, sesionId),
    async permiteEspera(sesionId) {
      // La misma regla que aplica el motor al reservar (override por tipo de clase sobre el ajuste del estudio): se pregunta
      // con la comprobación común y no con una copia de la regla.
      const r = await comprobarPlazaAntesDeCobrar(admin, { studioId: e.studioId, sesionId, socioId: socia.id, email: null, spotId: null, conCompra: true });
      return !r.ok && r.codigo === 'llena-con-espera';
    },
    async solicitarFija(sesionId) {
      const r = await solicitarPlazaFijaAlumna(admin, { studioId: e.studioId, socioId: socia.id, sesionId });
      if ('error' in r) return { ok: false, error: r.error };
      return { ok: true, resuelta: r.resuelta === true, mensaje: typeof r.mensaje === 'string' ? r.mensaje : undefined };
    },
    async info() {
      const esc = await escaparateInfo(admin, e.studioId, estudio.slug, e.baseUrl);
      return esc;
    },
    async pausarParaHumano() {
      await pausar(admin, e.studioId, refsDeBusqueda(e.contacto));
      // Sin identificar llega una ficha vacía (`id: ''`).
      await e.avisarConsulta({ contacto: e.contacto, nombre: socia.nombre ?? 'Alumna', verificada: socia.id !== '' });
      return { avisado: true };
    },
  };
}

async function clasesDe(admin: SupabaseClient, studioId: string, ids: string[]): Promise<Clase[]> {
  const { data: ses, error } = await admin.from('sesiones').select('id, inicio, tipo_clase_id, sala_id, cancelada')
    .eq('studio_id', studioId).in('id', ids);
  // Un fallo al leer no es «no tienes clases».
  if (error) throw new Error(`whatsapp: clases: ${error.message}`);
  const filas = (ses ?? []).filter((s) => !s.cancelada && s.tipo_clase_id && new Date(s.inicio as string).getTime() > Date.now());
  if (!filas.length) return [];
  const [{ data: tipos }, { data: salas }, { data: st }] = await Promise.all([
    admin.from('tipos_clase').select('id, nombre').eq('studio_id', studioId).in('id', filas.map((s) => s.tipo_clase_id as string)),
    admin.from('salas').select('id, nombre').eq('studio_id', studioId),
    admin.from('studios').select('direccion, ciudad').eq('id', studioId).maybeSingle(),
  ]);
  const lugar = [st?.direccion, st?.ciudad].filter(Boolean).join(', ') || null;
  return filas.map((s) => ({
    sesionId: s.id as string, tipoId: s.tipo_clase_id as string,
    tipo: (tipos ?? []).find((t) => t.id === s.tipo_clase_id)?.nombre as string ?? 'Clase', inicioISO: s.inicio as string,
    ubicacion: [(salas ?? []).find((x) => x.id === s.sala_id)?.nombre as string | undefined, lugar].filter(Boolean).join(' · ') || null,
  }));
}

/** «Horarios y tarifas»: lo que ya es público en su página. Con la página cerrada, nada (mismo criterio que el escaparate). */
async function escaparateInfo(admin: SupabaseClient, studioId: string, slug: string | null, baseUrl: string) {
  const vacio = { proximas: [] as Clase[], tarifas: [] as { nombre: string; precio: string; detalle: string | null }[], enlace: null as string | null };
  const { data: st, error } = await admin.from('studios').select('pagina_publica_oculta, pagina_publica_clave_hash, bonos_combinados_venta_abierta').eq('id', studioId).maybeSingle();
  if (error || !st || st.pagina_publica_oculta || st.pagina_publica_clave_hash) return vacio;
  if (await bloqueoPorSuspension(studioId)) return vacio;
  if ((await estudiosEnPausa(admin, studioId)).has(studioId)) return vacio;
  const [proximas, planes] = await Promise.all([
    clasesProximas(admin, studioId, 5),
    admin.from('planes_tarifa').select('nombre, precio, tipo, sesiones, activo, es_prueba, archivado_en, reparto_sesiones').eq('studio_id', studioId),
  ]);
  return {
    proximas,
    tarifas: tarifasPublicas(conVentaCerrada(planes.data ?? [], st.bonos_combinados_venta_abierta).filter((p) => !p.archivado_en).map((p) => ({
      nombre: p.nombre as string, precio: Number(p.precio), tipo: p.tipo as string,
      sesiones: p.sesiones as number | null, activo: p.activo === true, esPrueba: p.es_prueba === true,
    }))).slice(0, 5),
    enlace: slug ? urlAbsoluta(baseUrl, rutaPaginaReservas(slug)) : null,
  };
}

// ── Enviar lo que decidió el motor, una sola vez cada mensaje ───────────────────────────────────
export async function enviarAcciones(
  admin: SupabaseClient, studioId: string, creds: WhatsAppCredenciales, destino: string, claveBase: string, acciones: Accion[],
): Promise<void> {
  const almacen = almacenSalidasSupabase(admin, studioId, hashDestino(destino));
  for (let i = 0; i < acciones.length; i++) {
    const a = acciones[i];
    const r = await enviarUnaVez(almacen, `${claveBase}:${i}`, uid(), () => {
      switch (a.t) {
        case 'texto': return enviarWhatsAppTexto(creds, destino, a.texto);
        case 'botones': return enviarWhatsAppBotones(creds, destino, a.texto, a.botones);
        case 'lista': return enviarWhatsAppLista(creds, destino, a.texto, a.boton, a.filas, a.seccion);
        case 'enlace': return enviarWhatsAppEnlace(creds, destino, a.texto, a.boton, a.url);
      }
    });
    // Un envío incierto o fallido corta la secuencia: lo siguiente podría llegar sin lo anterior. Sin cuerpo ni número en el log.
    if (r.tipo === 'fallido') {
      Sentry.captureMessage('[whatsapp reservas] un envío no se ha podido confirmar', { level: 'warning', extra: { studioId, clase: r.clase, accion: a.t } });
      return;
    }
  }
}

// ── Punto de entrada ────────────────────────────────────────────────────────────────────────────
/**
 * Atiende UN mensaje con el menú de reservas. Nunca lanza (un 500 haría que Meta reintentara el mensaje). Con el menú
 * encendido NADA sigue por el chat anterior: sus botones viejos abren este menú.
 */
export async function atenderReservasWhatsApp(admin: SupabaseClient, e: EntradaReservas): Promise<void> {
  const claveMsg = `msg:${e.mensaje.id ?? uid()}`;
  try {
    const { data: st } = await admin.from('studios').select('nombre, slug').eq('id', e.studioId).maybeSingle();
    const estudio = { nombre: (st?.nombre as string | undefined) ?? 'tu estudio', slug: (st?.slug as string | null | undefined) ?? null };
    const paso: Paso = pasoDeMensaje(e.mensaje) ?? (e.mensaje.type === 'text' ? pasoDeTexto(e.mensaje.text?.body ?? '') : { t: 'menu' });

    // La baja ya la ha aplicado el webhook antes de contestar el 200; aquí solo se le cuenta.
    if (e.mensaje.type === 'text' && esBaja(e.mensaje.text?.body)) {
      await enviarAcciones(admin, e.studioId, e.creds, e.contacto.destino, claveMsg, [
        { t: 'texto', texto: e.contacto.bsuid
          ? 'Hecho. Este WhatsApp ya no está unido a tu ficha.'
          : 'He recibido tu baja, pero no puedo confirmar que esté aplicada: pídesela también al estudio.' },
      ]);
      return;
    }

    const socia = await identificar(admin, e.studioId, e.contacto);

    if (socia === 'sin-identificar') {
      // Sin identificar: lo público (menú, horarios y tarifas) y hablar con el estudio. Nada de saldos ni reservas.
      let acciones: Accion[];
      if (paso.t === 'menu') acciones = [menuAccion(null, estudio.nombre, controlesWhatsapp(process.env, e.studioId))];
      else if (paso.t === 'info' || paso.t === 'humano') {
        const anonimo: Socia = { id: '', nombre: null, authUserId: null };
        const p = puertos(admin, e, estudio, anonimo);
        acciones = await responder(paso, p);
      } else if (!e.contacto.bsuid || !e.contacto.telefono) {
        // Sin las dos cosas no se puede comprobar quién es: no se ofrece un enlace que no iba a servir.
        acciones = [{ t: 'texto', texto: 'Por aquí no puedo comprobar que eres tú. Mira y gestiona tus reservas en la app del estudio.' }];
      } else {
        const url = await crearVinculacion(admin, e.studioId, e.contacto, e.baseUrl);
        acciones = [{
          t: 'enlace', boton: 'Confirmar que soy yo', url,
          texto: `Para reservar necesito saber quién eres en ${estudio.nombre}. Entra con tu cuenta del estudio desde este enlace (caduca en ${MINUTOS_VINCULACION} min y solo sirve una vez). Después vuelve aquí.`,
        }];
      }
      await enviarAcciones(admin, e.studioId, e.creds, e.contacto.destino, claveMsg, acciones);
      return;
    }

    const acciones = await responder(paso, puertos(admin, e, estudio, socia));
    await enviarAcciones(admin, e.studioId, e.creds, e.contacto.destino, claveMsg, acciones);
  } catch (err) {
    // Nunca el cuerpo ni el número en el log: son datos personales de la alumna.
    Sentry.captureException(err, { tags: { area: 'whatsapp', paso: 'reservas-menu' } });
    await enviarAcciones(admin, e.studioId, e.creds, e.contacto.destino, `${claveMsg}:fallo`, [{ t: 'texto', texto: T.fallo }]).catch(() => undefined);
  }
}

// ── Para el endpoint de WhatsApp Flows ───────────────────────────────────────────────────────────
/**
 * Las clases con plaza REAL que se le enseñan a esta persona en un Flow. null si el estudio no tiene el menú encendido o ella no
 * está identificada (un Flow nunca enseña nada a quien no se ha identificado). Lo que elija vuelve como `sesion_id` y el motor lo
 * revalida todo igual que con una lista: el Flow no autoriza nada.
 */
export async function clasesParaFlow(admin: SupabaseClient, studioId: string, contactoRef: string): Promise<Clase[] | null> {
  const wa = whatsappDelEstudio(await dbGetIntegracionConfig(studioId, 'WHATSAPP'));
  if (!wa || !await menuDisponible(admin, wa, studioId)) return null;
  let c: Contacto;
  if (contactoRef.startsWith('tel:+')) c = { ref: contactoRef, telefono: contactoRef.slice(4), bsuid: null, destino: contactoRef.slice(4) };
  else if (contactoRef.startsWith('bsuid:')) c = { ref: contactoRef, telefono: null, bsuid: contactoRef.slice(6), destino: contactoRef };
  else return null;
  const socia = await identificar(admin, studioId, c);
  if (socia === 'sin-identificar') return null;
  return conPlazaReal(admin, studioId, socia.id, await clasesProximas(admin, studioId, MAX_CANDIDATAS));
}
