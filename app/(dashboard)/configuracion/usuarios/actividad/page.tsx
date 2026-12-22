'use client';

import { TablaActividad } from '@/components/usuarios/actividad';
import { PaginaUsuarios } from '@/components/usuarios/piezas';

export default function ActividadPage() {
  return (
    <PaginaUsuarios titulo="Actividad" migas={[{ nombre: 'Seguridad', href: '/configuracion/usuarios/seguridad' }]}>
      <TablaActividad />
    </PaginaUsuarios>
  );
}
