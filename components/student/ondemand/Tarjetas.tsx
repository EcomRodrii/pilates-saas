'use client';

import Link from 'next/link';
import { Icono } from '@/components/student/ui/Icono';
import { usePortalHref } from '@/components/student/contexto';
import { miniaturaDe, minutosLegibles, type VideoApp } from '@/lib/student/ondemand';

/** Un vídeo: su miniatura, el título y lo que dura. Con progreso, una barra fina bajo la imagen. */
export function TarjetaVideo({ v, coleccionId, ancho }: { v: VideoApp; coleccionId: string; ancho?: number }) {
  const href = usePortalHref();
  const total = (v.duracionMinutos ?? 0) * 60;
  const avance = v.visto ? 100 : total > 0 ? Math.min(100, Math.round((v.segundos / total) * 100)) : 0;
  const meta = [minutosLegibles(v.duracionMinutos), v.nivel].filter(Boolean).join(' · ');
  return (
    <Link href={href(`/ondemand/video/${v.id}?c=${encodeURIComponent(coleccionId)}`)} className="od-tarjeta tap" style={ancho ? { width: ancho } : undefined}>
      <span className="od-tarjeta__img">
        {/* Miniatura de YouTube: decorativa, el título va debajo. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={miniaturaDe(v.youtubeId)} alt="" loading="lazy" decoding="async" width={320} height={180} />
        <span className="od-tarjeta__play" aria-hidden><Icono nombre="reproducir" tamano={18} /></span>
        {avance > 0 && <span className="od-tarjeta__avance" aria-hidden><span style={{ width: `${avance}%` }} /></span>}
      </span>
      <span className="od-tarjeta__titulo">{v.titulo}</span>
      {(meta || v.visto) && <span className="od-tarjeta__meta">{v.visto ? 'Vista' : meta}{v.visto && meta ? ` · ${meta}` : ''}</span>}
    </Link>
  );
}
