'use client';

import Link from 'next/link';
import { EditorWeb } from '@/components/editor-web/editor-web';
import { useInterruptorConEspera } from '@/lib/estudio/interruptores-cliente';
import { usePermisos } from '@/lib/permisos';
import { useStudio } from '@/lib/studio-context';

export default function PaginaEditorWeb() {
  const { studio } = useStudio();
  const { rol } = usePermisos();
  const encendido = useInterruptorConEspera('editorWeb', studio?.id);

  if (encendido === null || !studio) return <p className="p-6 text-sm text-muted-foreground">Cargando…</p>;
  if (!encendido || rol !== 'PROPIETARIO') {
    return (
      <p className="p-6 text-sm text-muted-foreground">
        El editor de la página de reservas no está disponible. <Link href="/configuracion" className="underline">Volver a Configuración</Link>
      </p>
    );
  }
  return studio.slug
    ? <EditorWeb slug={studio.slug} />
    : <p className="p-6 text-sm text-muted-foreground">Tu estudio aún no tiene dirección pública.</p>;
}
