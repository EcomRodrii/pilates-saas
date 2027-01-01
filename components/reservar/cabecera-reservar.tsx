'use client';

// La cabecera de la página suelta /reservar/[slug] (F3 del rediseño «/reservar
// = estilo de la app de la alumna», 29-sep-2026).
//
// El lenguaje es el de la cabecera de la app de sus alumnas
// (components/student/shell/StudioHeader.tsx): su marca a la izquierda —logo o
// inicial, nombre y, discreta debajo, la ciudad— y a la derecha lo mínimo.
// Dos caras, igual que allí:
//
//   · `sobreFoto`: flota sobre la portada, en crema y con botones «de cristal».
//     Los colores fijos salen de lib/reservar/portada.ts, con su test de
//     contraste contra el peor píxel de foto posible.
//   · Sin foto (la portada oculta, o la ficha, el acceso, los datos y el pago):
//     sobre el fondo de la página, con los tokens `--portal-*` de siempre y
//     «Acceder» en el color de la marca.
//
// ⚠️ Qué se fue de la barra, y adónde: el teléfono y «Mis reservas» en el
// móvil pasan al menú. En 390 px la barra de antes partía «Mis reservas» en
// dos líneas y bajaba «Acceder» a una segunda fila; aquí la regla es una fila
// siempre, con el nombre del estudio recortándose si hace falta. En escritorio
// «Mis reservas» sigue a la vista (sitio hay), y el teléfono también va al
// menú: el pie ya lo enseña, y en la barra competía con la marca.
//
// Nunca se monta en el widget incrustado (`embed=1`): allí la web del estudio
// ya tiene su cabecera, y la página pinta la suya compacta de siempre.

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Menu, Phone } from 'lucide-react';
import { cq, sans, serif } from '@/lib/reservar-publico-tokens';
import { inicialDe } from '@/lib/monograma-estudio';
import {
  ANCHO_PAGINA, BORDE_CRISTAL_SOBRE_FOTO, CRISTAL_SOBRE_FOTO, TINTA_SOBRE_CREMA, TINTA_SOBRE_FOTO, TINTA_SUAVE_SOBRE_FOTO,
} from '@/lib/reservar/portada';
import { alFallarImagenServida } from '@/lib/imagenes-por-defecto';
import { urlServida } from '@/lib/student/imagen-servida';
import { caraDeLaMarca, esLogoAlargado, esLogoApaisado, type LogoMedido } from '@/lib/reservar/marca-cabecera';

/** El margen lateral de la página: el mismo que las pestañas, el contenido y el pie. */
export const MARGEN_PAGINA = cq(20, 3.8, 48);

/** Alto de los controles de la barra. 42 y no los 46 de antes: la barra entera mide menos, y sigue por encima de los 24 px de WCAG 2.5.8. */
const ALTO_CONTROL = 42;

/** Una entrada del menú «Más secciones» que cambia de pestaña. */
export interface EntradaMenu {
  id: string;
  label: string;
  activa: boolean;
  onElegir: () => void;
}

export interface NavegacionCabecera {
  /** Citas, El estudio, Mi cuenta… las que el estudio tenga activas. */
  secciones: readonly EntradaMenu[];
  misReservas: { cuantas: number; onAbrir: () => void };
  telefono: string | null;
}

