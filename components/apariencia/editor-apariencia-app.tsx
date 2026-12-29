'use client';

// Piezas compartidas por el único editor (App, Widgets y Página de reservas).
import { useEffect, useRef, useState, type RefObject } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ExternalLink, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { inputCls } from '@/components/configuracion/estilos';
import { hrefDeTarjeta } from '@/lib/configuracion/destino';
import { MarcoIphone, PANTALLA_IPHONE, useEscalaIphone } from '@/components/ui/marco-iphone';
import { acentoElegidoFiel, colorCorregido, colorDelBoton, type AparienciaApp } from '@/lib/student/apariencia';
import { hexToHsl, hslToHex } from '@/lib/color-utils';
import { pintarBorrador } from '@/lib/apariencia/borrador-en-marco';
import { MENSAJE_BANNER, MENSAJE_BANNER_LISTO, type BannerApp } from '@/lib/banner-app';
import { MENSAJE_CONTENIDO, MENSAJE_CONTENIDO_LISTO, type ContenidoEnBorrador } from '@/lib/student/borrador-contenido';
import { NOMBRE_MARCO_SOLO_MIRAR } from '@/lib/student/solo-mirar';
import { Segmentado } from './segmentado';
export { Segmentado };

export const HEX = /^#[0-9a-fA-F]{6}$/;

export { borradorDe, mismaApp, type Borrador } from '@/lib/editor-web/apariencia';

export function CampoColor({ etiqueta, valor, onChange }: { etiqueta: string; valor: string; onChange: (v: string) => void }) {
  const valido = HEX.test(valor);
  return (
    <div className="flex items-center gap-3">
      <input
        type="color"
        aria-label={etiqueta}
        value={valido ? valor : '#000000'}
        onChange={e => onChange(e.target.value)}
        className="h-11 w-12 shrink-0 cursor-pointer rounded-lg border border-input bg-card p-1"
      />
      <input
        type="text"
        aria-label={`${etiqueta} en hexadecimal`}
        aria-invalid={!valido}
        value={valor}
        onChange={e => onChange(e.target.value.trim())}
        spellCheck={false}
        autoComplete="off"
        className={cn(inputCls, 'w-32 font-mono', !valido && 'border-destructive')}
      />
    </div>
  );
}

/** Un color a mano para la app, avisando cuando hay que corregirlo para que se lea. */
export function ColorPropio({ etiqueta, valor, app, onChange, boton = false, onTalCual }: { etiqueta: string; valor: string; app: AparienciaApp; onChange: (v: string) => void; boton?: boolean; onTalCual?: () => void }) {
  // Contra el mismo color pasado por HSL: así un redondeo no cuenta como ajuste.
  const hsl = HEX.test(valor) ? hexToHsl(valor) : null;
  const nuevoBoton = boton && app.botonContraste === 'texto';
  const corregido = !nuevoBoton && !!hsl && colorCorregido(valor, app).accent !== hslToHex(hsl);
  const enTextos = corregido ? (boton ? colorCorregido(valor, app) : acentoElegidoFiel(valor, app)).accent : '';
  const relleno = !boton && corregido && acentoElegidoFiel(valor, app).accentSoft === valor;
  return (
    <>
      <CampoColor etiqueta={etiqueta} valor={valor} onChange={onChange} />
      {!HEX.test(valor) && <p role="alert" className="text-sm text-destructive">Escríbelo como #RRGGBB: seis cifras, por ejemplo #7C3AED.</p>}
      {corregido && <p className="text-[12px] leading-relaxed text-muted-foreground">
        {relleno
          ? `Los rellenos van en ${valor}. Como es claro, los textos y enlaces usan ${enTextos} para que se lean.`
          : `Se mostrará como ${enTextos} para mantener el contraste. El valor elegido se conserva al guardar.`}
      </p>}
      {corregido && boton && onTalCual && <button type="button" className="min-h-9 rounded-lg border border-input px-3 text-[12px] font-medium hover:bg-muted" onClick={onTalCual}>Usar {valor} tal cual</button>}
      {nuevoBoton && hsl && <p className="text-[12px] text-muted-foreground">Se conserva el fondo {valor}. Texto {colorDelBoton(null, app)?.accentForeground} para que se lea.</p>}
    </>
  );
}

/** Las dos pantallas que se pueden mirar: la de entrada y la de dentro. */
const PANTALLAS = [
  { id: 'inicio', texto: 'Inicio', ruta: '' },
  { id: 'entrada', texto: 'Entrada', ruta: '/acceso' },
  { id: 'datos', texto: 'Tus datos', ruta: '/acceso/registro?vista=tus-datos' },
] as const;
export type PantallaId = (typeof PANTALLAS)[number]['id'];

/**
 * Con la página oculta, la app del iframe enseña el cartel «Estamos preparando
 * esta página» y no el borrador: se dice encima, en vez de dejar que parezca
 * que el estilo no se aplica.
 *
 * ⚠️ No se abre la app «solo para la vista previa»: el cierre lo decide el
 * SERVIDOR en el layout de la app y en cada ruta que lee o escribe
 * (lib/publico/pagina-cerrada-peticion.ts), y la sesión del panel no viaja en
 * cookie (va en el `Authorization` de cada llamada), así que el layout no
 * tiene cómo saber que quien mira es la propietaria. Una excepción por URL o
 * por galleta nueva sería una puerta para enseñar una página oculta, que es
 * justo lo que la dueña ha pedido que no pase.
 */
function AvisoPaginaOculta() {
  return (
    <div role="note" data-testid="aviso-pagina-oculta-apariencia" className="mb-3 flex max-w-[332px] items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-foreground">
      <EyeOff size={15} className="mt-0.5 shrink-0 text-warning" aria-hidden />
      <p className="text-pretty">
        <strong className="font-semibold">Tu página está oculta</strong>, así que aquí (y a tus clientes) se ve «Estamos preparando esta página» en vez de tu app. Lo que publiques se verá en cuanto la hagas visible.{' '}
        <Link href={hrefDeTarjeta('pagina-publica')} className="inline-flex items-center gap-0.5 font-medium underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          Cambiarlo<ArrowUpRight size={12} aria-hidden />
        </Link>
      </p>
    </div>
  );
}

/** Manda un borrador a la app del marco, y otra vez cuando ella avisa de que ya lo está esperando. */
function useMandarAlMarco(ref: RefObject<HTMLIFrameElement | null>, tipo: string, tipoListo: string, campo: string, valor: unknown) {
  useEffect(() => {
    if (valor === undefined) return;
    const enviar = () => ref.current?.contentWindow?.postMessage({ tipo, [campo]: valor }, window.location.origin);
    const oir = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.source === ref.current?.contentWindow && e.data?.tipo === tipoListo) enviar();
    };
    window.addEventListener('message', oir);
    enviar();
    return () => window.removeEventListener('message', oir);
  }, [ref, tipo, tipoListo, campo, valor]);
}

