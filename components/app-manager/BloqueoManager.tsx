'use client';

import { useEffect, useState } from 'react';
import { Interruptor } from '@/components/ui/interruptor';
import { cambiarBloqueo, estadoBloqueo, type EstadoBloqueo } from '@/lib/nativo/puente';
import { useAppManager } from './RaizAppManager';

/** «Pedir Face ID al abrir». Solo dentro de la app Manager; lo aplica el iPhone, no la web. `null` = no se ofrece. */
export function useBloqueoManager() {
  const enApp = useAppManager();
  const [estado, setEstado] = useState<EstadoBloqueo | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!enApp) return;
    let vivo = true;
    void estadoBloqueo().then((e) => { if (vivo) setEstado(e); });
    return () => { vivo = false; };
  }, [enApp]);

  if (!enApp || !estado?.disponible) return null;
  return {
    titulo: `Pedir ${estado.tipo} al abrir`,
    activo: estado.activo,
    ocupado,
    cambiar: async () => {
      setOcupado(true);
      // No se mueve hasta que el iPhone contesta.
      const queda = await cambiarBloqueo(!estado.activo);
      if (queda !== null) setEstado({ ...estado, activo: queda });
      setOcupado(false);
    },
  };
}

export function BloqueoManager() {
  const bloqueo = useBloqueoManager();
  if (!bloqueo) return null;
  return (
    <section className="flex items-center justify-between gap-4 rounded-t-card border border-border bg-card p-4">
      <div>
        <h2 className="text-[14px] font-semibold text-foreground">{bloqueo.titulo}</h2>
        <p className="text-[13px] text-muted-foreground">Solo en este dispositivo.</p>
      </div>
      <Interruptor on={bloqueo.activo} ocupado={bloqueo.ocupado} ariaLabel={bloqueo.titulo} onChange={() => void bloqueo.cambiar()} />
    </section>
  );
}
