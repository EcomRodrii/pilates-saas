'use client';

// La página de Tentare Bio. La misma pieza para la vista previa del editor y la
// página pública, así la vista previa no puede mentir.

import dynamic from 'next/dynamic';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { BadgeCheck, CalendarDays, ChevronRight, Clock, Globe, Home, Mail, MapPin, MessageCircle, Phone, Smartphone, Tag, Users, Link2 } from 'lucide-react';
import { tipografiaPorId, type TipografiaId } from '@/lib/student/apariencia';
import {
  embebidoDe, hrefEnlace, redesVisibles, tituloEnlace,
  type Bloque, type Destino, type DocumentoBio, type Enlace,
} from '@/lib/bio/documento';
import type { DatosBio } from '@/lib/bio/servidor';
import { cn } from '@/lib/utils';
import type { CanalId } from '@/lib/canales-estudio';

// Clases, Stripe y el formulario solo se descargan si alguien va a reservar.
const ReservaBio = dynamic(() => import('./reserva-bio').then((m) => m.ReservaBio), { ssr: false });

const ICONOS: Record<Destino, typeof Clock> = {
  reservar: CalendarDays, horario: Clock, bonos: Tag, equipo: Users, estudio: Home, app: Smartphone,
  whatsapp: MessageCircle, llamar: Phone, correo: Mail, 'como-llegar': MapPin,
};
const RADIO = { recto: '2px', redondo: '14px', pildora: '999px', contorno: '14px' } as const;
const TITULO = { s: '18px', m: '22px', l: '28px' } as const;

