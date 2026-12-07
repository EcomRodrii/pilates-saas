'use client';

// ⚠️ La app con el nombre de UN estudio nunca enseña otros estudios: aquí solo entran la
// app «Tentare» y la web. Dentro de la app no se pinta nada hasta saber cuál es.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { bundleIdDeLaApp, esAppNativa } from '@/lib/nativo/puente';
import { tipoDeApp } from '@/lib/app-nativa/app-estudio';

export function SoloAppTentare({ children }: { children: React.ReactNode }) {
  const r = useRouter();
  const [dejar, setDejar] = useState(false);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const estudio = esAppNativa() && tipoDeApp(await bundleIdDeLaApp()) === 'estudio';
      if (!vivo) return;
      if (estudio) r.replace('/app');
      else setDejar(true);
    })();
    return () => { vivo = false; };
  }, [r]);
  return dejar ? children : null;
}
