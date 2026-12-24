'use client';

import type { PausaDeAlumna } from '@/lib/pausas/reglas';
import { catalogo, refrescarAforo } from '@/lib/student/catalogo';
import {
  huellaDeLaSocia, proyectarAlumna, proyectarBonos, proyectarCalendarioClaseFija, proyectarClases, proyectarInstructoras, proyectarPagos, proyectarPlazasFijas, proyectarRecuperaciones, proyectarReservas,
  type CalendarioClaseFija,
} from '@/lib/student/mapeo';
import { horaAhora, hoyISO } from '@/lib/student/formato';
import { pedirCatalogoClasesFijas } from '@/lib/student/clases-fijas-datos';
import { proyectarClasesSueltas, type ClaseSueltaVista } from '@/lib/student/clases-fijas';
import { hoyEnEstudio } from '@/lib/utils';
import { tieneCuotaQueCubre, type PlazaFijaMin } from '@/lib/student/plaza-fija';
import { tarjetasDescubre, type TarjetaDescubre } from '@/lib/student/descubre';
import { catalogoTienda } from '@/lib/student/tienda';
import type { Alumna, Bono, Clase, HuellaSocia, Instructora, Pago, PlazaFijaVista, RecuperacionesVista, Reserva } from '@/lib/student/tipos';
import type { RenovacionPorPagar } from '@/lib/billing/renovacion-sin-tarjeta';

// ────────────────────────────────────────────────────────────────────────────
// ADAPTADOR: las nueve funciones del contrato del paquete de diseño
// (`lib/data/index.ts`), implementadas contra el backend real.
//
// Deliberadamente delgado: cada función es «pide el payload y proyéctalo». La
// traducción de verdad vive en `mapeo.ts`, que es puro y por tanto probable con
// el runner de Node contra un payload REAL — que es lo único que demuestra que
// los nombres de campo son los que el servidor manda y no los que uno supone.
// Ese reparto ya cazó un fallo silencioso: el backend dice `PRINCIPIANTE` y el
// diseño `Iniciación`, así que las cuatro clases se habrían pintado como
// «Todos» sin que nada avisara.
//
// Diferencia con el paquete: todas las funciones llevan `slug`. En el paquete
// el estudio es una constante global; aquí depende de la URL.
//
// ⚠️ Ninguna función de aquí DECIDE nada. No dice si una plaza está libre, si un
// bono cubre una clase o si una cancelación devuelve la sesión: eso lo resuelve
// el servidor. Aquí solo se traduce.
// ────────────────────────────────────────────────────────────────────────────

export async function getClases(slug: string, fecha?: string): Promise<Clase[]> {
  const d = await catalogo(slug);
  return d ? proyectarClases(d, fecha) : [];
}

/**
 * Como `getClases`, más las clases ya terminadas de SUS reservas: para «Mis clases» y el detalle de
 * una reserva (donde se valora). El horario sigue con `getClases`: lo pasado no se reserva.
 */
export async function getClasesConLasMias(slug: string): Promise<Clase[]> {
  const d = await catalogo(slug);
  if (!d) return [];
  const pasadas = d.socia?.sesionesPasadas ?? [];
  return proyectarClases(pasadas.length ? { ...d, sesiones: [...(d.sesiones ?? []), ...pasadas] } : d);
}

/**
 * Como `getClases`, pero con el aforo recién leído de `/api/public/aforo`
 * (ligero, sin PII): para el horario y la hoja de clase, donde las plazas se
 * miran de verdad. El payload pesado sigue viniendo de la caché de 60 s.
 */
export async function getClasesFrescas(slug: string, fecha?: string): Promise<Clase[]> {
  const d = await catalogo(slug);
  if (!d) return [];
  const fresco = await refrescarAforo(slug);
  return proyectarClases(fresco ?? d, fecha);
}

/**
 * «Descubre» — las tarjetas con foto del estudio, del MISMO payload que todo lo
 * demás: ni una petición más por enseñarlas.
 */
export async function getDescubre(slug: string, hoy: string): Promise<TarjetaDescubre[]> {
  const d = await catalogo(slug);
  return d ? tarjetasDescubre(d.bannersPortal, hoy) : [];
}