export function PaginaBio({ doc, datos, urls, previa, className }: { doc: DocumentoBio; datos: DatosBio; urls: Record<string, string>; previa?: boolean; className?: string }) {
  const d = doc.diseno;
  // `null` = aún no se ha pedido; después se queda montada para no perder lo escrito.
  const [reserva, setReserva] = useState<boolean | null>(null);
  const url = (archivo: string | null) => (archivo ? urls[archivo] : undefined);
  const fondoUrl = url(d.fondoArchivo);
  const cabecera = url(d.cabeceraArchivo) ?? datos.logoUrl;
  const fuente = tipografiaPorId(d.fuente as TipografiaId);
  const s = datos.estudio;
  const usuario = doc.verRedes ? s.redesSociales?.instagram?.replace(/^@/, '') : undefined;
  const fondo: CSSProperties =
    d.fondo === 'degradado' ? { background: `linear-gradient(170deg, ${d.fondoColor}, ${d.fondoColor2})` }
    : d.fondo === 'imagen' && fondoUrl ? { background: `${d.fondoColor} url("${fondoUrl}") center / cover` }
    : { background: d.fondoColor };
  const tarjeta: CSSProperties = {
    background: d.forma === 'contorno' ? 'transparent' : d.botonFondo,
    color: d.botonTexto,
    borderRadius: RADIO[d.forma],
    border: `1px solid ${d.forma === 'contorno' || d.sombra === 'solida' ? d.botonTexto : 'rgba(0,0,0,.08)'}`,
    boxShadow: d.sombra === 'suave' ? '0 2px 10px rgba(0,0,0,.12)' : d.sombra === 'solida' ? `4px 4px 0 ${d.botonTexto}` : 'none',
  };
  const redes = redesVisibles(doc, s);
  return (
    <div
      className={cn('relative w-full overflow-hidden', className)}
      style={{ ...fondo, color: d.texto, fontFamily: fuente.texto }}
      // En la vista previa nada navega. En la página, «reservar» se abre aquí mismo.
      onClickCapture={(e) => {
        const enlace = (e.target as Element).closest('a');
        if (previa) { if (enlace) e.preventDefault(); return; }
        if (!enlace?.hasAttribute('data-reservar') || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        setReserva(true);
      }}
    >
      {d.fondo === 'video' && fondoUrl && (
        <video src={fondoUrl} autoPlay muted loop playsInline aria-hidden className="absolute inset-0 size-full object-cover motion-reduce:hidden" />
      )}
      <main className="relative mx-auto flex w-full max-w-[460px] flex-col items-center gap-3 px-4 pb-8 pt-8 text-center">
        {d.cabecera === 'banner' && cabecera
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={cabecera} alt="" className="-mt-8 h-36 w-[calc(100%+32px)] max-w-none object-cover" />
          : cabecera
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={cabecera} alt="" className="size-24 rounded-full object-cover" />
            : <span aria-hidden className="grid size-24 place-items-center rounded-full text-[34px] font-semibold text-white" style={{ background: datos.color }}>{datos.nombre.slice(0, 1)}</span>}
        {usuario && !usuario.includes('/') && <p className="text-[13px] opacity-65">@{usuario}</p>}
        <h1 className="flex items-center justify-center gap-1.5 leading-tight" style={{ fontFamily: fuente.titulos, fontWeight: fuente.pesoTitulo, fontSize: TITULO[d.titulo] }}>
          {datos.nombre}
          {datos.verificado && <BadgeCheck role="img" aria-label="Perfil verificado" className="size-5 shrink-0 fill-[#1d9bf0] text-white" />}
        </h1>
        {doc.texto && <p className="whitespace-pre-line text-[14px] leading-5">{doc.texto}</p>}
        {(s.direccion || datos.valoraciones) && (
          <div className="flex flex-wrap justify-center gap-2 text-[12.5px]">
            {s.direccion && <span className="inline-flex items-center gap-1 rounded-full bg-black/5 px-3 py-1"><MapPin size={12} aria-hidden />{s.direccion}</span>}
            {datos.valoraciones && (
              <span className="rounded-full bg-[#e3f3e8] px-3 py-1 font-semibold text-[#17663a]">
                ★ {datos.valoraciones.media.toLocaleString('es-ES', { minimumFractionDigits: 1 })} ({datos.valoraciones.total} valoraciones)
              </span>
            )}
          </div>
        )}
        {redes.length > 0 && (
          <nav aria-label="Redes del estudio" className="flex flex-wrap justify-center gap-1">
            {redes.map((r) => <a key={r.id} href={r.href} target="_blank" rel="noopener noreferrer" aria-label={r.label} title={r.label} className="grid size-11 place-items-center"><IconoRed id={r.id} /></a>)}
          </nav>
        )}
        <div className="flex w-full flex-col gap-3">
          {doc.bloques.map((b) => (b.visible ? <BloqueBio key={b.id} bloque={b} datos={datos} urls={urls} tarjeta={tarjeta} cta={{ background: d.botonTexto, color: d.botonFondo }} /> : null))}
        </div>
        {(d.verMarca || !datos.puedeOcultarMarca) && <p className="mt-2 text-[11px] opacity-55">Hecho con Tentare</p>}
      </main>
      {reserva !== null && <ReservaBio slug={s.slug} color={datos.color} apariencia={datos.apariencia} aparienciaAplicada={datos.aparienciaAplicada} abierta={reserva} onCerrar={() => setReserva(false)} />}
    </div>
  );
}

// lucide no trae logotipos de marca: dibujos de línea, como el resto de iconos.
function IconoRed({ id }: { id: CanalId }) {
  if (id === 'whatsapp') return <MessageCircle size={22} aria-hidden />;
  if (id === 'web') return <Globe size={22} aria-hidden />;
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {id === 'instagram' && <><rect x={3} y={3} width={18} height={18} rx={5} /><circle cx={12} cy={12} r={4} /><circle cx={17.2} cy={6.8} r={1.1} fill="currentColor" stroke="none" /></>}
      {id === 'facebook' && <path d="M15 3h-2a4 4 0 0 0-4 4v3H7v4h2v7h4v-7h2.5l.5-4h-3V7a1 1 0 0 1 1-1h2z" />}
      {id === 'tiktok' && <path d="M14 3v11.5a4 4 0 1 1-4-4M14 3a6 6 0 0 0 6 5" />}
    </svg>
  );
}

