'use client';

// «Seguir» y «Compartir» un estudio, con el aspecto de cada pantalla. Seguir pide cuenta de Tentare:
// sin sesión, el botón lleva a entrar y no sigue a nadie.
import Link from 'next/link';
import { Share } from 'lucide-react';
import { BASE_URL } from '@/lib/seo/paginas';
import { useCompartir } from '@/lib/student/use-compartir';
import type { useSeguir } from '@/lib/student/use-seguir';

export function BotonSeguir({ s, className }: { s: ReturnType<typeof useSeguir>; className: string }) {
  if (s.estado === null) return null;
  if (s.estado === 'sin-sesion') return <Link href="/app" className={className}>Seguir</Link>;
  return (
    <>
      <button type="button" className={className} aria-pressed={s.estado} disabled={s.enviando} onClick={() => void s.alternar()}>
        {s.estado ? 'Siguiendo' : s.alta ? 'Seguir y darme de alta' : 'Seguir'}
      </button>
      {s.fallo && (
        <small role="alert">{s.fallo === 'seguir-tras-alta'
          ? 'Ya estás de alta, pero no se ha podido seguir. Vuelve a pulsar.'
          : 'No se ha podido. Inténtalo otra vez.'}</small>
      )}
    </>
  );
}

/** Se comparte la ficha pública: se abre sin cuenta y sin tener la app. */
export function BotonCompartirEstudio({ slug, nombre, className, icono }: { slug: string; nombre: string; className: string; icono?: React.ReactNode }) {
  const { compartir, copiado } = useCompartir();
  return (
    <>
      <button type="button" className={className} aria-label="Compartir el estudio"
        onClick={() => void compartir({ titulo: nombre, texto: `Mira ${nombre}`, url: `${BASE_URL}/estudios/${encodeURIComponent(slug)}` })}>
        {icono ?? <Share size={18} aria-hidden />}
      </button>
      {copiado !== null && <small role="status">{copiado ? 'Enlace copiado' : 'No se ha podido copiar'}</small>}
    </>
  );
}