/**
 * El mensaje destacado del estudio, del MISMO payload: ni una petición más.
 * `null` = no hay franja (sin texto, o el estudio no tiene «Mi app y mi web» v2).
 */
export async function getMensajeDestacado(slug: string): Promise<string | null> {
  const d = await catalogo(slug);
  return d?.mensajeDestacado ?? null;
}

/** Sale del mismo payload: no hay endpoint por id de clase. */
export async function getClase(slug: string, id: string): Promise<Clase | null> {
  const d = await catalogo(slug);
  return d ? proyectarClases(d).find((c) => c.id === id) ?? null : null;
}

export async function getInstructoras(slug: string): Promise<Instructora[]> {
  const d = await catalogo(slug);
  return d ? proyectarInstructoras(d) : [];
}

export async function getReservas(slug: string): Promise<Reserva[]> {
  const d = await catalogo(slug);
  return d ? proyectarReservas(d) : [];
}

export async function getBonos(slug: string): Promise<Bono[]> {
  const d = await catalogo(slug);
  return d ? proyectarBonos(d, Date.now()) : [];
}

export async function getPagos(slug: string): Promise<Pago[]> {
  const d = await catalogo(slug);
  return d ? proyectarPagos(d) : [];
}

/** Sus plazas fijas (todas) y recuperaciones (F2). Del mismo payload. */
/** Ids de sus reservas pagadas con una recuperación. Del mismo payload. */
export async function getReservasConRecuperacion(slug: string): Promise<string[]> {
  const d = await catalogo(slug);
  return (d?.socia?.recuperaciones ?? []).flatMap((r) => (r.estado === 'USADA' && r.usadaEnReservaId ? [r.usadaEnReservaId] : []));
}

/** Sus recuperaciones sin gastar y sin caducar (la misma regla que `evaluar_reserva`). Del mismo payload: 0 peticiones. */
export async function getRecuperacionesVivas(slug: string): Promise<number> {
  const d = await catalogo(slug);
  const hoy = hoyISO();
  return (d?.socia?.recuperaciones ?? []).filter((r) => r.estado === 'DISPONIBLE' && r.caducaEl >= hoy).length;
}

export async function getPlazaFija(slug: string): Promise<{
  plazas: PlazaFijaVista[]; recuperaciones: RecuperacionesVista; calendario: CalendarioClaseFija;
  /** Tiene una cuota vigente (la clase fija va con cuota, no con bono): decide qué se le cuenta sin clase fija. */
  tieneCuota: boolean;
}> {
  const d = await catalogo(slug);
  const ahora = new Date();
  // La hora EN LA ZONA DEL ESTUDIO: `plazas_fijas.hora_inicio` es el horario
  // del estudio, así que compararlo con la hora del móvil desplazaba la
  // «próxima» plaza fija un día entero para quien no esté en hora peninsular.
  const hora = horaAhora(ahora);
  if (!d) return { plazas: [], recuperaciones: { disponibles: 0, proximaCaducidad: null, detalle: [] }, calendario: { plazas: [], sesiones: [], reservas: [] }, tieneCuota: false };
  return {
    plazas: proyectarPlazasFijas(d, hoyISO(ahora), hora), recuperaciones: proyectarRecuperaciones(d, hoyISO(ahora)),
    calendario: proyectarCalendarioClaseFija(d),
    // Sin tipo de clase: «¿le cubre ALGUNA clase?», la misma regla que la ficha (`tieneCuotaQueCubre`).
    tieneCuota: tieneCuotaQueCubre(d.socia?.suscripciones ?? [], d.planesTarifa ?? [], hoyISO(ahora), null),
  };
}

/** Su renovación por pagar a mano (sin tarjeta guardada no se cobra sola). `null` si no hay. */
export async function getPausa(slug: string): Promise<PausaDeAlumna | null> {
  const d = await catalogo(slug);
  return d?.socia?.pausa ?? null;
}

export async function getRenovacionPorPagar(slug: string): Promise<RenovacionPorPagar | null> {
  const d = await catalogo(slug);
  return d?.socia?.renovacionPorPagar ?? null;
}

