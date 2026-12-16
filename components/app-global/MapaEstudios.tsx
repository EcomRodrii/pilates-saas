'use client';

// El mapa de Apple (MapKit JS) con un pin por estudio. Necesita un «Maps token» de la cuenta de
// desarrollador de Apple, restringido a tentare.app, en NEXT_PUBLIC_MAPKIT_TOKEN: es público por
// diseño. Sin él no hay mapa y la pantalla se queda en la lista.
//
// Casi ningún estudio tiene coordenadas guardadas: su dirección se sitúa aquí con el geocodificador
// de Apple y se recuerda en el móvil. No se escribe nada en la base de datos.
import { useEffect, useRef, useState } from 'react';
import type { Punto } from '@/lib/app-nativa/cerca';

export const TOKEN_MAPA = process.env.NEXT_PUBLIC_MAPKIT_TOKEN?.trim() || '';
const SCRIPT = 'https://cdn.apple-mapkit.com/mk/5.81.60/mapkit.core.js';
const CLAVE_SITIOS = 'tentare:sitios';

export interface EnElMapa { slug: string; nombre: string; color: string | null; direccion?: string | null; ciudad: string | null; lat?: number | null; lng?: number | null }

type Coordenada = { latitude: number; longitude: number };
type Anotacion = { data: { slug: string } };
interface Mapa {
  addAnnotations(a: Anotacion[]): void;
  removeAnnotations(a: Anotacion[]): void;
  showItems(a: Anotacion[], o?: object): void;
  addEventListener(tipo: 'select' | 'deselect', f: (e: { annotation?: Anotacion }) => void): void;
  annotations: Anotacion[];
  showsUserLocation: boolean;
  destroy(): void;
}
interface MapKit {
  Map: new (el: HTMLElement, o?: object) => Mapa;
  Coordinate: new (lat: number, lng: number) => Coordenada;
  MarkerAnnotation: new (c: Coordenada, o: object) => Anotacion;
  Padding: new (a: number, b: number, c: number, d: number) => object;
  Geocoder: new (o?: object) => { lookup(sitio: string, cb: (error: Error | null, d: { results: { coordinate: Coordenada }[] } | null) => void): void };
}
declare global { interface Window { mapkit?: MapKit; tentareMapKit?: () => void } }

let carga: Promise<MapKit> | null = null;
function cargarMapKit(): Promise<MapKit> {
  return (carga ??= new Promise<MapKit>((ok, mal) => {
    const fallo = () => { carga = null; mal(new Error('mapkit')); };
    window.tentareMapKit = () => (window.mapkit?.Map ? ok(window.mapkit) : fallo());
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.crossOrigin = 'anonymous';
    s.async = true;
    s.dataset.callback = 'tentareMapKit';
    s.dataset.libraries = 'services,full-map';
    s.dataset.token = TOKEN_MAPA;
    s.dataset.language = 'es';
    s.onerror = () => { s.remove(); fallo(); };
    document.head.appendChild(s);
  }));
}

type Recordados = Record<string, Punto & { de: string }>;
const leerRecordados = (): Recordados => { try { return JSON.parse(localStorage.getItem(CLAVE_SITIOS) ?? '{}') as Recordados; } catch { return {}; } };

/** Dónde está cada estudio: lo guardado, lo recordado o lo que diga Apple de su dirección. */
async function situar(kit: MapKit, estudios: readonly EnElMapa[]): Promise<Record<string, Punto>> {
  const recordados = leerRecordados();
  const geo = new kit.Geocoder({ language: 'es' });
  const sitios: Record<string, Punto> = {};
  const pendientes: { slug: string; de: string }[] = [];
  for (const e of estudios) {
    if (typeof e.lat === 'number' && typeof e.lng === 'number') { sitios[e.slug] = { lat: e.lat, lng: e.lng }; continue; }
    const de = [e.direccion, e.ciudad].filter(Boolean).join(', ');
    if (!e.direccion?.trim()) continue;
    const ya = recordados[e.slug];
    if (ya?.de === de) sitios[e.slug] = { lat: ya.lat, lng: ya.lng };
    else pendientes.push({ slug: e.slug, de });
  }
  // De seis en seis: ni una ráfaga ni uno detrás de otro.
  for (let i = 0; i < pendientes.length; i += 6) {
    await Promise.all(pendientes.slice(i, i + 6).map(({ slug, de }) => new Promise<void>((hecho) => {
      geo.lookup(de, (error, d) => {
        const c = error ? null : d?.results[0]?.coordinate;
        if (c) { sitios[slug] = { lat: c.latitude, lng: c.longitude }; recordados[slug] = { lat: c.latitude, lng: c.longitude, de }; }
        hecho();
      });
    })));
  }
  try { localStorage.setItem(CLAVE_SITIOS, JSON.stringify(recordados)); } catch { /* modo privado */ }
  return sitios;
}

