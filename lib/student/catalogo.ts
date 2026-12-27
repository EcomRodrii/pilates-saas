'use client';

import { cargarAforoPublico, cargarDatosPublicos } from '@/lib/student/api-publica';
import { aplicarAforo, aplicarApartadas } from '@/lib/student/aforo-fresco';
import { borrarPorSlug, claveCatalogo } from '@/lib/student/catalogo-clave';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { memoriaVistas } from '@/lib/student/memoria-vistas';
import type { RenovacionPorPagar } from '@/lib/billing/renovacion-sin-tarjeta';
import type { CobroDeReciboAlumna } from '@/lib/billing/cobro-recibo-alumna';
import type { ReglaDef } from '@/lib/student/gamificacion';
import type {
  AchievementDefinition, AchievementProgress, BannerPortal, ChallengeDefinition, ChallengeProgress,
  FavoritoClase, Instructor, LevelDefinition, MemberCredits, PlanTarifa, PlazaFija, Recibo,
  Recuperacion, Reserva, RewardCatalogItem, Sala, Sesion, Suscripcion, TipoClase,
} from '@/lib/types';

// El cargador del que beben todos los adaptadores.
//
// `POST /api/public/studio-data` devuelve en UNA llamada el catálogo del
// estudio y, si viaja el JWT de la socia, sus 17 sub-objetos (reservas, bonos,
// recibos, facturas, citas, plazas fijas, recuperaciones…). Los adaptadores del
// diseño son nueve funciones sueltas —`getClases`, `getBonos`, `getPagos`…— y
// si cada una pidiera lo suyo, abrir Inicio dispararía media docena de
// peticiones del mismo payload.
//
// Por eso hay este intermedio: una petición por slug, compartida.
//
// Por qué NO es React Query: el repo no tiene ningún gestor de estado de
// servidor (verificado: ni @tanstack ni swr en las dependencias), y meter uno
// para nueve funciones sería introducir una infraestructura paralela a la que
// ya existe. `unaVez()` de lib/api-client.ts resuelve esto mismo con 8 líneas;
// aquí se replica su idea añadiendo un TTL corto, que es lo único que le falta.

/**
 * Forma del payload de `POST /api/public/studio-data`.
 *
 * ⚠️ `cargarDatosPublicos` devuelve `res.json()`, o sea `any`: no existe un tipo
 * compartido en el repo y /reservar consume el payload sin tiparlo. Declararlo
 * aquí es lo que convierte esta capa en una frontera de verdad — si el servidor
 * cambia un campo, el error sale en el adaptador y no tres pantallas más allá.
 *
 * Solo se declaran los campos que la app de la alumna usa. El payload trae más
 * (gamificación, citas, plazas fijas, recuperaciones); se añadirán cuando entre
 * su pantalla, no antes.
 */
