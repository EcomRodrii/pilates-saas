'use client';

// «Selecciona un estudio»: la hoja inferior del selector de negocio de la referencia. Lista los estudios de la
// alumna (los de verdad, los que ya tiene) y lleva al que toque; «Buscar más estudios» va al buscador.
import { useEffect } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';

export interface EstudioHoja { slug: string; nombre: string; icono: string; color: string | null; ruta: string }

export function HojaEstudios({ abierta, onCerrar, estudios }: { abierta: boolean; onCerrar: () => void; estudios: EstudioHoja[] }) {
  useEffect(() => {
    if (!abierta) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [abierta, onCerrar]);
  if (!abierta) return null;
  return (
    <div className="gl-hoja-fondo" onClick={onCerrar} data-testid="hoja-estudios">
      <div className="gl-hoja" role="dialog" aria-modal="true" aria-label="Selecciona un estudio" onClick={(e) => e.stopPropagation()}>
        <span className="gl-hoja__asa" aria-hidden />
        <header className="gl-hoja__cab">
          <button type="button" className="gl-hoja__x" aria-label="Cerrar" onClick={onCerrar}><X size={20} aria-hidden /></button>
          <h2>Selecciona un estudio</h2>
        </header>
        <ul className="gl-hoja__lista">
          {estudios.map((e) => (
            <li key={e.slug}>
              <Link href={e.ruta} onClick={onCerrar} data-estudio={e.slug}>
                <AvatarEstudio icono={e.icono} nombre={e.nombre} color={e.color} lado={28} radio={14} />
                <span>{e.nombre}</span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/app/buscar" className="gl-hoja__mas" onClick={onCerrar}>Buscar más estudios</Link>
      </div>
    </div>
  );
}
