'use client';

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

  if (encendido === null || !studio) return <p className="p-6 text-sm text-muted-foreground">Cargando…</p>;
  if (!puedeGestionarPortalHome(rol)) return <p className="p-6 text-sm">No tienes acceso a este editor. <Link href="/configuracion">Volver a Configuración</Link></p>;
  return studio.slug
    ? <EditorWeb key={studio.id} slug={studio.slug} disponibles={encendido && rol === 'PROPIETARIO' ? ['app', 'widgets', 'reservas'] : ['app', 'widgets']} />
    : <p className="p-6 text-sm text-muted-foreground">Tu estudio aún no tiene dirección pública.</p>;
}
