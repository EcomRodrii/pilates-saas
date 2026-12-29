'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { TabCrecimientoWeb } from '@/components/configuracion/tab-crecimiento-web';
import { hrefEditor } from '@/lib/editor-web/navegacion';

export function HerramientaWidgets({ showToast }: { showToast: (m: string) => void }) {
  const router = useRouter();
  const [resultados, setResultados] = useState(false);
  useEffect(() => {
    const vista = new URLSearchParams(window.location.search).get('vista');
    if (vista === 'resultados') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResultados(true);
    } else if (vista === 'campanas' || vista === 'autopilot') router.replace(`/rendimiento?tab=${vista}`);
    else router.replace(hrefEditor('widgets'));
  }, [router]);
  return resultados ? <TabCrecimientoWeb showToast={showToast} /> : <p className="p-4 text-sm">Abriendo el editor de widgets…</p>;
}
