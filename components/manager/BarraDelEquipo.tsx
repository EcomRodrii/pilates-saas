'use client';

// La barra del equipo en el móvil, la misma en Tentare Manager y en las pantallas del panel que Manager no tiene. Las secciones,
// con su nombre; buscar y escanear van arriba, en «Hoy» y en la agenda. En el menú: buscar, escanear y la ✕ que lo cierra. Con ella, el «Atrás» de esas
// pantallas del panel, que tampoco lo tenían.

import { vibrar } from '@/lib/nativo/puente';
import { useEffect, type CSSProperties } from 'react';
import { ChevronLeft, QrCode, Search, Settings, X } from 'lucide-react';
import type { SesionGestion } from '@/lib/gestion/cliente';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { direccionDe } from '@/lib/gestion/direcciones';
import { puedeVer } from '@/lib/permisos-reglas';
import Link, { useRouter } from './enlace';
import { MENU_MANAGER, pestanasDe } from './pestanas';
import { anotarPantalla, FUNDIDO, pestanaDe, volver } from './recorrido';
import { useAroDeTeclado } from './usos';
import { BarraMovil } from '@/components/movil/barra';
import './marco.css';

interface PropsBarra extends Pick<SesionGestion, 'rol' | 'capacidades' | 'qrAcceso'> {
  ruta: string;
  /** En una pantalla del panel: sus direcciones, también en una ventana estrecha del ordenador. */
  enElPanel?: boolean;
  /** La barra calcada de Shopify (piloto): buscar, cuatro pestañas de icono y el QR. */
  nueva?: boolean;
}

export function BarraDelEquipo({ ruta, rol, capacidades, qrAcceso, enElPanel = false, nueva = false }: PropsBarra) {
  const router = useRouter();
  useEffect(() => { anotarPantalla(ruta); }, [ruta]);
  // Un toque al cambiar de módulo, desde la barra o desde el menú. Solo vibra en la app instalada.
  useEffect(() => {
    const alTocar = (e: MouseEvent) => {
      const enlace = (e.target as Element | null)?.closest?.('a.gm-pestana, a.gm-menu-fila, a.gm-barra-circulo');
      if (enlace && enlace.getAttribute('aria-current') !== 'page') void vibrar('suave');
    };
    document.addEventListener('click', alTocar, true);
    return () => document.removeEventListener('click', alTocar, true);
  }, []);
  const actual = pestanaDe(ruta);
  const a = (href: string) => (enElPanel ? direccionDe(href) : href);
  // Escanear es una tarea a pantalla completa, como la cámara: sin barra debajo de la hoja del resultado.
  if (ruta.startsWith('/manager/escanear')) return null;
  if (nueva && ruta !== MENU_MANAGER) return <BarraMovil actual={actual} pestanas={pestanasDe({ rol, capacidades })} qr={qrAcceso} a={a} />;
  const buscando = actual === '/manager/buscar';
  const buscar = (
    <Link href="/manager/buscar" transitionTypes={FUNDIDO} className="gm-barra-circulo" aria-label="Buscar" aria-current={buscando ? 'page' : undefined} data-activa={buscando || undefined}>
      <Search aria-hidden size={22} strokeWidth={buscando ? 2.4 : 2} />
    </Link>
  );
  if (ruta === MENU_MANAGER) {
    return (
      <div className="gm-barra-fija" data-negro="" data-nueva={nueva || undefined}>
        {/* Como en la app de Shopify: en el menú, a la izquierda va la configuración. Buscar está en la barra de siempre. */}
        {nueva && puedeVer(rol, '/configuracion')
          ? <Link href="/configuracion" transitionTypes={FUNDIDO} className="gm-barra-circulo" aria-label="Configuración"><Settings aria-hidden size={23} /></Link>
          : buscar}
        {qrAcceso && <Link href="/manager/escanear" transitionTypes={FUNDIDO} className="gm-barra-texto"><span className="mv-insignia"><QrCode aria-hidden size={20} /></span>Escanear QR</Link>}
        <button type="button" className="gm-barra-circulo" aria-label="Cerrar el menú" onClick={() => volver(router, 'fundido')}><X aria-hidden size={22} /></button>
      </div>
    );
  }
  const pestanas = pestanasDe({ rol, capacidades });
  const donde = pestanas.findIndex((p) => p.href === actual);
  return (
    <div className="gm-barra-fija">
      <nav className="gm-barra" aria-label="Secciones" data-tour="menu-principal" style={{ '--gm-cuantas': pestanas.length, '--gm-donde': Math.max(0, donde) } as CSSProperties}>
        {/* El círculo de dónde estás: uno solo, que se desliza de una pestaña a otra. */}
        <span className="gm-indicador" data-visible={donde >= 0 || undefined} aria-hidden />
        {pestanas.map(({ href, texto, Icono }) => {
          const activa = actual === href;
          return (
            <Link key={href} href={a(href)} transitionTypes={FUNDIDO} className="gm-pestana" aria-current={activa ? 'page' : undefined} data-activa={activa || undefined}>
              <Icono aria-hidden size={22} strokeWidth={2} />
              <span className="gm-pestana-texto">{texto}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** La barra en una pantalla del panel. */
export function BarraEnElPanel(props: Omit<PropsBarra, 'enElPanel'>) {
  useAroDeTeclado();
  const nueva = usePanelMovil();
  return <div className="gm-marco"><BarraDelEquipo {...props} enElPanel nueva={nueva} /></div>;
}

/** «Atrás» en una pantalla del panel: a la anterior o, si se entró directo, al inicio. */
export function AtrasEnElPanel() {
  const router = useRouter();
  const inicio = { back: router.back, replace: (ruta: string) => router.replace(direccionDe(ruta)) };
  return (
    <div className="gm-marco" data-atras="">
      <button type="button" className="gm-circulo" aria-label="Atrás" onClick={() => volver(inicio)}>
        <ChevronLeft aria-hidden size={22} strokeWidth={2.2} />
      </button>
    </div>
  );
}
