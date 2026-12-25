'use client';

import { useRouter } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { useAppManager } from './RaizAppManager';

/** En las páginas de la web que se abren dentro de la app Manager (privacidad, condiciones, soporte): no hay barra del navegador para volver. */
export function VolverEnApp() {
  const enApp = useAppManager();
  const router = useRouter();
  if (!enApp) return null;
  return (
    <button
      type="button"
      onClick={() => router.back()}
      className="sticky top-0 z-10 flex min-h-11 w-full items-center gap-1 px-4 pb-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] text-[16px] font-semibold"
      style={{ background: 'var(--w-cream)', color: 'var(--w-texto)' }}
    >
      <ChevronLeft aria-hidden size={22} /> Volver
    </button>
  );
}
