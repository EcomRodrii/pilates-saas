'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileSignature } from 'lucide-react';
import { authHeader } from '@/lib/api-client';

// Avisa a la propietaria de que hay un acuerdo de encargo de datos publicado que aún no ha aceptado.
//
// No bloquea nada: solo lo dice donde la propietaria entra a diario (el acuerdo vive en Configuración → Protección de
// datos y nadie abre Configuración a diario). Sin versión publicada no aparece; para el resto del personal la ruta
// contesta `pendiente: false`, así que tampoco hace falta guardia de rol aquí. Si la petición falla, no pinta nada:
// un aviso que se equivoca es peor que ninguno.
export function AvisoAcuerdoPendiente() {
  const [pendiente, setPendiente] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await fetch('/api/estudio/dpa/estado', { headers: await authHeader(), cache: 'no-store' });
        if (!res.ok) return;
        const j = (await res.json()) as { pendiente?: unknown };
        if (vivo) setPendiente(j.pendiente === true);
      } catch { /* sin aviso */ }
    })();
    return () => { vivo = false; };
  }, []);

  if (!pendiente) return null;

  return (
    <div className="rounded-2xl border border-border bg-card p-4" data-testid="aviso-acuerdo-pendiente">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center shrink-0">
          <FileSignature size={18} className="text-foreground" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">Tienes un acuerdo de encargo de datos pendiente de aceptar</p>
          <p className="text-[12px] text-muted-foreground mt-1 leading-snug">
            Regula cómo trata Tentare los datos de tus clientes por tu cuenta. Léelo y acéptalo cuando puedas; no
            interrumpe el uso de Tentare.
          </p>
          <Link href="/configuracion/proteccion-datos" className="inline-flex items-center mt-2.5 text-[12px] font-semibold hover:underline">
            Ver y aceptar el acuerdo →
          </Link>
        </div>
      </div>
    </div>
  );
}
