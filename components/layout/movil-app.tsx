'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell } from 'lucide-react';
import { useCore } from '@/lib/core-context';
import { useAuth } from '@/lib/auth-context';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { cn } from '@/lib/utils';

// El Inicio del panel en una ventana estrecha (< 768 px). En un teléfono el Inicio es el de Tentare Manager
// (`lib/gestion/direcciones.ts`), y la barra de abajo es la suya en todas las pantallas (`BarraEnElPanel`).
// Su aspecto, en `app/globals.css` bajo `.panel-app[data-shell-nuevo]` (atributos `data-movil-*`).

/** Solo en Inicio: avatar · nombre del estudio en píldora · campana, sobre el marco oscuro. La hoja blanca va debajo (CSS). */
export function CabeceraInicioMovil() {
  const pathname = usePathname();
  const { studio } = useCore();
  const { user } = useAuth();
  const movil = usePanelMovil();
  // Con la forma nueva la cabecera es de la propia pantalla (`InicioMovil`).
  if (pathname !== '/dashboard' || movil) return null;
  const nombre = studio?.nombre?.trim() || 'Mi estudio';
  const metaNombre = user?.user_metadata?.nombre as string | undefined;
  const inicial = (metaNombre || user?.email || 'T').trim().slice(0, 1).toUpperCase();
  return (
    <header data-movil-cabecera className={cn('md:hidden')}>
      <Link href="/mi-perfil" aria-label="Tu perfil" data-movil-avatar>{inicial}</Link>
      <div data-movil-estudio>
        <span aria-hidden="true">{nombre.slice(0, 2)}</span>
        <p>{nombre}</p>
      </div>
      <Link href="/notificaciones" aria-label="Avisos" data-movil-campana><Bell size={22} strokeWidth={1.8} aria-hidden="true" /></Link>
    </header>
  );
}
