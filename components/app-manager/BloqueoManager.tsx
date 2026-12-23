'use client';

import { useEffect, useState } from 'react';
import { Interruptor } from '@/components/ui/interruptor';
import { cambiarBloqueo, estadoBloqueo, type EstadoBloqueo } from '@/lib/nativo/puente';
import { useAppManager } from './RaizAppManager';

/** «Pedir Face ID al abrir». Solo dentro de la app Manager; lo aplica el iPhone, no la web. */
export function BloqueoManager() {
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
  const titulo = `Pedir ${estado.tipo} al abrir`;

  return (
    <section className="flex items-center justify-between gap-4 rounded-t-card border border-border bg-card p-4">
      <div>
        <h2 className="text-[14px] font-semibold text-foreground">{titulo}</h2>
        <p className="text-[13px] text-muted-foreground">Solo en este iPhone.</p>
      </div>
      <Interruptor
        on={estado.activo}
        ocupado={ocupado}
        ariaLabel={titulo}
        onChange={async () => {
          setOcupado(true);
          // No se mueve hasta que el iPhone contesta.
          const queda = await cambiarBloqueo(!estado.activo);
          if (queda !== null) setEstado({ ...estado, activo: queda });
          setOcupado(false);
        }}
      />
    </section>
  );
}
