'use client';

// La página de Tentare Bio. La misma pieza para la vista previa del editor y la
// página pública, así la vista previa no puede mentir.

import { useState, type CSSProperties, type ReactNode } from 'react';
import { BadgeCheck, CalendarDays, ChevronDown, ChevronRight, Clock, Globe, Image as Foto, Link2, Mail, MapPin, MessageCircle, Music, Phone, Share, Sparkles, Store, Ticket, Users } from 'lucide-react';
import { HojaReserva } from './reserva-bio';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { useDatosWidget } from '@/lib/widget/usar-datos-widget';
import { tipografiaPorId, type TipografiaId } from '@/lib/student/apariencia';
import {
  embebidoDe, hrefEnlace, redesVisibles, tituloEnlace, vigente,
  type Bloque, type Destino, type DocumentoBio, type Enlace,
} from '@/lib/bio/documento';
import { LEGAL } from '@/lib/legal-info';
import type { DatosBio } from '@/lib/bio/servidor';
import { cn, horaEstudio, TZ_ESTUDIO } from '@/lib/utils';
import type { CanalId } from '@/lib/canales-estudio';

export const ICONOS: Record<Destino, string> = {
  reservar: 'reservar', horario: 'horario', bonos: 'bonos', equipo: 'contacto', estudio: 'estudio', app: 'enlace',
  whatsapp: 'whatsapp', llamar: 'llamar', correo: 'correo', 'como-llegar': 'mapa',
};
// Iconos propios al estilo de los de una app: dibujo blanco sobre un color.
const ICONO = {
  reservar: [CalendarDays, '#ff7a59', '#f0456b'], horario: [Clock, '#5aa9ff', '#3b6ef5'], bonos: [Ticket, '#ffb648', '#f5862e'],
  contacto: [Users, '#a78bfa', '#7c5cf0'], estudio: [Store, '#3ccfcf', '#1a9bb0'], enlace: [Link2, '#8b95a7', '#5b6478'],
  whatsapp: [MessageCircle, '#4ade80', '#16a34a'], llamar: [Phone, '#4ade80', '#16a34a'], correo: [Mail, '#60a5fa', '#2563eb'],
  mapa: [MapPin, '#fb7185', '#e11d48'], galeria: [Foto, '#f472b6', '#c026d3'], musica: [Music, '#34d399', '#059669'],
  prueba: [Sparkles, '#facc15', '#eab308'],
} as const;
export const IconoBio = ({ nombre, className }: { nombre: string; className?: string }) => {
  const [Dibujo, de, a] = ICONO[nombre as keyof typeof ICONO] ?? ICONO.enlace;
  return (
    <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-[10px] text-white', className)} style={{ background: `linear-gradient(160deg, ${de}, ${a})` }}>
      <Dibujo className="size-[62%]" strokeWidth={2.2} />
    </span>
  );
};
/** Texto legible encima del color de marca. */
const sobre = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160 ? '#111111' : '#ffffff';
};
// 8px, el radio de los botones de la app.
const RADIO = { recto: '2px', redondo: '8px', contorno: '8px' } as const;
const TITULO = { s: '20px', m: '26px', l: '32px' } as const;
const nota = (media: number) => media.toLocaleString('es-ES', { minimumFractionDigits: 1 });
async function compartir(titulo: string) {
  const url = window.location.href;
  if (navigator.share) await navigator.share({ title: titulo, url }).catch(() => {});
  else await navigator.clipboard.writeText(url).catch(() => {});
}

