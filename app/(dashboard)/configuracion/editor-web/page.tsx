'use client';

import { Link2 } from 'lucide-react';
import { PantallaVacia } from '@/components/dashboard/vivo';
import Link from 'next/link';
import { Suspense } from 'react';
import { EditorWeb } from '@/components/editor-web/editor-web';
import { useInterruptorConEspera } from '@/lib/estudio/interruptores-cliente';
import { usePermisos } from '@/lib/permisos';
import { useStudio } from '@/lib/studio-context';
import { puedeGestionarPortalHome } from '@/lib/permisos-reglas';

export default function PaginaEditorWeb() {
  return <Suspense fallback={<p className="p-6 text-sm">Cargando editor…</p>}><EntradaEditor /></Suspense>;
}
function EntradaEditor() {
  const { studio } = useStudio();
  const { rol } = usePermisos();
  const encendido = useInterruptorConEspera('editorWeb', studio?.id);

  const bio = useInterruptorConEspera('bio', studio?.id);

  if (encendido === null || bio === null || !studio) return <p className="p-6 text-sm text-muted-foreground">Cargando…</p>;
  if (!puedeGestionarPortalHome(rol)) return <p className="p-6 text-sm">No tienes acceso a este editor. <Link href="/configuracion">Volver a Configuración</Link></p>;
  return studio.slug
    ? <EditorWeb key={studio.id} slug={studio.slug} disponibles={[...(encendido && rol === 'PROPIETARIO' ? ['app', 'widgets', 'reservas'] as const : ['app', 'widgets'] as const), ...(bio ? ['bio'] as const : [])]} />
    : (
      <PantallaVacia
        imagen="integraciones"
        tono="azul"
        Icono={Link2}
        titulo="Primero, la dirección de tu página"
        texto="Tu app, tus widgets y tu página de reservas necesitan la dirección de tu página para funcionar."
        accion={{ label: 'Poner mi dirección', href: '/configuracion?tab=web#direccion-y-enlaces' }}
      />
    );
}