export function CabeceraReservar({
  nombre, ciudad, logoUrl, logoHorizontal = false, sobreFoto, navegacion, socia, slug, onAcceder, onCerrarSesion, titulo,
}: {
  nombre: string;
  ciudad: string | null | undefined;
  logoUrl: string | null;
  /** El estudio quiere su logo a lo ancho, en el sitio de la inicial y el nombre. */
  logoHorizontal?: boolean;
  sobreFoto: boolean;
  /** En el listado, el título de la sección va en el sitio de la marca (que queda para el lector de pantalla). */
  titulo?: string;
  /**
   * `null` mientras se ve una reserva (la ficha, el acceso, los datos, el
   * pago): ahí la barra se queda con la marca y el acceso. Es lo que ya hacía
   * la de antes, y lo que vigila e2e/reservar-p6-callejones-y-doble-alta.spec.ts.
   */
  navegacion: NavegacionCabecera | null;
  socia: { nombre: string; email?: string; fotoUrl?: string | null } | null;
  slug: string;
  onAcceder: () => void;
  onCerrarSesion: () => void;
}) {
  const tinta = sobreFoto ? TINTA_SOBRE_FOTO : 'var(--portal-ink)';
  const tintaSuave = sobreFoto ? TINTA_SUAVE_SOBRE_FOTO : 'var(--portal-muted)';
  // Los botones «secundarios»: cristal sobre la foto, tarjeta sin ella.
  const secundario: CSSProperties = sobreFoto
    ? {
      background: CRISTAL_SOBRE_FOTO, border: `1px solid ${BORDE_CRISTAL_SOBRE_FOTO}`, color: TINTA_SOBRE_FOTO,
      backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
    }
    : { background: 'var(--portal-surface)', border: '1px solid var(--portal-line)', color: 'var(--portal-ink)' };
  // «Acceder»: en el color de la marca sobre el fondo de la página. Sobre la
  // foto va de cristal, como el resto: la acción principal de la portada es
  // «Ver el horario», y dos píldoras rellenas competirían entre sí.
  const primario: CSSProperties = sobreFoto
    ? secundario
    : { background: 'var(--portal-brand)', border: '1px solid var(--portal-brand)', color: 'var(--portal-brand-foreground)' };
  const pildora: CSSProperties = {
    height: ALTO_CONTROL, padding: '0 16px', borderRadius: 8,
    display: 'inline-flex', alignItems: 'center', gap: 7, flexShrink: 0,
    fontFamily: sans, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer',
  };
  const cuantas = navegacion?.misReservas.cuantas ?? 0;
  // En escritorio el menú puede quedarse vacío (sin más pestañas ni teléfono):
  // «Mis reservas» ya está en la barra. En el móvil nunca, porque la lleva él.
  const menuSoloMovil = !!navegacion && navegacion.secciones.length === 0 && !navegacion.telefono;

  return (
    <header
      style={{
        maxWidth: ANCHO_PAGINA, marginInline: 'auto',
        padding: `calc(${cq(12, 1.6, 20)} + env(safe-area-inset-top, 0px)) ${MARGEN_PAGINA} ${sobreFoto ? cq(6, 0.8, 10) : cq(12, 1.4, 16)}`,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
        color: tinta,
      }}
    >
      {/* ⚠️ `minWidth: 0` en toda la cadena: sin él, un nombre largo empuja los
          botones fuera de la pantalla en vez de recortarse (medido en la app de
          la alumna a 320 px, StudioHeader.tsx). */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        {titulo !== undefined ? (
          <>
            <span className="sr-only">{nombre}</span>
            {!sobreFoto && titulo && (
              <span style={{ fontFamily: serif, fontSize: 22, paddingBottom: 4, borderBottom: '2px solid var(--portal-brand)' }}>{titulo}</span>
            )}
          </>
        ) : (
          <MarcaEstudio logoUrl={logoUrl} nombre={nombre} ciudad={ciudad} sobreFoto={sobreFoto} aLoAncho={logoHorizontal} tintaSuave={tintaSuave} />
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        {navegacion && (
          <button
            type="button"
            onClick={navegacion.misReservas.onAbrir}
            className="reservar-solo-ancho reservar-boton reservar-foco"
            style={{ ...pildora, ...secundario }}
          >
            Mis reservas
            {cuantas > 0 && (
              <>
                <span aria-hidden="true" style={insignia(sobreFoto)}>{cuantas}</span>
                <span className="sr-only">, {cuantas} {cuantas === 1 ? 'próxima' : 'próximas'}</span>
              </>
            )}
          </button>
        )}

        {socia ? (
          <MenuCuenta socia={socia} slug={slug} onCerrarSesion={onCerrarSesion} estiloBoton={{ ...pildora, ...secundario }} />
        ) : (
          <button type="button" onClick={onAcceder} className="reservar-boton reservar-foco" style={{ ...pildora, ...primario }}>
            Acceder
          </button>
        )}

        {navegacion && (
          <MenuSecciones
            navegacion={navegacion}
            soloMovil={menuSoloMovil}
            estiloBoton={secundario}
            sobreFoto={sobreFoto}
          />
        )}
      </div>
    </header>
  );
}

/** Quién ha entrado: foto o inicial y nombre; al tocar, su correo, su panel y cerrar sesión. */
function MenuCuenta({ socia, slug, onCerrarSesion, estiloBoton }: {
  socia: { nombre: string; email?: string; fotoUrl?: string | null }; slug: string; onCerrarSesion: () => void; estiloBoton: CSSProperties;
}) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState({ top: 0, right: 0 });
  // Fijo y colgado de `body`, como «Más secciones»: la portada recorta lo que se sale de ella.
  function alternar() {
    const r = boton.current?.getBoundingClientRect();
    if (r) setRect({ top: r.bottom + 8, right: document.documentElement.clientWidth - r.right });
    setAbierto((v) => !v);
  }
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => { const t = e.target as Node; if (!caja.current?.contains(t) && !menu.current?.contains(t)) setAbierto(false); };
    const alMoverse = () => setAbierto(false);
    const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { setAbierto(false); boton.current?.focus(); } };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', alMoverse);
    window.addEventListener('scroll', alMoverse, { passive: true });
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', escape); window.removeEventListener('resize', alMoverse); window.removeEventListener('scroll', alMoverse); };
  }, [abierto]);
  const entrada: CSSProperties = {
    display: 'block', width: '100%', padding: '10px 14px', border: 0, background: 'transparent', color: 'var(--portal-ink)',
    fontFamily: sans, fontSize: 13, fontWeight: 600, textAlign: 'left', textDecoration: 'none', cursor: 'pointer',
  };
  return (
    <div ref={caja} style={{ position: 'relative', flexShrink: 0 }}>
      <button ref={boton} type="button" aria-expanded={abierto} aria-label={`Tu cuenta: ${socia.nombre}`} onClick={alternar}
        className="reservar-foco" style={{ ...estiloBoton, minWidth: ALTO_CONTROL, padding: '0 5px', justifyContent: 'center', gap: 8, borderRadius: 999 }}>
        {socia.fotoUrl
          // eslint-disable-next-line @next/next/no-img-element -- su foto de perfil, de Storage
          ? <img src={socia.fotoUrl} alt="" style={{ width: 30, height: 30, borderRadius: 999, objectFit: 'cover' }} />
          : <span aria-hidden="true" style={{
            width: 30, height: 30, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'var(--portal-brand)', color: 'var(--portal-brand-foreground)', fontSize: 12, fontWeight: 800,
          }}>{inicialDe(socia.nombre)}</span>}
        <span aria-hidden="true" className="reservar-solo-ancho" style={{ fontWeight: 600, maxWidth: 96, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {socia.nombre.split(' ')[0]}
        </span>
        <ChevronDown size={14} aria-hidden="true" className="reservar-solo-ancho" />
        <span className="sr-only">Has entrado como {socia.nombre}</span>
      </button>
      {abierto && typeof document !== 'undefined' && createPortal(
        <div ref={menu} className="reservar-menu" style={{
          position: 'fixed', right: rect.right, top: rect.top, zIndex: 100, minWidth: 220, maxWidth: 'min(280px, 80vw)', padding: '6px 0',
          background: 'var(--portal-surface)', color: 'var(--portal-ink)', border: '1px solid var(--portal-line)', borderRadius: 12,
          boxShadow: '0 12px 32px rgba(0,0,0,.14)', fontFamily: sans,
        }}>
          <div style={{ padding: '6px 14px 10px', borderBottom: '1px solid var(--portal-line)', overflowWrap: 'anywhere' }}>
            <strong style={{ display: 'block', fontSize: 13 }}>{socia.nombre}</strong>
            {socia.email && <span style={{ fontSize: 12, color: 'var(--portal-muted)' }}>{socia.email}</span>}
          </div>
          <a href={`/portal/${slug}`} className="reservar-foco" style={entrada}>Ir a mi panel</a>
          <button type="button" className="reservar-foco" style={entrada} onClick={() => { setAbierto(false); onCerrarSesion(); }}>Cerrar sesión</button>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** El numerito de «Mis reservas». Sobre la foto, crema: la marca de un estudio oscuro no se distinguiría del cristal. */
function insignia(sobreFoto: boolean): CSSProperties {
  return {
    minWidth: 18, height: 18, padding: '0 5px', borderRadius: 99,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 10.5, fontWeight: 800, lineHeight: 1,
    background: sobreFoto ? TINTA_SOBRE_FOTO : 'var(--portal-brand)',
    color: sobreFoto ? TINTA_SOBRE_CREMA : 'var(--portal-brand-foreground)',
  };
}

const LADO_MARCA = 36;
/** El logo a lo ancho: un poco más alto que el cuadrado, y con tope para que en 390 px quepan «Acceder» y el menú. */
const ALTO_LOGO_ANCHO = 42;
const ANCHO_MAX_LOGO = 180;

/**
 * Su logo, o su inicial sobre el color de su marca. Un logo apaisado (el
 * logotipo con el nombre al lado) se pinta como una raya a este tamaño y
 * además repetiría el nombre, que va escrito justo al lado: pasa a la inicial,
 * igual que en la app (`MarcaEstudio` de StudioHeader.tsx).
 *
 * ⚠️ Mientras el logo llega se ve la INICIAL, no el logo con su fondo blanco:
 * eso era un cuadrado blanco vacío sobre la foto durante el segundo largo que
 * tarda Storage en servirlo redimensionado (ver lib/reservar/marca-cabecera.ts).
 * El logo se monta desde el principio, encima e invisible, y aparece al cargar.
 *
 * Con `aLoAncho` (lo elige el estudio) y un logo alargado, el logo ocupa el sitio
 * de la inicial y del nombre: la marca no se escribe dos veces. El nombre sigue
 * para el lector de pantalla, y sin logo o con él roto se ve lo de siempre.
 */
function MarcaEstudio({ logoUrl, nombre, ciudad, sobreFoto, aLoAncho, tintaSuave }: {
  logoUrl: string | null; nombre: string; ciudad: string | null | undefined; sobreFoto: boolean; aLoAncho: boolean; tintaSuave: string;
}) {
  const [medido, setMedido] = useState<LogoMedido | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const cara = caraDeLaMarca({ logoUrl, medido, fallo, aLoAncho });
  const alCargar = (img: HTMLImageElement) => {
    if (!logoUrl) return;
    const { naturalWidth: w, naturalHeight: h } = img;
    setMedido({ src: logoUrl, apaisado: esLogoApaisado(w, h), alargado: esLogoAlargado(w, h) });
  };
  // Si llegó antes de que React se enganchara (caché, página que hidrata tarde), su `load` ya pasó.
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) alCargar(img);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar de logo
  }, [logoUrl]);

  const horizontal = cara === 'horizontal';
  const logo = cara === 'logo' || horizontal;
  return (
    <>
    <span aria-hidden="true" data-marca-estudio={cara} style={{
      position: 'relative', overflow: 'hidden',
      width: horizontal ? 'auto' : LADO_MARCA, height: horizontal ? ALTO_LOGO_ANCHO : LADO_MARCA,
      maxWidth: horizontal ? ANCHO_MAX_LOGO : undefined, flexShrink: horizontal ? 1 : 0, minWidth: 0,
      // Con logo (o llegando), el cuadrado redondeado del logo: así no cambia de forma al aparecer.
      borderRadius: cara === 'inicial' ? 999 : 10,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      // Un logo se diseña sobre blanco: su propio fondo, en los ocho estilos.
      background: logo ? '#FFFFFF' : 'var(--portal-brand)', color: 'var(--portal-brand-foreground)',
      fontFamily: sans, fontSize: 15, fontWeight: 800,
      boxShadow: logo
        ? (sobreFoto ? '0 1px 4px rgba(0,0,0,.28)' : '0 0 0 1px var(--portal-line)')
        : (sobreFoto ? `0 0 0 1.5px ${BORDE_CRISTAL_SOBRE_FOTO}` : 'none'),
    }}>
      {/* Mientras llega el estudio el nombre está vacío, y `inicialDe` daría
          «?»: el disco se queda liso ese instante. */}
      {!logo && (nombre.trim() ? inicialDe(nombre) : null)}
      {logoUrl && cara !== 'inicial' && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          // `key`: un logo nuevo es otra imagen, con sus propios reintentos.
          key={logoUrl}
          // Al doble de su hueco (pantallas retina), no el original de 1.280 px. A lo ancho el hueco es mayor, y
          // se pide así desde el principio para no descargarlo dos veces.
          src={urlServida(logoUrl, aLoAncho ? ANCHO_MAX_LOGO * 2 : LADO_MARCA * 2)}
          // Decorativo: el nombre va escrito justo al lado. Con `alt` se leía dos veces.
          alt=""
          decoding="async"
          width={LADO_MARCA}
          height={LADO_MARCA}
          onLoad={(e) => alCargar(e.currentTarget)}
          // Primero el original sin redimensionar; si tampoco carga, se queda la inicial.
          onError={(e) => {
            if (e.currentTarget.dataset.originalPuesto === '1') setFallo(logoUrl);
            else alFallarImagenServida(logoUrl)(e);
          }}
          style={horizontal
            ? { height: '100%', width: 'auto', maxWidth: '100%', padding: '4px 8px', objectFit: 'contain', background: '#FFFFFF' }
            : {
              position: 'absolute', inset: 0, width: '100%', height: '100%', padding: 3,
              objectFit: 'contain', background: '#FFFFFF',
              opacity: logo ? 1 : 0, transition: 'opacity .18s ease-out',
            }}
        />
      )}
    </span>
    {horizontal ? <span className="sr-only">{nombre}</span> : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{
          fontFamily: sans, fontSize: 15, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.2,
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        }}>
          {nombre}
        </span>
        {ciudad && (
          <span style={{
            fontFamily: sans, fontSize: 10.5, fontWeight: 700, letterSpacing: '.16em', textTransform: 'uppercase',
            lineHeight: 1.2, color: tintaSuave, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            {ciudad}
          </span>
        )}
      </div>
    )}
    </>
  );
}

/** Los elementos del menú que se ven ahora (el de «Mis reservas» solo existe en el móvil). */
function entradasVisibles(menu: HTMLElement | null): HTMLElement[] {
  if (!menu) return [];
  return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(el => el.offsetParent !== null);
}

/**
 * «Más secciones»: Citas, El estudio y Mi cuenta —las que el estudio tenga—,
 * más «Mis reservas» en el móvil y el teléfono del estudio.
 *
 * Un botón y un `<div role="menu">` en vez de un `<select>`: cada opción lleva
 * su estado activo y el teléfono es un enlace, que un `<select>` no permite.
 *
 * ⚠️ El menú se porta a `document.body` con `position: fixed`, calculado desde
 * el botón: la caja de la cabecera y la portada lleva `overflow: hidden` (la
 * foto de la portada se recorta en ella) y cualquier hijo `absolute` se
 * cortaba en su borde — encontrado en producción con el menú de antes.
 *
 * Teclado (patrón «menu button» de WAI-ARIA): al abrir, el foco va a la
 * primera opción; flechas, Inicio y Fin la mueven; Escape y Tab cierran y
 * devuelven el foco al botón.
 */
function MenuSecciones({ navegacion, soloMovil, estiloBoton, sobreFoto }: {
  navegacion: NavegacionCabecera;
  soloMovil: boolean;
  estiloBoton: CSSProperties;
  sobreFoto: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [rect, setRect] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const idMenu = useId();
  const { secciones, misReservas, telefono } = navegacion;

  useEffect(() => {
    if (!abierto) return;
    // `preventScroll`: el menú es fijo y ya está a la vista; sin esto, algún
    // navegador desplaza la página al enfocar y el menú se despega del botón.
    entradasVisibles(menuRef.current)[0]?.focus({ preventScroll: true });
    function fuera(e: PointerEvent) {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setAbierto(false);
    }
    // Calculado al abrir: si la página se mueve, el menú se quedaría flotando
    // lejos de su botón. Se cierra, que es lo que se espera de un desplegable.
    function alMoverse() { setAbierto(false); }
    document.addEventListener('pointerdown', fuera);
    window.addEventListener('resize', alMoverse);
    window.addEventListener('scroll', alMoverse, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', fuera);
      window.removeEventListener('resize', alMoverse);
      window.removeEventListener('scroll', alMoverse);
    };
  }, [abierto]);

  function abrir() {
    const b = btnRef.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    // `clientWidth` y no `innerWidth`: el `right` de un fijo se mide sin la
    // barra de desplazamiento, y con `innerWidth` el menú salía corrido.
    setRect({ top: r.bottom + 8, right: document.documentElement.clientWidth - r.right });
    setAbierto(true);
  }

  function cerrar(devolverFoco: boolean) {
    setAbierto(false);
    if (devolverFoco) btnRef.current?.focus();
  }

  function alTeclado(e: KeyboardEvent<HTMLDivElement>) {
    const items = entradasVisibles(menuRef.current);
    if (items.length === 0) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    const ir = (n: number) => { e.preventDefault(); items[(n + items.length) % items.length].focus(); };
    if (e.key === 'ArrowDown') ir(i + 1);
    else if (e.key === 'ArrowUp') ir(i - 1);
    else if (e.key === 'Home') ir(0);
    else if (e.key === 'End') ir(items.length - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); cerrar(true); }
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={abierto ? idMenu : undefined}
        aria-label="Más secciones"
        onClick={() => (abierto ? cerrar(false) : abrir())}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !abierto) { e.preventDefault(); abrir(); } }}
        className={`reservar-boton reservar-foco${soloMovil ? ' reservar-solo-movil' : ''}`}
        style={{
          position: 'relative', width: ALTO_CONTROL, height: ALTO_CONTROL, borderRadius: 999, flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
          ...estiloBoton,
        }}
      >
        <Menu size={18} aria-hidden="true" />
        {/* En el móvil «Mis reservas» vive aquí dentro: si tiene alguna próxima,
            un punto lo dice sin abrir el menú. En escritorio ya lo dice su botón. */}
        {misReservas.cuantas > 0 && (
          <span
            aria-hidden="true"
            className="reservar-solo-movil"
            style={{
              position: 'absolute', top: 8, right: 8, width: 8, height: 8, borderRadius: 99,
              background: sobreFoto ? TINTA_SOBRE_FOTO : 'var(--portal-brand)',
              boxShadow: sobreFoto ? 'none' : '0 0 0 2px var(--portal-surface)',
            }}
          />
        )}
      </button>

      {abierto && rect && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          id={idMenu}
          role="menu"
          aria-label="Más secciones"
          onKeyDown={alTeclado}
          className="reservar-menu"
          style={{
            position: 'fixed', top: rect.top, right: rect.right, zIndex: 100,
            minWidth: 220, maxWidth: 'calc(100vw - 24px)', padding: 6,
            display: 'flex', flexDirection: 'column', gap: 2,
            background: 'var(--portal-surface)', color: 'var(--portal-ink)',
            border: '1px solid var(--portal-line)', borderRadius: 16,
            boxShadow: '0 18px 40px -16px rgba(15,15,15,.35)', fontFamily: sans,
          }}
        >
          <button
            type="button"
            role="menuitem"
            // El foco vuelve al botón del menú y no se pierde en el `body` al
            // desmontarse la opción (la hoja que se abre lo toma si lo necesita).
            onClick={() => { cerrar(true); misReservas.onAbrir(); }}
            className="reservar-menu-item reservar-solo-movil"
            style={ITEM}
          >
            <span style={{ flex: 1 }}>Mis reservas</span>
            {misReservas.cuantas > 0 && (
              <>
                <span aria-hidden="true" style={insignia(false)}>{misReservas.cuantas}</span>
                <span className="sr-only">, {misReservas.cuantas} {misReservas.cuantas === 1 ? 'próxima' : 'próximas'}</span>
              </>
            )}
          </button>
          {secciones.map(s => (
            <button
              key={s.id}
              type="button"
              role="menuitem"
              aria-current={s.activa ? 'page' : undefined}
              onClick={() => { cerrar(true); s.onElegir(); }}
              className="reservar-menu-item"
              style={{ ...ITEM, fontWeight: s.activa ? 800 : 600 }}
            >
              {s.label}
            </button>
          ))}
          {telefono && (
            <>
              <div
                role="separator"
                className={secciones.length === 0 ? 'reservar-solo-movil' : undefined}
                style={{ height: 1, margin: '4px 10px', background: 'var(--portal-line)' }}
              />
              {/* El número a la vista y en el nombre accesible (WCAG 2.5.3):
                  quien lo dicta por voz dice lo que ve. */}
              <a
                role="menuitem"
                href={`tel:${telefono.replace(/\s+/g, '')}`}
                aria-label={`Llamar al ${telefono}`}
                onClick={() => cerrar(false)}
                className="reservar-menu-item"
                style={{ ...ITEM, color: 'var(--portal-muted)' }}
              >
                <Phone size={15} aria-hidden="true" />
                <span style={{ color: 'var(--portal-ink)', fontVariantNumeric: 'tabular-nums' }}>{telefono}</span>
              </a>
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * Una opción del menú. 44 px de alto: es lo que se toca con el pulgar en el
 * móvil (antes medían 34). El fondo NO va aquí sino en la clase
 * `.reservar-menu-item` (app/globals.css), para que el `:hover` y la activa
 * puedan pintarlo — un `background` en línea les ganaría.
 */
const ITEM: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 44, padding: '0 12px',
  borderRadius: 10, border: 'none', color: 'var(--portal-ink)',
  fontFamily: sans, fontSize: 14, fontWeight: 600, textAlign: 'left', textDecoration: 'none', cursor: 'pointer',
};
