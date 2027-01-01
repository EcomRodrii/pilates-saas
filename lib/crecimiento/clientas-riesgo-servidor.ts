// La mitad de servidor de «Clientas en riesgo» (clientas-riesgo.ts, que es pura):
// lee los hechos de AHORA (no el snapshot, que puede ser de ayer) y devuelve la lista.
// Solo lee: aquí no se escribe a nadie ni se guarda nada.
//
// Va con service-role, sin RLS: el estudio sale siempre de la sesión de quien pide
// y cada consulta se acota a él. TODAS lanzan si no pueden leer: una lista a medias
// diría «no hay nadie en riesgo» cuando lo que hay es un fallo.
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { cargarClientasServidor, todasLasFilas, type Pagina } from '@/lib/clientas/estado-servidor';
import { leerSinMarketing } from '@/lib/privacidad/sin-marketing';
import { esSinComprobar } from '@/lib/asistencia/sin-comprobar';
import { hoyEnEstudio, masDias } from '@/lib/utils';
import type { EstadoClienta } from '@/lib/clientas/estado';
import type { TipoPlan } from '@/lib/types';
import {
  DIAS_AHORA, DIAS_ANTES, diasDe, ordenarRiesgo, registroDeAsistencia, riesgoDeClienta,
  type ClasePasada, type PlanVigente, type Riesgo,
} from './clientas-riesgo.ts';

const MS_DIA = 86400000;
/** Hasta dónde se busca su próxima clase. */
const DIAS_PROXIMA = 60;
const DESDE_SIEMPRE = '2000-01-01';
/** Un contacto apuntado más antiguo ya no dice nada de hoy (la misma ventana que el motor). */
const DIAS_CONTACTO = 90;
/** Las propuestas del motor que son «escríbele a quien ha dejado de venir». */
const TIPOS_PROPUESTA = ['RECUPERAR_SOCIA', 'ENVIAR_REACTIVACION'];

/** Por qué no hay que escribirle, aunque esté en riesgo. */
export type NoEscribir = 'no-contactar' | 'no-quiere-seguir';

export interface ClientaEnRiesgo {
  socioId: string;
  nombre: string;
  estado: EstadoClienta;
  riesgo: Riesgo;
  noEscribir: NoEscribir | null;
  /** Último contacto que apuntó el equipo en su ficha (90 días). ISO. */
  ultimoContacto: string | null;
  /** La propuesta del motor que ya espera su visto bueno: se aprueba allí, no se crea otra. */
  propuestaId: string | null;
}

export interface ListaRiesgo {
  /** false = el estudio no está pasando lista: no se puede saber quién ha dejado de venir. */
  hayRegistro: boolean;
  clientas: ClientaEnRiesgo[];
  /** Se opusieron o limitaron el uso de sus datos (arts. 21 y 18 RGPD): no se han mirado. */
  sinAnalizar: number;
}

async function filas<T>(que: string, pagina: (d: number, h: number) => unknown): Promise<T[]> {
  const r = await todasLasFilas<T>((d, h) => pagina(d, h) as Pagina<T>);
  if (r.error) throw new Error(`clientas-riesgo: no se ha podido leer ${que}: ${r.error.message}`);
  return r.data;
}

function porClienta<T extends { socio_id: string | null }>(lista: readonly T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of lista) {
    if (!x.socio_id) continue;
    const suyas = m.get(x.socio_id);
    if (suyas) suyas.push(x); else m.set(x.socio_id, [x]);
  }
  return m;
}

