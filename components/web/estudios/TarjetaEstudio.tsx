import Link from 'next/link';
import { Check } from 'lucide-react';
import { nombreDeCategoria, type CategoriaDirectorio } from '@/lib/descubrir/portal';
import type { EstudioEnDirectorio } from '@/lib/descubrir/servidor';

const ETIQUETA = 'block pt-3 text-[12px] font-semibold text-[var(--w-texto-2)]';

/** La tarjeta de la lista: su foto o, sin ella, su logo o inicial. Nunca una foto de archivo. */
export function TarjetaEstudio({ e, marcada }: { e: EstudioEnDirectorio; marcada?: CategoriaDirectorio | null }) {
  const direccion = e.direccion ?? '';
  const ciudad = e.ciudad && !direccion.toLowerCase().includes(e.ciudad.toLowerCase()) ? e.ciudad : null;
  return (
    <Link href={`/estudios/${e.slug}`} className="group flex h-full flex-col overflow-hidden rounded-[8px] border border-[#e0e0e0] bg-white shadow-sm hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--w-olive)]">
      <span className="flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-[#f7faf8]">
        {e.foto
          // eslint-disable-next-line @next/next/no-img-element -- foto del estudio, de un host que no está en la lista de next/image
          ? <img src={e.foto} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          // eslint-disable-next-line @next/next/no-img-element -- icono que genera /icono-estudio
          : <img src={e.icono} alt="" width={88} height={88} loading="lazy" decoding="async" className="rounded-[22%]" />}
      </span>
      <span className="flex flex-1 flex-col p-4">
        <span className="block text-[16px] font-semibold leading-snug">{e.nombre}</span>
        {e.recomendado && <span className="mt-2 self-start rounded-[6px] border border-[#d9d9d9] px-2 py-0.5 text-[12px] text-[var(--w-texto-2)]">Recomendado</span>}
        <span className={ETIQUETA}>Dirección:</span>
        <span className="block text-[14px] leading-snug">{[direccion, ciudad].filter(Boolean).join(', ')}</span>
        {e.categorias.length > 0 && (
          <>
            <span className={ETIQUETA}>Clases:</span>
            <span className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-[var(--w-texto-2)]">
              {e.categorias.map((c) => (
                <span key={c} className={`inline-flex items-center gap-1 ${c === marcada ? 'font-semibold text-[var(--w-texto)]' : ''}`}>
                  {c === marcada && <Check size={13} aria-hidden />}{nombreDeCategoria(c)}
                </span>
              ))}
            </span>
          </>
        )}
        <span className="mt-auto pt-4">
          <span className="inline-flex h-8 items-center rounded-[8px] border border-[var(--w-olive)] px-4 text-[14px] text-[var(--w-olive)] group-hover:bg-[var(--w-olive)] group-hover:text-white">Ver estudio</span>
        </span>
      </span>
    </Link>
  );
}
