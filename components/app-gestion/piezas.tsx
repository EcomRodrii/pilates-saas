'use client';

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';

export const MARCA_GESTION = 'tentare:gestion';

export function Cabecera({ titulo, volver }: { titulo: string; volver: string }) {
  return (
    <>
      <div className="ges-top">
        <Link href={volver} className="dsc-ib" aria-label="Volver"><ChevronLeft size={20} strokeWidth={1.75} /></Link>
      </div>
      <h1 className="ges-t">{titulo}</h1>
    </>
  );
}