function BloqueBio({ bloque: b, datos, urls, tarjeta, cta }: { bloque: Bloque; datos: DatosBio; urls: Record<string, string>; tarjeta: CSSProperties; cta: CSSProperties }) {
  if (b.tipo === 'enlace') return <EnlaceBio enlace={b} datos={datos} urls={urls} tarjeta={tarjeta} cta={cta} />;
  if (!('fotos' in b)) return <Reproductor url={b.url} />;
  const fotos = b.fotos.filter((f) => urls[f]);
  if (!fotos.length) return null;
  const foto = (src: string, clase: string) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img key={src} src={urls[src]} alt="" loading="lazy" className={clase} />
  );
  return b.tipo === 'cuadricula'
    ? <div className="grid w-full grid-cols-3 gap-2">{fotos.map((f) => foto(f, 'aspect-square w-full rounded-xl object-cover'))}</div>
    : <div className="flex w-full snap-x snap-mandatory gap-2 overflow-x-auto" tabIndex={0} aria-label="Fotos del estudio">{fotos.map((f) => foto(f, 'h-40 w-4/5 shrink-0 snap-center rounded-xl object-cover'))}</div>;
}

function EnlaceBio({ enlace: e, datos, urls, tarjeta, cta }: { enlace: Enlace; datos: DatosBio; urls: Record<string, string>; tarjeta: CSSProperties; cta: CSSProperties }) {
  const href = hrefEnlace(e, datos.estudio);
  if (!href) return null;
  const Icono = e.destino ? ICONOS[e.destino] : Link2;
  const accion = e.vista === 'normal' ? null : e.destino === 'bonos' ? 'Comprar' : e.destino === 'reservar' ? 'Reservar' : 'Ver';
  const texto: ReactNode = (
    <span className="min-w-0 flex-1">
      <span className="block text-[14px] font-semibold leading-5">{tituloEnlace(e)}</span>
      {e.subtitulo && <span className="block text-[12.5px] leading-4 opacity-70">{e.subtitulo}</span>}
    </span>
  );
  const fin = accion
    ? <span className="shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold" style={cta}>{accion}</span>
    : <ChevronRight size={18} aria-hidden className="shrink-0 opacity-40" />;
  const externo = href.startsWith('https:');
  const imagen = e.imagen ? urls[e.imagen] : undefined;
  const grande = e.vista === 'foto' && imagen;
  return (
    <a href={href} data-reservar={e.destino === 'reservar' || e.destino === 'horario' ? '' : undefined} target={externo ? '_blank' : undefined} rel="noopener noreferrer" className={cn('block w-full overflow-hidden text-left', grande && '!rounded-[22px]')} style={tarjeta}>
      {grande && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imagen} alt="" className="h-36 w-full object-cover" />
      )}
      <span className="flex min-h-16 items-center gap-3 px-4 py-2.5">
        {!grande && (e.vista === 'miniatura' && imagen
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={imagen} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
          : <Icono size={22} aria-hidden className="shrink-0 opacity-80" />)}
        {texto}{fin}
      </span>
    </a>
  );
}

// Los reproductores son de terceros (y ponen sus cookies): no se cargan hasta que se pulsa.
function Reproductor({ url }: { url: string }) {
  const [abierto, setAbierto] = useState(false);
  const e = embebidoDe(url);
  if (!e) return null;
  const nombre = e.proveedor === 'youtube' ? 'YouTube' : e.proveedor === 'tiktok' ? 'TikTok' : 'Spotify';
  const forma = e.proveedor === 'spotify' ? 'h-[152px]' : e.proveedor === 'tiktok' ? 'h-[560px]' : 'aspect-video';
  if (!abierto) return (
    <button type="button" onClick={() => setAbierto(true)} className="grid h-20 w-full place-items-center rounded-xl bg-[#1f1f1f] text-[14px] font-semibold text-white">
      ▶ Ver en {nombre}
    </button>
  );
  return <iframe src={e.src} title={`Reproductor de ${nombre}`} allow="autoplay; encrypted-media; fullscreen" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" className={cn('w-full rounded-xl border-0', forma)} />;
}