export interface PayloadPublico {
  studio: {
    nombre: string; fotoUrl: string | null; imagenBienvenidaUrl: string | null; slug: string;
    /** Cuenta conectada de Stripe. `null` = el estudio aún no puede cobrar. */
    stripeAccountId?: string | null;
    // Identidad fiscal y condiciones. Ya viajaban en el payload
    // (lib/db/supabase-data-admin.ts las mapea), pero este tipo no las
    // declaraba, así que la pantalla de comprar tenía que castear para leerlas
    // — y un cast es justo donde se pierde el contrato entre capas. Declaradas
    // aquí, `configLegalDe` las recibe con la forma que espera.
    razonSocial?: string | null;
    nif?: string | null;
    direccion?: string | null;
    ciudad?: string | null;
    codigoPostal?: string | null;
    email?: string | null;
    /** `null` = la clienta ve el texto por defecto, redactado con los datos de arriba. */
    politicaPrivacidad?: string | null;
    terminosServicio?: string | null;
    cancelacionVentanaHoras?: number | null;
    /**
     * «Exigir plan o bono para reservar» del estudio (cada tipo de clase puede pisarlo). Ya viajaba en el payload
     * (`studioPublico`); declarado para que la app sepa ANTES de pulsar si una clase sin bono se puede reservar (P01).
     */
    reservaExigirPlan?: boolean | null;
    /** Clases por semana que mantienen la racha. `null` = 1 (lo de siempre). */
    rachaClasesSemana?: number | null;
    /** `RACHA_UNICA` encendida para este estudio: la racha la calcula el servidor (`/api/public/racha`). */
    rachaUnica?: boolean;
    penalizacionImporteEur?: number | null;
  } | null;
  sesiones: Sesion[];
  tiposClase: TipoClase[];
  salas: Sala[];
  instructores: Instructor[];
  planesTarifa: PlanTarifa[];
  /** Servicios de cita vendibles online — el payload ya los filtra por
      `activo` y `auto_reservable`. */
  citasServicios?: {
    id: string; nombre: string; descripcion?: string | null; precio?: number | null;
    duracionMin?: number | null; activo?: boolean | null; autoReservable?: boolean | null; tipo?: string | null;
  }[];
  /**
   * Productos FÍSICOS del estudio, para el escaparate de «Comprar».
   *
   * Vienen ya filtrados de servidor: solo `activo` y de categoría PRODUCTO.
   * `productos_pos` mezcla cuatro categorías y dos de ellas —SESION y PACK—
   * son lo mismo que ya se vende por `planesTarifa`; publicarlas daría dos
   * precios para la misma clase en la misma pantalla.
   *
   * No traen `stock`, `sku`, `codigo_barras` ni `iva_pct`: son datos de
   * mostrador, y el stock además prometería una disponibilidad que nadie
   * está reservando.
   */
  productosFisicos?: { id: string; nombre: string; precio: number; descripcion: string | null; imagenUrl: string | null }[];
  aforoReservas: { id: string; sesion_id: string; estado: string; spot_id: string | null }[];
  /** Plazas apartadas para ClassPass por sesión: no se pueden reservar hasta que se liberan. */
  aforoApartadas?: { sesion_id: string; plazas: number }[];
  /**
   * Los huecos (camas, reformers, esterillas) de cada sala. El servidor los
   * manda desde siempre; esta frontera no los declaraba, así que la app de la
   * alumna no podía verlos aunque viajaran en el mismo payload.
   */
  spots?: { id: string; salaId: string; nombre: string; fila: number; columna: number; activo?: boolean | null }[];
  /** Gamificación — lo que el ESTUDIO ha configurado. Vacío = no la usa. */
  levelDefinitions?: LevelDefinition[];
  /** Sus reglas de créditos (cómo se ganan). Viajaban y se leían sin declarar (`PayloadMin` de mapeo). */
  rewardRules?: ReglaDef[];
  achievementDefinitions?: AchievementDefinition[];
  challengeDefinitions?: ChallengeDefinition[];
  rewardCatalog?: RewardCatalogItem[];
  /**
   * «Descubre»: las tarjetas con foto que publica el estudio
   * (`contenido_portal_banners`). El servidor ya las filtra por `activo` y por
   * ubicación `home` y las ordena; la ventana de fechas se resuelve al pintar
   * (ver `lib/student/descubre.ts`).
   *
   * ⚠️ NO llegan en modo `liviano` — los widgets embebibles no las piden.
   */
  bannersPortal?: BannerPortal[];
  /**
   * El mensaje destacado del estudio, arriba del inicio (decisión 11A de «Mi app y mi web» v2,
   * tras `MI_WEB_NUEVA`). Ya viene limpio del servidor (`mensajeParaLaApp`): `null` = no hay franja.
   * ⚠️ No llega en modo `liviano`, como las tarjetas.
   */
  mensajeDestacado?: string | null;
  socia: {
    /** La ficha de la socia (el servidor manda `select('*')` de `socios`).
        Solo se declaran los campos que la app usa. */
    socio?: {
      id?: string; nombre?: string | null; apellidos?: string | null;
      email?: string | null; telefono?: string | null; direccion?: string | null;
      fotoUrl?: string | null;
      /** `undefined` = no ha aceptado las condiciones del estudio. */
      aceptacionContrato?: { fecha: string } | null;
      /** Método de pago guardado: son datos suyos; el número completo lo
          guarda la pasarela, no el estudio. */
      tarjetaMarca?: string | null; tarjetaUltimos4?: string | null;
      tarjetaExpMes?: number | null; tarjetaExpAnio?: number | null;
      genero?: string | null;
      fechaAlta?: string | null;
    } | null;
    suscripciones: Suscripcion[];
    reservas: Reserva[];
    /** Las clases ya terminadas de sus reservas (90 días): `getClasesConLasMias`. */
    sesionesPasadas?: PayloadPublico['sesiones'];
    recibos: Recibo[];
    favoritos?: FavoritoClase[];
    plazasFijas?: PlazaFija[];
    /** Sus peticiones de plaza fija sin contestar (`fetchPublicStudioData`). */
    peticionesPlazaFija?: {
      id: string; tipo: 'CREAR' | 'PAUSAR'; plazaId: string | null;
      diaSemana: number | null; horaInicio: string | null; salaId: string | null;
      desde: string | null; hasta: string | null;
    }[];
    recuperaciones?: Recuperacion[];
    /** Gamificación — lo que lleva ELLA. El progreso lo calcula el servidor. */
    memberCredits?: MemberCredits[];
    achievementProgress?: AchievementProgress[];
    challengeProgress?: ChallengeProgress[];
    retosApuntados?: string[];
    /** Su renovación que NO se va a cobrar sola (sin tarjeta guardada). Ver `lib/billing/renovacion-sin-tarjeta.ts`. */
    renovacionPorPagar?: RenovacionPorPagar | null;
    pausa?: import('../pausas/reglas.ts').PausaDeAlumna | null;
    /** Quién cobra cada recibo que debe, por id (`lib/billing/cobro-recibo-alumna.ts`). */
    cobroRecibos?: Record<string, CobroDeReciboAlumna>;
    /** Sus citas: solo cuentan para saber si es una recién llegada (`huellaDeLaSocia`). */
    citas?: { estado: string }[];
    /** Falló alguna lectura de las que dicen «no tiene nada»: no se afirma nada de ella. */
    incompleta?: boolean;
  } | null;
}