/**
 * Cuántas clases por semana mantienen la racha en ESTE estudio.
 *
 * Sale del mismo payload cacheado que todo lo demás, así que no añade una
 * petición. `1` cuando el estudio no lo ha decidido: es lo que hacía el código
 * antes de que fuera configurable.
 */
export async function getMinimoRacha(slug: string): Promise<number> {
  const d = await catalogo(slug);
  const n = d?.studio?.rachaClasesSemana;
  return typeof n === 'number' && n >= 1 ? Math.floor(n) : 1;
}

/** ¿Este estudio tiene encendida la racha única (`RACHA_UNICA`)? Del mismo payload cacheado: cero peticiones. */
export async function getRachaUnicaActiva(slug: string): Promise<boolean> {
  const d = await catalogo(slug);
  return d?.studio?.rachaUnica === true;
}

// `confirmarReserva` y `cancelarReserva` NO viven aquí: son escrituras contra
// `POST /api/public/reserva` y su traducción de errores es la máquina de
// estados del diseño. Entran en F4, con su propio fichero y sus propios tests.

/** La ficha de la alumna: nombre, apellidos, email, teléfono. */
export async function getAlumna(slug: string): Promise<Alumna | null> {
  const d = await catalogo(slug);
  return d ? proyectarAlumna(d) : null;
}

export interface ClasesFijasData {
  /** Las clases que se repiten, con lo que ella ya tiene o ha pedido de cada una: solo si el estudio deja pedirlas desde la app. */
  sueltas: ClaseSueltaVista[];
  /** Sus plazas fijas tal cual (con id y clase fija de origen): el interruptor «Clase fija» enciende y deja por ellas. */
  plazas: PlazaFijaMin[];
}

/**
 * Las clases que se repiten, con lo que la alumna ya tiene, lo que ha pedido y si
 * su cuota las cubre. `null` = no se ha podido saber (la pantalla dice
 * que no ha cargado, no «no hay»). El catálogo sale de `/api/public/clases-fijas`;
 * su cuota y sus plazas, del catálogo que la app ya tiene en memoria.
 */
export async function getClasesFijas(slug: string): Promise<ClasesFijasData | null> {
  const [cat, d] = await Promise.all([pedirCatalogoClasesFijas(slug), catalogo(slug)]);
  if (!cat) return null;
  const socia = d?.socia
    ? { suscripciones: d.socia.suscripciones ?? [], plazasFijas: d.socia.plazasFijas ?? [], peticionesPlazaFija: d.socia.peticionesPlazaFija ?? [] }
    : null;
  const hoy = hoyEnEstudio();
  return {
    sueltas: proyectarClasesSueltas(cat.sueltas, socia, d?.planesTarifa ?? [], hoy),
    plazas: (d?.socia?.plazasFijas ?? []) as PlazaFijaMin[],
  };
}

/** Si ya ha pasado algo con ella en el estudio (`huellaDeLaSocia`). `null` = no se sabe. Del mismo payload. */
export async function getHuella(slug: string): Promise<HuellaSocia | null> {
  const d = await catalogo(slug);
  return d ? huellaDeLaSocia(d) : null;
}

/** ¿Vende algo el estudio en su tienda? La MISMA llamada que el escaparate de /comprar (`catalogoTienda`). */
export async function getHayAlgoALaVenta(slug: string): Promise<boolean> {
  const d = await catalogo(slug);
  return d ? catalogoTienda(d.planesTarifa, d.citasServicios, d.productosFisicos).length > 0 : false;
}

/** Los nombres de los tipos de clase del estudio (para «Reformer: 1 de 2»). Del mismo payload. */
export async function getNombresTiposClase(slug: string): Promise<Record<string, string>> {
  const d = await catalogo(slug);
  return Object.fromEntries((d?.tiposClase ?? []).map((t) => [t.id, t.nombre]));
}

/** El escaparate de /comprar (`catalogoTienda`), del mismo payload: para «Si quieres más» de la cuota en Bonos. */
export async function getProductosTienda(slug: string): Promise<ReturnType<typeof catalogoTienda>> {
  const d = await catalogo(slug);
  return d ? catalogoTienda(d.planesTarifa, d.citasServicios, d.productosFisicos) : [];
}
