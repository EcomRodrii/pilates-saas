'use client';

import { useEffect, useRef } from 'react';
import { urlReproductor } from '@/lib/ondemand/enlaces';

// El reproductor de YouTube (youtube-nocookie) con la API de iframe para saber por dónde va la alumna. Se carga el
// script de YouTube UNA vez, solo en esta pantalla. Sin API (bloqueada, sin red) el vídeo se ve igual, sin progreso.
interface Jugador { getCurrentTime(): number; getDuration(): number; destroy(): void }
interface YT { Player: new (el: HTMLElement, o: Record<string, unknown>) => Jugador }
declare global { interface Window { YT?: YT; onYouTubeIframeAPIReady?: () => void } }

let cargando: Promise<YT | null> | null = null;
function cargarApi(): Promise<YT | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.YT?.Player) return Promise.resolve(window.YT);
  cargando ??= new Promise((ok) => {
    const previo = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previo?.(); ok(window.YT ?? null); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => ok(null);
    document.head.appendChild(s);
    setTimeout(() => ok(window.YT ?? null), 10_000);
  });
  return cargando;
}

const ESTADO = { FIN: 0, REPRODUCIENDO: 1, PAUSA: 2 } as const;

export function Reproductor({ youtubeId, titulo, desde = 0, directo = false, onProgreso, onFin }: {
  youtubeId: string; titulo: string; desde?: number; directo?: boolean;
  /** Cada ~15 s mientras se ve, al pausar y al salir. */
  onProgreso?: (segundos: number, duracion: number) => void;
  onFin?: () => void;
}) {
  const hueco = useRef<HTMLDivElement>(null);
  const cb = useRef({ onProgreso, onFin });
  useEffect(() => { cb.current = { onProgreso, onFin }; });
  const base = urlReproductor(youtubeId);

  useEffect(() => {
    if (!base || !hueco.current) return;
    let jugador: Jugador | null = null;
    let reloj: ReturnType<typeof setInterval> | undefined;
    let vivo = true;
    const anotar = () => {
      try { if (jugador && !directo) cb.current.onProgreso?.(Math.floor(jugador.getCurrentTime()), Math.floor(jugador.getDuration())); } catch { /* el jugador ya no está */ }
    };
    void cargarApi().then((yt) => {
      if (!vivo || !yt || !hueco.current) return;
      const el = document.createElement('div');
      hueco.current.replaceChildren(el);
      jugador = new yt.Player(el, {
        videoId: youtubeId, host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
        playerVars: { rel: 0, playsinline: 1, modestbranding: 1, start: Math.max(0, Math.floor(desde)) },
        events: {
          onStateChange: (e: { data: number }) => {
            if (reloj) clearInterval(reloj);
            if (e.data === ESTADO.REPRODUCIENDO) reloj = setInterval(anotar, 15_000);
            if (e.data === ESTADO.PAUSA) anotar();
            if (e.data === ESTADO.FIN) { anotar(); cb.current.onFin?.(); }
          },
        },
      });
    });
    return () => { vivo = false; if (reloj) clearInterval(reloj); anotar(); try { jugador?.destroy(); } catch { /* ya destruido */ } };
  }, [base, youtubeId, desde, directo]);

  if (!base) return null;
  return (
    <div className="od-reproductor">
      {/* Mientras llega la API (o si no llega) el vídeo ya se ve en este marco. */}
      <div ref={hueco} className="od-reproductor__hueco">
        <iframe src={base + (desde > 0 ? `&start=${Math.floor(desde)}` : '')} title={titulo} allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      </div>
    </div>
  );
}