type Payload = PayloadPublico;

interface Entrada { cuando: number; datos: Payload }

/**
 * 60 s. Una navegación entre pantallas no vuelve a pedir el payload PESADO
 * (~20 consultas en servidor); medido: con 15 s cada pantalla lo volvía a
 * traer entero. El aforo NO depende de esto: el horario y la hoja de clase lo
 * refrescan con `GET /api/public/aforo` (ligero, sin PII, 5 s en CDN) vía
 * `refrescarAforo`, y toda escritura (reservar, cancelar, favorito, compra)
 * invalida el catálogo.
 */
const TTL_MS = 60_000;

// Clave = estudio + IDENTIDAD (`catalogo-clave.ts`): el payload lleva la `socia`
// de quien está dentro, y cachearlo solo por estudio servía a la siguiente
// alumna del mismo dispositivo las reservas, bonos y ficha de la anterior.
const cache = new Map<string, Entrada>();
const enVuelo = new Map<string, Promise<Payload | null>>();

/** Quién está dentro, leído del almacén (sin red). `null` = anónima. */
export async function identidad(): Promise<string | null> {
  try {
    const { data: { session } } = await supabasePortal.auth.getSession();
    const persona = session?.user?.id ?? null;
    if (ultimaPersona === undefined) ultimaPersona = persona;
    return persona;
  } catch {
    return null;
  }
}

// Cambia la PERSONA → nada de lo cacheado vale. Cubre también la otra pestaña
// (auth-js reparte SIGNED_OUT/SIGNED_IN por BroadcastChannel). Ojo: auth-js
// emite SIGNED_IN en cada vuelta de pestaña visible, no solo al entrar — con la
// misma persona no se tira nada (la clave ya lleva su id).
let ultimaPersona: string | null | undefined;
if (typeof window !== 'undefined') {
  supabasePortal.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') { ultimaPersona = null; cache.clear(); enVuelo.clear(); return; }
    if (event === 'SIGNED_IN') {
      const persona = session?.user?.id ?? null;
      if (ultimaPersona !== undefined && persona !== ultimaPersona) { cache.clear(); enVuelo.clear(); }
      ultimaPersona = persona;
    }
  });
}

