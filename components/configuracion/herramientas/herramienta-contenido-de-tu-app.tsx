'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useStudio } from '@/lib/studio-context';
import { useInterruptorConEspera } from '@/lib/estudio/interruptores-cliente';
import { hrefEditor } from '@/lib/editor-web/navegacion';

export function HerramientaContenidoDeTuApp(_props: { showToast: (m: string) => void }) {
  const router = useRouter();
  const { studio } = useStudio();
  const nueva = useInterruptorConEspera('miWebNueva', studio?.id);
  useEffect(() => {
    if (nueva === null) return;
    router.replace(hrefEditor('app', 'inicio', nueva ? 'app' : 'web'));
  }, [router, nueva]);
  return <p className="p-4 text-sm">Abriendo el contenido de tu app…</p>;
}
