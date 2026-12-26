import Link from 'next/link';
import { FotoBlog } from '@/components/recursos/FotoBlog';
import { fechaCorta } from '@/lib/recursos/guias';
import { portadaDeGuia } from '@/lib/recursos/imagenes';
import type { TarjetaBlog } from '@/lib/recursos/tarjetas';

const SIZES = '(max-width: 600px) calc(100vw - 32px), (max-width: 1239px) calc(50vw - 28px), ';
/** Lo que mide la foto en el ordenador según cuántas tarjetas comparten la fila. */
const ANCHO: Record<number, string> = { 2: '682px', 3: '447px', 4: '329px' };

/**
 * La tarjeta de una guía: foto, sección, título y fecha. El enlace es el título y cubre la tarjeta entera por CSS: así la foto
 * conserva su texto alternativo sin alargar el nombre del enlace.
 */
export function TarjetaGuia({ guia, foto = true, titular = 'h3', enFila = 4 }: { guia: TarjetaBlog; foto?: boolean; titular?: 'h2' | 'h3'; enFila?: 2 | 3 | 4 }) {
  const portada = foto ? portadaDeGuia(guia.slug) : undefined;
  const Titular = titular;
  return (
    <article className={foto ? 'blg-tarjeta' : 'blg-tarjeta blg-tarjeta--sin-foto'}>
      {portada && <FotoBlog foto={portada} sizes={SIZES + ANCHO[enFila]} />}
      <p className="blg-seccion">{guia.seccion}</p>
      <Titular><Link href={`/recursos/${guia.slug}`}>{guia.titulo}</Link></Titular>
      <p className="blg-fecha"><time dateTime={guia.fecha}>{fechaCorta(guia.fecha)}</time> · {guia.minutos} min</p>
    </article>
  );
}
