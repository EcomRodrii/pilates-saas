'use client';

// El `Link` y el `useRouter` de Manager. En el código, una pantalla se nombra siempre por su ruta de Manager
// (`/manager/clientes/<id>`); aquí se cambia por su dirección, que en el móvil es la del panel (`/clientas/<id>`). Sin esto
// funcionaría igual, pero con una redirección del servidor en cada toque.

import { useMemo, type ComponentProps } from 'react';
import NextLink from 'next/link';
import { useRouter as useRouterDeNext } from 'next/navigation';
import { direccionDe, enTelefono } from '@/lib/gestion/direcciones';

/** Manager solo pinta enlaces en el navegador, con la sesión ya leída: aquí siempre hay `navigator`. */
export const direccion = (ruta: string): string =>
  enTelefono() ? direccionDe(ruta) : ruta;

export default function Link({ href, ...resto }: Omit<ComponentProps<typeof NextLink>, 'href'> & { href: string }) {
  return <NextLink href={direccion(href)} {...resto} />;
}

export function useRouter() {
  const router = useRouterDeNext();
  return useMemo(() => ({
    back: router.back,
    push: (ruta: string, opciones?: Parameters<typeof router.push>[1]) => router.push(direccion(ruta), opciones),
    replace: (ruta: string, opciones?: Parameters<typeof router.replace>[1]) => router.replace(direccion(ruta), opciones),
  }), [router]);
}