export async function clientasEnRiesgo(studioId: string, ahora: Date): Promise<ListaRiesgo> {
  const admin = requireSupabaseAdmin();
  const hoy = hoyEnEstudio(ahora);
  const ahoraIso = ahora.toISOString();
  // Un día de más: la ventana es de días del estudio y aquí se corta por instante.
  const desde = new Date(ahora.getTime() - (DIAS_AHORA + DIAS_ANTES + 1) * MS_DIA).toISOString();
  const hasta = new Date(ahora.getTime() + DIAS_PROXIMA * MS_DIA).toISOString();
  const desdeContacto = new Date(ahora.getTime() - DIAS_CONTACTO * MS_DIA).toISOString();

  type FReserva = { socio_id: string | null; estado: string; asistencia_origen: string | null; sesiones: { inicio: string } };
  type FSus = { socio_id: string | null; plan_id: string | null; estado: string; fecha_inicio: string; fecha_fin: string | null; sesiones_restantes: number | null; baja_al_vencer: boolean | null; derechos_desde: string | null };
  type FFicha = { id: string; nombre: string | null; apellidos: string | null };
  type FContacto = { socio_id: string | null; creado_en: string; resultado: string | null };
  type FPausa = { socio_id: string | null; desde: string; vuelve_el: string | null; finalizada_el: string | null };
  type FCongelada = { desde: string; hasta: string | null; suscripciones: { socio_id: string | null } };
  type FVeto = { socio_id: string | null; expira_en: string | null };

  const [base, sin, fichas, reservas, suscripciones, planes, cierres, pausas, congeladas, contactos, vetos, propuestas] = await Promise.all([
    cargarClientasServidor(admin, studioId, { ahora }),
    // Oposición y limitación, por la ficha o por solicitud. Si no se puede leer, lanza.
    leerSinMarketing(admin, studioId),
    filas<FFicha>('las fichas', (d, h) => admin.from('socios').select('id, nombre, apellidos')
      .eq('studio_id', studioId).is('borrado_en', null).order('id').range(d, h)),
    filas<FReserva>('las reservas', (d, h) => admin.from('reservas').select('id, socio_id, estado, asistencia_origen, sesiones!inner(inicio, cancelada)')
      .eq('studio_id', studioId).in('estado', ['CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO'])
      .eq('sesiones.cancelada', false).gte('sesiones.inicio', desde).lte('sesiones.inicio', hasta).order('id').range(d, h)),
    filas<FSus>('los planes de cada clienta', (d, h) => admin.from('suscripciones').select('id, socio_id, plan_id, estado, fecha_inicio, fecha_fin, sesiones_restantes, baja_al_vencer, derechos_desde')
      .eq('studio_id', studioId).order('id').range(d, h)),
    filas<{ id: string; tipo: TipoPlan }>('las tarifas', (d, h) => admin.from('planes_tarifa').select('id, tipo').eq('studio_id', studioId).order('id').range(d, h)),
    filas<{ desde: string; hasta: string }>('los cierres', (d, h) => admin.from('cierres_estudio').select('id, desde, hasta').eq('studio_id', studioId).order('id').range(d, h)),
    filas<FPausa>('las pausas', (d, h) => admin.from('pausas_membresia').select('id, socio_id, desde, vuelve_el, finalizada_el')
      .eq('studio_id', studioId).lte('desde', hoy).order('id').range(d, h)),
    // Solo las ya terminadas: con una abierta estaría «Pausada», salvo que tenga otro plan con el que venir.
    filas<FCongelada>('las cuotas congeladas', (d, h) => admin.from('congelaciones').select('id, desde, hasta, suscripciones!inner(socio_id)')
      .eq('studio_id', studioId).not('hasta', 'is', null).order('id').range(d, h)),
    filas<FContacto>('los contactos', (d, h) => admin.from('comunicaciones_socio').select('id, socio_id, creado_en, resultado')
      .eq('studio_id', studioId).eq('tipo', 'contacto').gte('creado_en', desdeContacto).order('id').range(d, h)),
    filas<FVeto>('los «no contactar»', (d, h) => admin.from('memoria_socio').select('id, socio_id, expira_en')
      .eq('studio_id', studioId).eq('clave', 'NO_CONTACTAR_HASTA').eq('activa', true).order('id').range(d, h)),
    filas<{ id: string; socio_id: string | null }>('las propuestas', (d, h) => admin.from('recomendaciones').select('id, socio_id')
      .eq('studio_id', studioId).in('tipo', TIPOS_PROPUESTA).eq('estado', 'PENDIENTE').gt('expira_en', ahoraIso).order('id').range(d, h)),
  ]);
  if (!base) throw new Error('clientas-riesgo: no se ha podido leer el estado de las clientas');

  const cerrados = diasDe(cierres, DESDE_SIEMPRE, hoy);
  const registroDesde = registroDeAsistencia(
    reservas.filter(r => r.estado === 'ASISTIDA' && r.sesiones.inicio <= ahoraIso).map(r => hoyEnEstudio(new Date(r.sesiones.inicio))), hoy, cerrados,
  );
  const sinAnalizar = fichas.filter(f => sin.has(f.id)).length;
  if (!registroDesde) return { hayRegistro: false, clientas: [], sinAnalizar };

  const reservasDe = porClienta(reservas);
  const planesDe = porClienta(suscripciones);
  const contactosDe = porClienta(contactos);
  // El día en que vuelve ya puede venir: no es de la pausa.
  const pausasDe = porClienta([
    ...pausas.map(p => ({ socio_id: p.socio_id, desde: p.desde, vuelve: p.finalizada_el ?? p.vuelve_el })),
    ...congeladas.map(p => ({ socio_id: p.suscripciones.socio_id, desde: p.desde, vuelve: p.hasta })),
  ]);
  const tipoDe = new Map(planes.map(p => [p.id, p.tipo]));
  const vetadas = new Set(vetos.filter(v => v.expira_en === null || new Date(v.expira_en) > ahora).map(v => v.socio_id));
  const propuestaDe = new Map(propuestas.map(p => [p.socio_id, p.id]));
  const dia = (iso: string | null | undefined) => (iso ? hoyEnEstudio(new Date(iso)) : null);

  const lista: ClientaEnRiesgo[] = [];
  for (const f of fichas) {
    if (sin.has(f.id)) continue;
    const estado = base.estados.get(f.id);
    if (!estado) continue;
    const hechos = base.hechos.get(f.id);

    const clases: ClasePasada[] = [];
    let proxima: string | null = null;
    for (const r of reservasDe.get(f.id) ?? []) {
      const { inicio } = r.sesiones;
      // Marcada como asistida, vino, aunque la clase no haya empezado (se pasa lista un rato antes).
      if (r.estado === 'ASISTIDA') clases.push({ dia: dia(inicio)!, comprobada: true });
      else if (inicio > ahoraIso) {
        if (r.estado === 'CONFIRMADA' && (!proxima || inicio < proxima)) proxima = inicio;
      }
      // Ya pasada y sin marcar, o cerrada por el barrido: nadie sabe si vino.
      else if (r.estado === 'CONFIRMADA' || esSinComprobar(r.estado, r.asistencia_origen)) clases.push({ dia: dia(inicio)!, comprobada: false });
    }

    // La misma regla que `tieneEntitlementActivo`: vigente y, si no es cuota, con sesiones.
    const vigentes: PlanVigente[] = [];
    const historialPlanes: { inicio: string; fin: string | null }[] = [];
    for (const s of planesDe.get(f.id) ?? []) {
      const tipo = s.plan_id ? tipoDe.get(s.plan_id) : undefined;
      const fin = s.fecha_fin?.slice(0, 10) ?? null;
      const gastado = tipo !== undefined && tipo !== 'MENSUAL' && (s.sesiones_restantes ?? 0) <= 0;
      const inicio = s.fecha_inicio.slice(0, 10);
      // Un bono gastado, o un plan cancelado sin fecha, no se sabe cuándo dejó de servirle:
      // no la cubre más allá de sus clases, que `diasSinPlan` ya mira.
      const abierto = s.estado === 'ACTIVA' || s.estado === 'PAUSADA';
      historialPlanes.push({ inicio, fin: gastado || (!fin && !abierto) ? inicio : fin });
      if (s.estado !== 'ACTIVA' || !tipo || gastado || (fin && fin < hoy) || (s.derechos_desde && s.derechos_desde > hoy)) continue;
      vigentes.push({ tipo, fin, bajaAlVencer: s.baja_al_vencer === true });
    }

    const riesgo = riesgoDeClienta({
      estado: estado.estado, primeraCompra: estado.primeraCompraReal,
      ultimaAsistencia: dia(hechos?.ultimaAsistencia), primeraReserva: dia(hechos?.primeraReserva),
      clases, proximaClase: dia(proxima), planes: vigentes, historialPlanes,
      enPausa: diasDe((pausasDe.get(f.id) ?? []).map(p => ({ desde: p.desde, hasta: p.vuelve ? masDias(p.vuelve, -1) : hoy })), DESDE_SIEMPRE, hoy),
    }, { hoy, registroDesde, cerrados });
    if (!riesgo) continue;

    const contacto = (contactosDe.get(f.id) ?? []).reduce<FContacto | null>((m, c) => (!m || c.creado_en > m.creado_en ? c : m), null);
    lista.push({
      socioId: f.id, nombre: [f.nombre, f.apellidos].filter(Boolean).join(' ').trim(), estado: estado.estado, riesgo,
      noEscribir: vetadas.has(f.id) ? 'no-contactar' : contacto?.resultado === 'NO_QUIERE_SEGUIR' ? 'no-quiere-seguir' : null,
      ultimoContacto: contacto?.creado_en ?? null,
      propuestaId: propuestaDe.get(f.id) ?? null,
    });
  }
  return { hayRegistro: true, clientas: ordenarRiesgo(lista), sinAnalizar };
}