export function PaginaBio({ doc, datos, urls, previa, className }: { doc: DocumentoBio; datos: DatosBio; urls: Record<string, string>; previa?: boolean; className?: string }) {
  const d = doc.diseno;
  // Una hoja por enlace pedido, y ninguna se desmonta: abrir otra no corta un cobro a medias ni borra lo escrito.
  const [hojas, setHojas] = useState<string[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const abrir = (enlace: string) => {
    const href = `${enlace}&embed=1`;
    setHojas((h) => (h.includes(href) ? h : [...h, href]));
    setAbierta(href);
  };
  const vivos = useDatosWidget(datos.estudio.slug, '');
  const marca = d.marca ?? (/^#[0-9a-f]{6}$/i.test(datos.color) ? datos.color : '#1c1c1c');
  const cta: CSSProperties = { background: marca, color: sobre(marca) };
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
  const nombre = (
    <h1 className={cn('flex items-center gap-1.5 leading-tight', d.cabecera !== 'portada' && 'justify-center')} style={{ fontFamily: fuente.titulos, fontWeight: fuente.pesoTitulo, fontSize: TITULO[d.titulo] }}>
      {datos.nombre}
      {datos.verificado && <BadgeCheck role="img" aria-label="Perfil verificado" className="size-6 shrink-0 fill-[#1d9bf0] text-white" />}
    </h1>
  );
  return (
    <div
      className={cn('relative w-full overflow-hidden', previa && 'flex flex-col', className)}
      style={{ ...(previa ? fondo : null), color: d.texto, fontFamily: fuente.texto }}
      // En la vista previa nada navega. En la página, todo lo de reservar se abre aquí mismo, en el widget.
      onClickCapture={(e) => {
        const enlace = (e.target as Element).closest('a');
        if (previa) { if (enlace) e.preventDefault(); return; }
        const href = enlace?.getAttribute('href') ?? '';
        // Comprar un bono o cuota (sale a Stripe) y «Mis reservas» (necesita la cabecera de la cuenta) van a la página entera.
        if (!href.startsWith('/reservar/') || enlace!.hasAttribute('data-pagina') || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        abrir(href);
      }}
    >
      {/* En la página, el fondo va fijo detrás y el documento no rebota: así no asoma otro color arriba ni abajo. */}
      {!previa && <style>{`html,body{background:${d.fondoColor}!important;overscroll-behavior-y:none}`}</style>}
      {!previa && <div aria-hidden className="fixed inset-x-0 top-0 h-lvh" style={fondo} />}
      {d.fondo === 'video' && fondoUrl && (
        <video src={fondoUrl} autoPlay muted loop playsInline aria-hidden className={cn('inset-x-0 top-0 w-full object-cover motion-reduce:hidden', previa ? 'absolute h-full' : 'fixed h-lvh')} />
      )}
      <main className="relative mx-auto flex w-full max-w-[460px] flex-col items-center gap-3 px-4 pb-8 pt-8 text-center">
        {d.cabecera === 'portada' ? (
          // Sin foto de portada se usa el color de marca: un logo estirado se ve mal.
          <div className={cn('relative -mx-4 -mt-8 flex w-[calc(100%+32px)] flex-col items-start justify-end overflow-hidden p-5 text-left text-white', url(d.cabeceraArchivo) ? 'h-[340px]' : 'h-[220px]')} style={{ background: marca }}>
            {url(d.cabeceraArchivo)
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={url(d.cabeceraArchivo)} alt="" className="absolute inset-0 size-full object-cover" />
              : datos.logoUrl
                // eslint-disable-next-line @next/next/no-img-element
                && <img src={datos.logoUrl} alt="" className="absolute left-5 top-16 size-20 rounded-2xl bg-white object-contain p-2" />}
            <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
            <div className="relative">
              {nombre}
              {(datos.valoraciones || s.ciudad) && <p className="mt-1 text-[13px] font-medium">{[datos.valoraciones && `★ ${nota(datos.valoraciones.media)} (${datos.valoraciones.total})`, s.ciudad].filter(Boolean).join(' · ')}</p>}
            </div>
          </div>
        ) : (
          <>
            {d.cabecera === 'inmersiva' ? (
              <div className="-mt-8 flex h-[360px] w-[calc(100%+32px)] max-w-none shrink-0 items-center justify-center self-center [mask-image:linear-gradient(black_60%,transparent)]" style={{ background: marca }}>
                {url(d.cabeceraArchivo)
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={url(d.cabeceraArchivo)} alt="" className="size-full object-cover" />
                  : datos.logoUrl
                    // eslint-disable-next-line @next/next/no-img-element
                    && <img src={datos.logoUrl} alt="" className="size-28 rounded-3xl bg-white object-contain p-2" />}
              </div>
            ) : d.cabecera === 'banner' ? (
              <>
                <div className="-mt-8 h-40 w-[calc(100%+32px)] max-w-none shrink-0 self-center" style={{ background: marca }}>
                  {url(d.cabeceraArchivo)
                    // eslint-disable-next-line @next/next/no-img-element
                    && <img src={url(d.cabeceraArchivo)} alt="" className="size-full object-cover" />}
                </div>
                {datos.logoUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={datos.logoUrl} alt="" className="relative -mt-14 size-24 rounded-full border-4 border-white bg-white object-contain" />
                  : <span aria-hidden className="relative -mt-14 grid size-24 place-items-center rounded-full border-4 border-white text-[34px] font-semibold" style={cta}>{datos.nombre.slice(0, 1)}</span>}
              </>
            ) : cabecera
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={cabecera} alt="" className="size-24 rounded-full object-cover" />
              : <span aria-hidden className="grid size-24 place-items-center rounded-full text-[34px] font-semibold" style={cta}>{datos.nombre.slice(0, 1)}</span>}
            {usuario && !usuario.includes('/') && <p className="text-[13px] opacity-65">@{usuario}</p>}
            {nombre}
            {(datos.valoraciones || s.ciudad) && <p className="text-[13px] opacity-75">{[datos.valoraciones && `★ ${nota(datos.valoraciones.media)} (${datos.valoraciones.total} valoraciones)`, s.ciudad].filter(Boolean).join(' · ')}</p>}
          </>
        )}
        <button type="button" aria-label="Compartir" onClick={() => { if (!previa) void compartir(datos.nombre); }}
          className={cn('absolute right-3 grid size-11 place-items-center rounded-full bg-white/90 text-[#111] shadow-sm', d.cabecera === 'portada' ? 'top-3' : 'top-2')}>
          <Share size={18} aria-hidden />
        </button>
        {doc.texto && <p className="whitespace-pre-line text-[14px] leading-5">{doc.texto}</p>}
        {redes.length > 0 && (
          <nav aria-label="Redes del estudio" className="flex flex-wrap justify-center gap-3">
            {redes.map((r) => <a key={r.id} href={r.href} target="_blank" rel="noopener noreferrer" aria-label={r.label} title={r.label} className="grid size-11 place-items-center rounded-full bg-white text-[#111] shadow-sm"><IconoRed id={r.id} /></a>)}
          </nav>
        )}
        <div className="flex w-full flex-row flex-wrap gap-3">
          {!previa && datos.misReservas && vivos.autenticado && (
            <a data-pagina="" href={`/reservar/${encodeURIComponent(s.slug)}?tab=misreservas&ref=bio`} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left" style={tarjeta}>
              <IconoBio nombre="reservar" />
              <span className="min-w-0 flex-1 text-[14px] font-semibold">Mis reservas</span>
              <ChevronRight size={18} aria-hidden className="shrink-0 opacity-40" />
            </a>
          )}
          {doc.bloques.map((b) => {
            if (!b.visible || !vigente(b)) return null;
            if (b.tipo === 'proximas') return <Proximas key={b.id} slug={s.slug} slots={vivos.slots} tarjeta={tarjeta} cta={cta} abrir={(id) => { if (!previa) abrir(`/reservar/${encodeURIComponent(s.slug)}?tab=clases&paso=ficha&clase=${encodeURIComponent(id)}&ref=bio`); }} />;
            if (b.tipo === 'precios') return <Precios key={b.id} slug={s.slug} planes={vivos.planesTarifa} tarjeta={tarjeta} cta={cta} />;
            if (b.tipo === 'prueba') return <Precios key={b.id} soloPrueba slug={s.slug} planes={vivos.planesTarifa} tarjeta={tarjeta} cta={cta} />;
            return <BloqueBio key={b.id} bloque={b} datos={datos} urls={urls} tarjeta={tarjeta} cta={cta} />;
          })}
        </div>
        {(d.verMarca || !datos.puedeOcultarMarca) && (
          <a href={LEGAL.url} target="_blank" rel="noopener" className="mt-3 flex min-h-11 items-center gap-1.5 text-[12px] font-medium opacity-70">
            Powered by <LogoTentare formato="horizontal" tinta={sobre(d.fondoColor) === '#ffffff' ? 'blanco' : 'tinta'} alto={16} decorativo /><span className="sr-only">Tentare</span>
          </a>
        )}
      </main>
      {hojas.map((href) => <HojaReserva key={href} href={href} abierta={abierta === href} onCerrar={() => setAbierta(null)} />)}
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

const fechaCorta = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ_ESTUDIO }).format(new Date(iso));
function cuando(iso: string) {
  if (fechaCorta(iso) === fechaCorta(new Date().toISOString())) return 'Hoy';
  if (fechaCorta(iso) === fechaCorta(new Date(Date.now() + 86_400_000).toISOString())) return 'Mañana';
  return new Intl.DateTimeFormat('es-ES', { timeZone: TZ_ESTUDIO, weekday: 'short', day: 'numeric' }).format(new Date(iso));
}
const Titular = ({ texto, children }: { texto: string; children: ReactNode }) => (
  <span className="flex items-center justify-between gap-2 px-1"><span className="text-[15px] font-semibold">{texto}</span>{children}</span>
);

// Sin clases publicadas (o mientras cargan) el bloque no se pinta.
function Proximas({ slug, slots, tarjeta, cta, abrir }: { slug: string; slots: ReturnType<typeof useDatosWidget>['slots']; tarjeta: CSSProperties; cta: CSSProperties; abrir: (id: string) => void }) {
  const ahora = new Date().toISOString();
  const tres = slots.filter((s) => s.inicio > ahora).sort((a, b) => a.inicio.localeCompare(b.inicio)).slice(0, 3);
  if (!tres.length) return null;
  const enlace = `/reservar/${encodeURIComponent(slug)}?tab=clases&ref=bio`;
  return (
    <section aria-label="Próximas clases" className="flex w-full flex-col gap-2 text-left">
      <Titular texto="Próximas clases"><a href={enlace} className="min-h-9 content-center text-[13px] underline opacity-70">Ver horario</a></Titular>
      {tres.map((s) => {
        const libres = s.aforoMaximo - s.ocupadas;
        return (
          <div key={s.id} className="flex items-center gap-3 px-4 py-3" style={tarjeta}>
            <span className="w-12 shrink-0">
              <span className="block text-[17px] font-semibold leading-5 tabular-nums">{horaEstudio(s.inicio)}</span>
              <span className="block text-[11.5px] opacity-60">{cuando(s.inicio)}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold">{s.claseNombre}</span>
              <span className="block text-[12px] opacity-65">{s.abreEl ? 'Aún no abierta' : libres <= 0 ? 'Completa' : libres === 1 ? 'Queda 1 plaza' : `${libres} plazas`}</span>
            </span>
            <button type="button" onClick={() => abrir(s.id)} className="min-h-10 shrink-0 rounded-lg px-4 text-[13px] font-semibold" style={libres > 0 && !s.abreEl ? cta : { border: '1px solid currentColor' }}>
              {s.abreEl ? 'Ver' : libres > 0 ? 'Reservar' : 'Lista de espera'}
            </button>
          </div>
        );
      })}
    </section>
  );
}

function Precios({ slug, planes, tarjeta, cta, soloPrueba }: { soloPrueba?: boolean; slug: string; planes: ReturnType<typeof useDatosWidget>['planesTarifa']; tarjeta: CSSProperties; cta: CSSProperties }) {
  const venta = planes.filter((p) => p.activo && (soloPrueba ? p.esPrueba === true : p.precio > 0)).sort((a, b) => Number(!!b.esPrueba) - Number(!!a.esPrueba) || a.precio - b.precio).slice(0, 3);
  if (!venta.length) return null;
  const href = `/reservar/${encodeURIComponent(slug)}?${soloPrueba ? 'tab=clases&prueba=1' : 'tab=planes'}&ref=bio`;
  const fuera = soloPrueba ? {} : { 'data-pagina': '', target: '_blank', rel: 'noopener noreferrer' };
  return (
    <section aria-label={soloPrueba ? 'Clase de prueba' : 'Bonos y tarifas'} className="flex w-full flex-col gap-2 text-left">
      <Titular texto={soloPrueba ? 'Clase de prueba' : 'Bonos y tarifas'}><a {...fuera} href={href} className="min-h-9 content-center text-[13px] underline opacity-70">Ver todos</a></Titular>
      {venta.map((p) => (
        <a key={p.id} {...fuera} href={href} className="flex min-h-16 items-center gap-3 px-4 py-2.5" style={tarjeta}>
          <IconoBio nombre={p.esPrueba ? 'prueba' : 'bonos'} />
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold leading-5">{p.nombre}</span>
            {p.esPrueba && <span className="mt-0.5 inline-block rounded-full px-2 text-[11px] font-semibold" style={cta}>Para probar</span>}
          </span>
          <span className="shrink-0 text-[15px] font-semibold tabular-nums">
            {p.precio.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: p.precio % 1 ? 2 : 0 })}{p.tipo === 'MENSUAL' && <span className="text-[12px] font-normal opacity-60">/mes</span>}
          </span>
        </a>
      ))}
    </section>
  );
}

function BloqueBio({ bloque: b, datos, urls, tarjeta, cta }: { bloque: Bloque; datos: DatosBio; urls: Record<string, string>; tarjeta: CSSProperties; cta: CSSProperties }) {
  if (b.tipo === 'enlace') return <EnlaceBio enlace={b} datos={datos} urls={urls} tarjeta={tarjeta} cta={cta} />;
  if (b.tipo === 'titulo') return b.titulo ? <h2 className="w-full pt-2 text-[17px] font-semibold [overflow-wrap:anywhere]">{b.titulo}</h2> : null;
  if (b.tipo === 'texto') return b.texto ? <p className="w-full whitespace-pre-line text-[14px] leading-5 [overflow-wrap:anywhere]">{b.texto}</p> : null;
  if (b.tipo === 'pregunta') return b.titulo && b.texto ? (
    <details className="group w-full text-left [overflow-wrap:anywhere]" style={tarjeta}>
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-[14px] font-semibold">
        <span className="min-w-0 flex-1">{b.titulo}</span>
        <ChevronDown size={18} aria-hidden className="shrink-0 opacity-40 group-open:rotate-180" />
      </summary>
      <p className="whitespace-pre-line px-4 pb-4 text-[13.5px] leading-5 opacity-80">{b.texto}</p>
    </details>
  ) : null;
  if (!('url' in b) && !('fotos' in b)) return null;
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
  const icono = e.destino ? ICONOS[e.destino] : 'enlace';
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
  if (e.vista === 'mosaico') return (
    <a href={href} target={externo ? '_blank' : undefined} rel="noopener noreferrer" className="relative flex aspect-square w-[calc(50%-6px)] flex-col justify-end overflow-hidden text-left"
      style={imagen ? { ...tarjeta, color: '#fff' } : { ...cta, borderRadius: tarjeta.borderRadius, boxShadow: tarjeta.boxShadow }}>
      {imagen ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imagen} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
          <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
        </>
      ) : <IconoBio nombre={icono} className="absolute left-3 top-3" />}
      <span className="relative p-3 text-[14px] font-semibold leading-5 [overflow-wrap:anywhere]">{tituloEnlace(e)}</span>
    </a>
  );
  // Reservar es lo primero que se quiere hacer: botón grande con el color de marca.
  if (e.destino === 'reservar' && e.vista === 'normal') return (
    <a href={href} className="flex min-h-16 w-full flex-col items-center justify-center px-4 py-2" style={{ ...cta, borderRadius: tarjeta.borderRadius, boxShadow: tarjeta.boxShadow }}>
      <span className="text-[17px] font-semibold">{e.etiqueta || 'Reservar clase'}</span>
      <span className="text-[12.5px] opacity-80">{e.subtitulo || 'Elige día y hora'}</span>
    </a>
  );
  const grande = e.vista === 'foto' && imagen;
  return (
    <a href={href} target={externo ? '_blank' : undefined} rel="noopener noreferrer" className={cn('block w-full overflow-hidden text-left', grande && '!rounded-[22px]')} style={tarjeta}>
      {grande && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imagen} alt="" className="h-36 w-full object-cover" />
      )}
      <span className="flex min-h-16 items-center gap-3 px-4 py-2.5">
        {!grande && (e.vista === 'miniatura' && imagen
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={imagen} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
          : <IconoBio nombre={icono} />)}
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
