'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { hrefEditor } from '@/lib/editor-web/navegacion';

export function HerramientaContenidoDeTuApp(_props: { showToast: (m: string) => void }) {
  const router = useRouter();
  useEffect(() => { router.replace(hrefEditor('app', 'inicio')); }, [router]);
  return <p className="p-4 text-sm">Abriendo el contenido de tu app…</p>;
}
