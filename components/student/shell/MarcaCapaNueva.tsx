'use client';

import { useLayoutEffect, useRef } from 'react';
import { ScriptEnLinea } from '@/components/student/ui/ScriptEnLinea';
import { capaGlobalActiva, scriptCapaEstudio } from '@/lib/app-nativa/capa-global';

/** Pone `data-capa="nueva"` en la app del estudio: en la carga, antes de pintar; al llegar navegando, en el efecto. */
export function MarcaCapaNueva() {
  const aqui = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const app = aqui.current?.closest('.student-app');
    if (capaGlobalActiva()) app?.setAttribute('data-capa', 'nueva');
    else app?.removeAttribute('data-capa');
  }, []);
  return (
    <>
      <ScriptEnLinea js={scriptCapaEstudio(process.env.NEXT_PUBLIC_APP_CAPA_GLOBAL)} />
      <span ref={aqui} hidden />
    </>
  );
}
