'use client';

// La cabecera de las pantallas del panel en el teléfono, como la de la app de Shopify: el título de una sección se pulsa y
// despliega sus vistas (las del menú lateral, `lib/nav-submenus.ts`, ya filtradas por rol); en una pantalla de dentro, la
// flecha va en la misma línea que el título. Fuera del piloto, y en pantallas anchas, no cambia nada.

import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Check, ChevronDown, ChevronLeft } from 'lucide-react';
import { volver } from '@/components/manager/recorrido';
import { direccionDe } from '@/lib/gestion/direcciones';
import { SUBMENUS, submenuDe, subItemActivo, type SubItem } from '@/lib/nav-submenus';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { usePermisos } from '@/lib/permisos';

const moduloDe = (ruta: string) => Object.keys(SUBMENUS).find((m) => ruta === m || ruta.startsWith(`${m}/`));

/** Sin parámetros, el teléfono abriría la pantalla corta de Manager: `completo` pide esta misma, con todo. */
const hrefDeVista = (f: SubItem) => (f.porDefecto && !f.href.includes('?') ? `${f.href}?completo=1` : f.href);

export function TituloDeLaCabecera({ children, cuentas }: { children: ReactNode; cuentas?: Readonly<Record<string, number>> }) {
  const movil = usePanelMovil();
  if (!movil) return children;
  return <Suspense fallback={children}><ConVistas cuentas={cuentas}>{children}</ConVistas></Suspense>;
}

function ConVistas({ children, cuentas }: { children: ReactNode; cuentas?: Readonly<Record<string, number>> }) {
  const ruta = usePathname();
  const params = useSearchParams();
  const { rol, puedeVer } = usePermisos();
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLSpanElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    caja.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')?.focus({ preventScroll: true });
    const fuera = (e: PointerEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setAbierto(false); boton.current?.focus(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const filas = [...(caja.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
      if (filas.length === 0) return;
      e.preventDefault();
      const i = filas.indexOf(document.activeElement as HTMLElement);
      filas[(i + (e.key === 'ArrowDown' ? 1 : -1) + filas.length) % filas.length].focus();
    };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);

  const modulo = moduloDe(ruta);
  const vistas = modulo ? submenuDe(modulo, rol, puedeVer) : [];
  const activa = vistas.find((f) => subItemActivo(f, ruta, params));
  // Importar es una tarea, no una vista: conserva su flecha.
  if (!activa || vistas.length < 2 || ruta.endsWith('/importar')) return children;

  return (
    <span ref={caja} data-titulo-vistas className="relative inline-flex max-w-full">
      <button ref={boton} type="button" aria-haspopup="menu" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
        <span>{activa.porDefecto ? children : activa.label}</span>
        <ChevronDown aria-hidden size={16} strokeWidth={2.4} />
      </button>
      {abierto && (
        <span role="menu" aria-label="Vistas" data-menu-vistas>
          {vistas.map((f) => (
            <Link key={f.href} href={hrefDeVista(f)} role="menuitemradio" aria-checked={f === activa} onClick={() => setAbierto(false)}>
              <Check aria-hidden size={18} />
              <span>{f.label}</span>
              {!!cuentas?.[f.href] && <span data-cuenta>{cuentas[f.href]}</span>}
            </Link>
          ))}
        </span>
      )}
    </span>
  );
}

/** «Atrás», delante del título. La esconde el CSS donde el título ya lleva sus vistas o la pantalla trae su «volver». */
export function AtrasDeLaCabecera() {
  const movil = usePanelMovil();
  const router = useRouter();
  const ruta = usePathname();
  if (!movil || ruta === '/dashboard') return null;
  return (
    <span className="gm-marco" data-atras-titulo>
      <button type="button" className="gm-circulo" aria-label="Atrás" onClick={() => volver({ back: router.back, replace: (r) => router.replace(direccionDe(r)) })}>
        <ChevronLeft aria-hidden size={22} strokeWidth={2.2} />
      </button>
    </span>
  );
}
