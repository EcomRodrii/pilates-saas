'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { anfitrionPortal } from '@/lib/panel-portal';

// Lo que sale al lado del menú a sangre, como en el admin de Shopify (medido el 1-dic-2026): con el menú plegado, un
// rótulo negro para las filas sin vistas y una tarjeta negra con las vistas para las que las tienen; con él abierto, el
// rótulo con su atajo en el botón de plegar. Estilos en `globals.css` (`.menu-flotante`).
//
// Ratón: se abre al pasar por encima y aguanta lo justo para cruzar el hueco. Teclado: se abre al enfocar la fila;
// flecha derecha entra en la tarjeta, arriba y abajo la recorren, flecha izquierda o Escape vuelven a la fila.
// Con el dedo no hay flotante: tocar la fila navega.

export interface EnlaceFlotante { href: string; label: string }

const ESPERA_CERRAR = 120;

interface Pos { top: number; left: number }

export function ConFlotante({ etiqueta, atajo, enlaces, lado = 'derecha', className, children }: {
  etiqueta: string;
  /** Teclas que se enseñan junto al rótulo, ya escritas («⌘», «B»). */
  atajo?: readonly string[];
  /** Con dos o más enlaces es una tarjeta navegable; sin ellos, un rótulo. */
  enlaces?: readonly EnlaceFlotante[];
  lado?: 'derecha' | 'abajo';
  className?: string;
  children: React.ReactNode;
}) {
  const tarjeta = (enlaces?.length ?? 0) > 1;
  const caja = useRef<HTMLDivElement>(null);
  const flotante = useRef<HTMLDivElement>(null);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const pathname = usePathname();

  const parar = () => { if (espera.current) { clearTimeout(espera.current); espera.current = null; } };
  const cerrar = useCallback(() => { parar(); setPos(null); }, []);
  const abrir = () => {
    parar();
    const el = caja.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const menu = el.closest('[data-panel-menu]')?.getBoundingClientRect();
    if (lado === 'abajo') { setPos({ top: r.bottom + 6, left: r.left + r.width / 2 }); return; }
    // La tarjeta arranca a la altura de la fila (y sube si no cabe); el rótulo va centrado en ella.
    const alto = tarjeta ? (enlaces!.length * 30 + 8) : 0;
    setPos({ top: tarjeta ? Math.max(8, Math.min(r.top, window.innerHeight - alto - 8)) : r.top + r.height / 2, left: (menu?.right ?? r.right) + 5 });
  };
  const cerrarLuego = () => { parar(); espera.current = setTimeout(() => setPos(null), ESPERA_CERRAR); };

  // Navegar lo cierra, ajustado durante el render para que no quede un fotograma sobre la pantalla nueva.
  const [ruta, setRuta] = useState(pathname);
  if (ruta !== pathname) { setRuta(pathname); if (pos) setPos(null); }
  useEffect(() => parar, []);
  const abierto = pos !== null;
  useEffect(() => {
    if (!abierto) return;
    window.addEventListener('scroll', cerrar, true);
    window.addEventListener('resize', cerrar);
    return () => { window.removeEventListener('scroll', cerrar, true); window.removeEventListener('resize', cerrar); };
  }, [abierto, cerrar]);

  const filas = () => [...(flotante.current?.querySelectorAll<HTMLAnchorElement>('a') ?? [])];
  const aLaFila = () => caja.current?.querySelector<HTMLElement>('a, button')?.focus();

  return (
    <div
      ref={caja}
      className={className}
      onPointerEnter={e => { if (e.pointerType === 'mouse') abrir(); }}
      onPointerLeave={e => { if (e.pointerType === 'mouse') cerrarLuego(); }}
      onFocus={e => { if (e.target.matches(':focus-visible')) abrir(); }}
      onBlur={e => { if (!flotante.current?.contains(e.relatedTarget as Node | null)) cerrarLuego(); }}
      onClick={() => cerrar()}
      onKeyDown={e => {
        if (e.key === 'Escape' && abierto) { e.stopPropagation(); cerrar(); }
        if (e.key === 'ArrowRight' && tarjeta) {
          e.preventDefault(); abrir();
          requestAnimationFrame(() => filas()[0]?.focus());
        }
      }}
    >
      {children}
      {pos && createPortal(
        <div
          ref={flotante}
          data-menu-flotante={tarjeta ? 'tarjeta' : 'rotulo'}
          data-lado={lado}
          role={tarjeta ? 'group' : 'tooltip'}
          aria-label={tarjeta ? etiqueta : undefined}
          className="menu-flotante"
          style={{ top: pos.top, left: pos.left }}
          onPointerEnter={parar}
          onPointerLeave={cerrarLuego}
          // El portal burbujea por React hasta la fila: sin esto, pulsar o teclear aquí se contaría allí.
          onClick={e => e.stopPropagation()}
          onFocus={e => e.stopPropagation()}
          onBlur={e => { e.stopPropagation(); if (!flotante.current?.contains(e.relatedTarget as Node | null)) cerrarLuego(); }}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Escape' || e.key === 'ArrowLeft') { e.preventDefault(); aLaFila(); cerrar(); return; }
            if (e.key === 'Tab') { aLaFila(); cerrar(); return; }
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const f = filas();
            const i = f.indexOf(document.activeElement as HTMLAnchorElement);
            f[(i + (e.key === 'ArrowDown' ? 1 : f.length - 1)) % f.length]?.focus();
          }}
        >
          {tarjeta ? (
            <ul>
              {enlaces!.map(en => (
                <li key={en.href}>
                  <Link href={en.href} onClick={cerrar} aria-current={pathname === en.href ? 'page' : undefined} className={cn('menu-flotante-fila')}>
                    {en.label}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <span>{etiqueta}</span>
              {atajo?.map(t => <kbd key={t}>{t}</kbd>)}
            </>
          )}
        </div>,
        anfitrionPortal(),
      )}
    </div>
  );
}