export function VistaPrevia({ slug, css, recarga, pantalla, onPantalla, paginaOculta = false, banner, contenido, fondo = '#F1F1F3' }: {
  slug: string; css: string; recarga: number; pantalla: PantallaId; onPantalla: (p: PantallaId) => void; paginaOculta?: boolean;
  /** El banner sin guardar; sin esta prop la app enseña el publicado. */
  banner?: BannerApp | null;
  /** El mensaje y las tarjetas que se están editando, antes de guardarlos. */
  contenido?: ContenidoEnBorrador;
  /** El color que se ve mientras carga el marco: el del estilo elegido, no un pantallazo blanco. */
  fondo?: string;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [cargando, setCargando] = useState(true);
  // El borrador se repinta en cada cambio; al cargar (o recargar) la app, en `onLoad`.
  useEffect(() => { pintarBorrador(ref.current, css); }, [css]);
  // El banner y el contenido del Inicio no son CSS: se mandan a la app del marco.
  useMandarAlMarco(ref, MENSAJE_BANNER, MENSAJE_BANNER_LISTO, 'banner', banner);
  useMandarAlMarco(ref, MENSAJE_CONTENIDO, MENSAJE_CONTENIDO_LISTO, 'contenido', contenido);
  // Cambiar de pantalla o recargar monta un iframe nuevo: se funde para que no
  // dé el salto de blanco → app.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setCargando(true); }, [pantalla, recarga]);
  const ruta = PANTALLAS.find(p => p.id === pantalla)?.ruta ?? '';
  // La app se pinta a 402 × 874, como en un iPhone 17, y el marco la reduce a lo que cabe.
  const escala = useEscalaIphone();
  return (
    <div className="flex flex-col items-center">
      {paginaOculta && <AvisoPaginaOculta />}
      <div className="mb-3">
        <Segmentado
          etiqueta="Pantalla de la vista previa"
          valor={pantalla}
          opciones={PANTALLAS.map(p => ({ valor: p.id, texto: p.texto }))}
          onChange={onPantalla}
        />
      </div>
      <MarcoIphone escala={escala} tinta="auto" indicador="auto">
        <div className="relative" style={{ width: PANTALLA_IPHONE.ancho, height: PANTALLA_IPHONE.alto, background: fondo }}>
        {cargando && <span role="status" aria-label="Cargando la vista previa" className="absolute top-1/2 left-1/2 size-10 -translate-x-1/2 -translate-y-1/2 animate-spin rounded-full border-4 border-black/10 border-t-black/40 motion-reduce:animate-none" />}
        <iframe
          key={`${recarga}-${pantalla}`}
          ref={ref}
          title="Vista previa de la app de tus clientes"
          name={NOMBRE_MARCO_SOLO_MIRAR}
          src={`/portal/${encodeURIComponent(slug)}${ruta}`}
          onLoad={() => { pintarBorrador(ref.current, css); setCargando(false); }}
          className="relative transition-opacity duration-300"
          style={{ width: PANTALLA_IPHONE.ancho, height: PANTALLA_IPHONE.alto, border: 0, opacity: cargando ? 0 : 1 }}
        />
        </div>
      </MarcoIphone>
      <a
        href={`/portal/${encodeURIComponent(slug)}${ruta}`}
        target="_blank"
        rel="noreferrer"
        className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-muted-foreground hover:text-foreground"
      >
        Abrir la app publicada <ExternalLink size={12} aria-hidden />
      </a>
    </div>
  );
}
