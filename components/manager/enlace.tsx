'use client';

// El `Link` y el `useRouter` de Manager. En el código, una pantalla se nombra siempre por su ruta de Manager
// (`/manager/clientes/<id>`); aquí se cambia por su dirección, que en el móvil es la del panel (`/clientas/<id>`). Sin esto
// funcionaría igual, pero con una redirección del servidor en cada toque.

import { useMemo, type ComponentProps } from 'react';
import NextLink from 'next/link';
import { useRouter as useRouterDeNext } from 'next/navigation';
import { hayMarcaPanelCompleto } from '@/lib/gestion/panel-completo';
import { direccionDe, enTelefono, pantallaEnMovil } from '@/lib/gestion/direcciones';
import { esDeManager } from '@/lib/gestion/rutas';

/** Manager solo pinta enlaces en el navegador, con la sesión ya leída: aquí siempre hay `navigator`. */
export const direccion = (ruta: string): string =>
  enTelefono() ? direccionDe(ruta) : ruta;

/**
 * Las transiciones son entre pantallas de Manager. A una del panel (`/clientas/<id>?pestana=pagos`) se va en seco: no entra
 * por su cuenta, y la que se deja se quedaría encima hasta el final y desaparecería de golpe.
 */
function transicionHacia(ruta: string, tipos: string[] | undefined): string[] | undefined {
  if (!tipos) return tipos;
  const [pathname, consulta] = direccion(ruta).split('#')[0].split('?');
  if (esDeManager(pathname)) return tipos;
  return enTelefono() && pantallaEnMovil(pathname, new URLSearchParams(consulta), hayMarcaPanelCompleto())?.tipo === 'pintar' ? tipos : undefined;
}

export default function Link({ href, transitionTypes, ...resto }: Omit<ComponentProps<typeof NextLink>, 'href'> & { href: string }) {
  return <NextLink href={direccion(href)} transitionTypes={transicionHacia(href, transitionTypes)} {...resto} />;
}

export function useRouter() {
  const router = useRouterDeNext();
  return useMemo(() => ({
    back: router.back,
    push: (ruta: string, opciones?: Parameters<typeof router.push>[1]) =>
      router.push(direccion(ruta), opciones && { ...opciones, transitionTypes: transicionHacia(ruta, opciones.transitionTypes) }),
    replace: (ruta: string, opciones?: Parameters<typeof router.replace>[1]) => router.replace(direccion(ruta), opciones),
  }), [router]);
}