export function MapaEstudios({ estudios, visibles, yo, alElegir, alSituar, clase = 'gl-mapa', alFallar }: {
  /** La clase de la caja, para quien lo pinta fuera de la capa global. */
  clase?: string;
  /** MapKit no ha cargado: quien lo pinta enseña otra cosa. */
  alFallar?: () => void;
  /** Todos, para situarlos una sola vez. */
  estudios: readonly EnElMapa[];
  /** Los que pasan la búsqueda: los que llevan pin. */
  visibles: readonly string[];
  yo: Punto | null;
  alElegir: (slug: string | null) => void;
  alSituar: (sitios: Record<string, Punto>) => void;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<{ kit: MapKit; mapa: Mapa; sitios: Record<string, Punto> } | null>(null);
  const [listo, setListo] = useState<'si' | 'error' | null>(null);
  const elegir = useRef(alElegir);
  const situados = useRef(alSituar);
  const fallar = useRef(alFallar);
  useEffect(() => { elegir.current = alElegir; situados.current = alSituar; fallar.current = alFallar; });

  useEffect(() => {
    let vivo = true;
    let mapa: Mapa | null = null;
    void (async () => {
      try {
        const kit = await cargarMapKit();
        if (!vivo || !caja.current) return;
        mapa = new kit.Map(caja.current, { showsZoomControl: false });
        mapa.addEventListener('select', (e) => { if (e.annotation?.data) elegir.current(e.annotation.data.slug); });
        mapa.addEventListener('deselect', () => elegir.current(null));
        const sitios = await situar(kit, estudios);
        if (!vivo) return;
        situados.current(sitios);
        mapaRef.current = { kit, mapa, sitios };
        setListo('si');
      } catch {
        if (vivo) { setListo('error'); fallar.current?.(); }
      }
    })();
    return () => { vivo = false; mapaRef.current = null; setListo(null); mapa?.destroy(); };
  }, [estudios]);

  const claves = visibles.join('|');
  useEffect(() => {
    if (listo !== 'si' || !mapaRef.current) return;
    const { kit, mapa, sitios } = mapaRef.current;
    const pins = estudios.filter((e) => claves.split('|').includes(e.slug) && sitios[e.slug]).map((e) => new kit.MarkerAnnotation(
      new kit.Coordinate(sitios[e.slug].lat, sitios[e.slug].lng),
      // Sin animación de entrada: MapKit retrasa cada pin animado con un temporizador que no cancela
      // al destruir el mapa, y al salir de la pantalla reventaba uno por pin.
      { animates: false, title: e.nombre, data: { slug: e.slug }, ...(e.color ? { color: e.color } : {}) },
    ));
    mapa.removeAnnotations(mapa.annotations);
    mapa.addAnnotations(pins);
    mapa.showsUserLocation = Boolean(yo);
    // Con su posición, ella y los más cercanos; sin ella, todos.
    const cerca = yo
      ? [...pins].sort((a, b) => {
        const d = (x: Anotacion) => (sitios[x.data.slug].lat - yo.lat) ** 2 + (sitios[x.data.slug].lng - yo.lng) ** 2;
        return d(a) - d(b);
      }).slice(0, 4)
      : pins;
    if (cerca.length) mapa.showItems(cerca, { padding: new kit.Padding(40, 30, 20, 30) });
  }, [listo, claves, yo, estudios]);

  if (listo === 'error') return null;
  return <div ref={caja} className={clase} role="region" aria-label="Mapa de estudios" />;
}
