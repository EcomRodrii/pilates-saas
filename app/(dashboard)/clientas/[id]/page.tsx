'use client';

import { use, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { FichaClienta } from '@/components/clientas/ficha-clienta';
import { GestionBonosMovil } from '@/components/clientas/gestion-bonos-movil';
import { enTelefono } from '@/lib/gestion/direcciones';
import { puedeMoverDinero, useRol } from '@/lib/permisos';

const nada = () => () => {};

// La ficha vive en un componente (components/clientas/ficha-clienta.tsx) porque
// también se abre al lado de la lista, en pantallas anchas. En el teléfono, los
// bonos y cuotas tienen su propia pantalla (`?vista=bonos`).
export default function DetalleSocio({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const vista = useSearchParams().get('vista');
  const rol = useRol();
  const telefono = useSyncExternalStore(nada, enTelefono, () => false);
  if (vista === 'bonos' && telefono && puedeMoverDinero(rol)) return <GestionBonosMovil socioId={id} />;
  return <FichaClienta id={id} modo="pagina" />;
}
