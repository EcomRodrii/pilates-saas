'use client';

import { Preferencias } from '@/components/editor-web/preferencias';
import { useInterruptorConEspera } from '@/lib/estudio/interruptores-cliente';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';

export default function PreferenciasWebPage() {
  const { studio } = useStudio();
  const rol = useRol();
  const encendido = useInterruptorConEspera('editorWeb', studio?.id);
  if (encendido === null || !studio) return <p className="p-6 text-sm text-muted-foreground">Cargando…</p>;
  if (!encendido || rol !== 'PROPIETARIO') return <p className="p-6 text-sm text-muted-foreground">Esta pantalla no está disponible.</p>;
  return <Preferencias />;
}
