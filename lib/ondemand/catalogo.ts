// Lo que la app de la alumna recibe de las clases online. Función pura: el servidor lee las filas, esta decide qué sale.
// Decisiones del fundador (9-dic-2026): solo lo que le toca a ella, sin tienda ni botones para desbloquear; lo que no
// puede ver NO viaja (ni el título): no hay una lista «bloqueada» que enseñar.
import { puedeVerColeccion, puedeEntrarAlDirecto, estadoDirecto, type AlumnaParaAcceso, type EstadoDirecto } from './acceso.ts';
import { leerEnlaceDirecto } from './enlaces.ts';

export interface FilaColeccion {
  id: string; tipo: 'COLECCION' | 'PROGRAMA'; titulo: string; descripcion: string | null; portadaUrl: string | null;
  orden: number; publicada: boolean; destacada: boolean; acceso: 'TODAS' | 'CUOTA' | 'PLANES' | 'PERSONAS'; planIds: string[];
}
export interface FilaVideo {
  id: string; coleccionId: string | null; titulo: string; descripcion: string | null; youtubeId: string | null;
  duracionMinutos: number | null; nivel: string | null; material: string | null; zonas: string[]; orden: number; activo: boolean;
}
export interface FilaProgreso { videoId: string; segundos: number; visto: boolean; favorito: boolean }
export interface FilaDirecto {
  sesionId: string; titulo: string; inicio: string; fin: string; cancelada: boolean; url: string;
  /** Su reserva en esa clase (`reservas.estado`), o null si no tiene. */
  estadoReserva: string | null;
}

export interface VideoApp {
  id: string; titulo: string; descripcion: string | null; youtubeId: string; duracionMinutos: number | null;
  nivel: string | null; material: string | null; zonas: string[];
  segundos: number; visto: boolean; favorito: boolean;
}
export interface ColeccionApp {
  id: string; tipo: 'COLECCION' | 'PROGRAMA'; titulo: string; descripcion: string | null; portadaUrl: string | null;
  destacada: boolean; videos: VideoApp[];
}
export interface DirectoApp {
  sesionId: string; titulo: string; inicio: string; fin: string; estado: EstadoDirecto; reservada: boolean;
  /** Solo con plaza confirmada y dentro de la ventana. Si no, no viaja. */
  entrada: { proveedor: 'youtube' | 'meet' | 'zoom'; url: string; youtubeId?: string } | null;
}
export interface CatalogoApp {
  colecciones: ColeccionApp[];
  /** Lo último que estaba viendo (con segundos y sin terminar), el más reciente primero. */
  seguirViendo: Array<{ coleccionId: string; video: VideoApp }>;
  directos: DirectoApp[];
}

export function armarCatalogo(p: {
  colecciones: readonly FilaColeccion[];
  videos: readonly FilaVideo[];
  progreso: readonly FilaProgreso[];
  /** Orden de reciente a antiguo, el de `actualizado_en desc`. */
  progresoOrdenado?: boolean;
  directos: readonly FilaDirecto[];
  alumna: AlumnaParaAcceso;
  minutosAntes: number;
  ahora: Date;
}): CatalogoApp {
  const prog = new Map(p.progreso.map((x) => [x.videoId, x]));
  const colecciones: ColeccionApp[] = [];
  for (const c of [...p.colecciones].sort((a, b) => a.orden - b.orden)) {
    if (!puedeVerColeccion({ id: c.id, publicada: c.publicada, acceso: c.acceso, planIds: c.planIds }, p.alumna)) continue;
    const videos: VideoApp[] = p.videos
      .filter((v) => v.coleccionId === c.id && v.activo && v.youtubeId)
      .sort((a, b) => a.orden - b.orden)
      .map((v) => {
        const x = prog.get(v.id);
        return {
          id: v.id, titulo: v.titulo, descripcion: v.descripcion, youtubeId: v.youtubeId!, duracionMinutos: v.duracionMinutos,
          nivel: v.nivel, material: v.material, zonas: v.zonas, segundos: x?.segundos ?? 0, visto: x?.visto ?? false, favorito: x?.favorito ?? false,
        };
      });
    // Una colección sin ningún vídeo todavía no es nada que enseñar a una alumna.
    if (videos.length > 0) colecciones.push({ id: c.id, tipo: c.tipo, titulo: c.titulo, descripcion: c.descripcion, portadaUrl: c.portadaUrl, destacada: c.destacada, videos });
  }

  const porVideo = new Map(colecciones.flatMap((c) => c.videos.map((v) => [v.id, { coleccionId: c.id, video: v }] as const)));
  const seguirViendo = p.progreso
    .filter((x) => x.segundos > 10 && !x.visto && porVideo.has(x.videoId))
    .map((x) => porVideo.get(x.videoId)!)
    .slice(0, 6);

  const directos: DirectoApp[] = [];
  for (const d of [...p.directos].sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio))) {
    if (d.cancelada) continue;
    const estado = estadoDirecto(d.inicio, d.fin, p.minutosAntes, p.ahora);
    if (estado === 'terminado') continue;
    const enlace = leerEnlaceDirecto(d.url);
    const puede = enlace !== null && puedeEntrarAlDirecto({
      estadoReserva: d.estadoReserva, claseCancelada: d.cancelada, inicio: d.inicio, fin: d.fin, minutosAntes: p.minutosAntes, ahora: p.ahora,
    });
    directos.push({
      sesionId: d.sesionId, titulo: d.titulo, inicio: d.inicio, fin: d.fin, estado,
      reservada: d.estadoReserva === 'CONFIRMADA' || d.estadoReserva === 'ASISTIDA',
      entrada: puede && enlace ? { proveedor: enlace.proveedor, url: enlace.url, ...(enlace.proveedor === 'youtube' ? { youtubeId: enlace.youtubeId } : {}) } : null,
    });
  }
  return { colecciones, seguirViendo, directos };
}
