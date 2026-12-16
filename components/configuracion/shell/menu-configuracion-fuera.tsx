'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useRol } from '@/lib/permisos';
import { useShellNuevo } from '@/lib/estudio/panel-nuevo-cliente';
import { hrefDeSeccion, seccionesVisibles } from '@/lib/configuracion/destino';
import { ListaSecciones } from './lista-secciones';

/** El menú de Configuración en sus pantallas con ruta propia (Pagos, Políticas), que no pasan por `ConfigShell`. */
export function MenuConfiguracionFuera() {
  const rol = useRol();
  const router = useRouter();
  const shellNuevo = useShellNuevo();
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Lee un nodo del DOM que pinta el menú: un sistema externo a este árbol.
    setHost(shellNuevo ? document.getElementById('host-menu-configuracion') : null);
  }, [shellNuevo]);
  if (!host) return null;
  return createPortal(
    <ListaSecciones secciones={seccionesVisibles(rol)} rol={rol} activa={null} onElegir={id => router.push(id ? hrefDeSeccion(id) : '/configuracion')} />,
    host,
  );
}
