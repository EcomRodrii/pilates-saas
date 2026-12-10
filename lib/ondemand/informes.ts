// Informes On Demand. Puro: el servidor lee las filas y esto las suma.

/** Entre dos guardados del reproductor pasan ~15 s. Un salto mayor es que ha movido la barra, y no cuenta. */
const SALTO_MAXIMO = 60;

export function sumarVisionado(porDia: Record<string, number> | null | undefined, antes: number, ahora: number, dia: string): Record<string, number> {
  const base = porDia ?? {};
  const visto = ahora - antes;
  if (visto <= 0 || visto > SALTO_MAXIMO) return base;
  return { ...base, [dia]: (base[dia] ?? 0) + visto };
}

export interface FilaVista {
  socio_id: string; video_id: string; visto: boolean; favorito: boolean; actualizado_en: string;
  vistas_por_dia: Record<string, number> | null;
}

export interface Informe {
  totales: { minutos: number; reproducciones: number; clientas: number; meGusta: number };
  anterior: { minutos: number; reproducciones: number; clientas: number };
  dias: { dia: string; minutos: number }[];
  clientas: { id: string; nombre: string; minutos: number; videos: number; meGusta: number; accede: string | null; ultimaVez: string }[];
  videos: { id: string; titulo: string; youtubeId: string | null; minutos: number; reproducciones: number; terminan: number; meGusta: number }[];
}

const restarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const aMinutos = (s: number) => Math.round(s / 60);

export function armarInforme(entrada: {
  filas: FilaVista[];
  videos: { id: string; titulo: string; youtube_id: string | null }[];
  nombres: Map<string, string>;
  planes: Map<string, string>;
  hoy: string;
  periodo: number;
}): Informe {
  const { filas, videos, nombres, planes, hoy, periodo } = entrada;
  const desde = restarDias(hoy, periodo - 1);
  const desdeAnterior = restarDias(desde, periodo);
  const porDia = new Map<string, number>();
  for (let i = periodo - 1; i >= 0; i--) porDia.set(restarDias(hoy, i), 0);

  type Acumulado = { segundos: number; reproducciones: number; videos: Set<string>; ultima: string };
  const porClienta = new Map<string, Acumulado>();
  const porVideo = new Map<string, { segundos: number; reproducciones: number; empezaron: number; terminaron: number; meGusta: number }>();
  const likes = new Map<string, number>();
  let segundos = 0, reproducciones = 0, segAnt = 0, repAnt = 0;
  const clientasAnt = new Set<string>();

  for (const f of filas) {
    const v = porVideo.get(f.video_id) ?? { segundos: 0, reproducciones: 0, empezaron: 0, terminaron: 0, meGusta: 0 };
    porVideo.set(f.video_id, v);
    v.empezaron++;
    if (f.visto) v.terminaron++;
    if (f.favorito) { v.meGusta++; likes.set(f.socio_id, (likes.get(f.socio_id) ?? 0) + 1); }
    for (const [dia, s] of Object.entries(f.vistas_por_dia ?? {})) {
      if (dia >= desde && dia <= hoy) {
        segundos += s; reproducciones++; v.segundos += s; v.reproducciones++;
        porDia.set(dia, (porDia.get(dia) ?? 0) + s);
        const c = porClienta.get(f.socio_id) ?? { segundos: 0, reproducciones: 0, videos: new Set<string>(), ultima: dia };
        c.segundos += s; c.reproducciones++; c.videos.add(f.video_id);
        if (dia > c.ultima) c.ultima = dia;
        porClienta.set(f.socio_id, c);
      } else if (dia >= desdeAnterior && dia < desde) {
        segAnt += s; repAnt++; clientasAnt.add(f.socio_id);
      }
    }
  }

  return {
    totales: { minutos: aMinutos(segundos), reproducciones, clientas: porClienta.size, meGusta: filas.filter((f) => f.favorito).length },
    anterior: { minutos: aMinutos(segAnt), reproducciones: repAnt, clientas: clientasAnt.size },
    dias: [...porDia].map(([dia, s]) => ({ dia, minutos: aMinutos(s) })),
    clientas: [...porClienta].sort((a, b) => b[1].segundos - a[1].segundos).slice(0, 50).map(([id, c]) => ({
      id, nombre: nombres.get(id) ?? 'Cliente', minutos: aMinutos(c.segundos), videos: c.videos.size,
      meGusta: likes.get(id) ?? 0, accede: planes.get(id) ?? null, ultimaVez: c.ultima,
    })),
    videos: videos.map((x) => {
      const v = porVideo.get(x.id);
      return {
        id: x.id, titulo: x.titulo, youtubeId: x.youtube_id, minutos: aMinutos(v?.segundos ?? 0), reproducciones: v?.reproducciones ?? 0,
        terminan: v && v.empezaron > 0 ? Math.round((v.terminaron / v.empezaron) * 100) : 0, meGusta: v?.meGusta ?? 0,
      };
    }).sort((a, b) => b.minutos - a.minutos || b.reproducciones - a.reproducciones),
  };
}
