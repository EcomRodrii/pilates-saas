'use client';

import { BotonCompartirEstudio, BotonSeguir } from '@/components/app-global/Seguir';
import { textoSeguidores } from '@/lib/descubrir/modelo';
import { useSeguir } from '@/lib/student/use-seguir';

const PILDORA = 'inline-flex h-12 items-center justify-center rounded-full border border-neutral-300 text-[15px] font-medium hover:bg-neutral-100 aria-pressed:border-neutral-900 aria-pressed:bg-neutral-100';

export function SeguirEnFicha({ slug, nombre, seguidores }: { slug: string; nombre: string; seguidores: number | null }) {
  const s = useSeguir(slug, seguidores);
  return (
    <>
      <BotonSeguir s={s} className={`${PILDORA} px-6`} />
      <BotonCompartirEstudio slug={slug} nombre={nombre} className={`${PILDORA} w-12`} />
      {s.seguidores !== null && <span className="text-[15px] text-neutral-500">{textoSeguidores(s.seguidores)}</span>}
    </>
  );
}