/**
 * Tira el caché de un estudio (de todas las personas). Se llama tras reservar,
 * cancelar, cerrar sesión…
 *
 * `conservarVistas`: para cuando NO ha escrito ella —el aforo en vivo porque
 * otra persona reservó, o tirar para actualizar—. Ahí lo que recuerda cada
 * pestaña sigue sirviendo para pintarse al volver (y se refresca al montarse);
 * tirarlo con cada reserva ajena dejaría la memoria vacía en un estudio con
 * movimiento, que es justo donde más se nota.
 */
export function invalidarCatalogo(slug: string, opciones?: { conservarVistas?: boolean }): void {
  borrarPorSlug(cache, slug);
  // También los vuelos en curso: uno lanzado ANTES de la escritura traería el
  // payload de antes y lo guardaría como si fuera el de después.
  borrarPorSlug(enVuelo, slug);
  // Y lo que cada pantalla recuerda para pintarse al volver (`useAsync` con
  // `clave`): tras reservar o cancelar, «Mis clases» no puede enseñar ni un
  // instante la lista de antes. Prefiere el esqueleto a una lista que miente.
  if (!opciones?.conservarVistas) memoriaVistas.olvidarEstudio(slug);
}

/**
 * Aforo fresco sobre el payload cacheado: pide `/api/public/aforo` (ligero) y
 * reemplaza SOLO las filas de las clases próximas, dejando el histórico. Si no
 * hay payload en caché o el aforo falla, no hace nada: el siguiente `catalogo()`
 * trae el aforo con el payload. Devuelve el payload ya parcheado.
 */
export async function refrescarAforo(slug: string): Promise<Payload | null> {
  const clave = claveCatalogo(slug, await identidad());
  const guardado = cache.get(clave);
  if (!guardado) return null;
  // Recién traído del servidor: el aforo de la CDN (hasta 5 s más viejo) no
  // puede pisar al que acaba de llegar con el payload, ni merece otra petición.
  if (Date.now() - guardado.cuando < 5_000) return guardado.datos;
  try {
    const a = await cargarAforoPublico(slug);
    if (!a) return guardado.datos;
    const datos: Payload = {
      ...guardado.datos,
      aforoReservas: aplicarAforo(guardado.datos.aforoReservas ?? [], a.sesionIds, a.aforoReservas),
      aforoApartadas: aplicarApartadas(guardado.datos.aforoApartadas ?? [], a.sesionIds, a.aforoApartadas ?? []),
    };
    // Solo si la entrada sigue siendo la misma: entre la petición y la
    // respuesta pudo haber una reserva (invalidarCatalogo) o un cierre de
    // sesión, y volver a meterla resucitaría un payload ya obsoleto.
    if (cache.get(clave) === guardado) cache.set(clave, { cuando: guardado.cuando, datos });
    return datos;
  } catch {
    return guardado.datos;
  }
}

export async function catalogo(slug: string, opts?: { forzar?: boolean }): Promise<Payload | null> {
  const clave = claveCatalogo(slug, await identidad());
  if (opts?.forzar) cache.delete(clave);

  const guardado = cache.get(clave);
  if (guardado && Date.now() - guardado.cuando < TTL_MS) return guardado.datos;

  const yaVa = enVuelo.get(clave);
  if (yaVa) return yaVa;

  const p = cargarDatosPublicos(slug)
    .then((datos) => {
      // Solo si este sigue siendo el vuelo vigente: si entre medias cambió la
      // sesión (se vació todo), un payload de la persona anterior no se guarda.
      if (datos && enVuelo.get(clave) === p) cache.set(clave, { cuando: Date.now(), datos: datos as Payload });
      return (datos as Payload | null) ?? null;
    })
    // `finally` y no `then`: si la petición falla, la entrada también tiene que
    // soltarse, o un fallo puntual deja a todo el mundo pegado a una promesa
    // rechazada. Mismo razonamiento que `unaVez()`.
    .finally(() => { if (enVuelo.get(clave) === p) enVuelo.delete(clave); });

  enVuelo.set(clave, p);
  return p;
}
