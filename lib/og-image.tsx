import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { svgMarca } from '@/components/marca/dibujo';
import { portadaDe, solucionDe } from '@/components/funcionalidades/portadas';

// Generador compartido de OG/Twitter image. Cada `opengraph-image.tsx` de
// ruta es un fichero-convención de Next.js que SOLO aplica al segmento
// exacto donde vive — NO cascada a subrutas ni a rutas hermanas (verificado
// en vivo: el de app/ no llegaba a /comparativa). Por eso cada ruta que
// necesite imagen propia importa este generador en su propio fichero, en
// vez de depender de que uno solo cubra todo el sitio.
//
// Desde el 24-dic-2026 lleva la marca de ahora (fondo claro y logo nuevo, como la de la home) y, en las páginas de funciones y soluciones, la foto de su portada:
// se pasa el `path`. Las fotos son JPG (scripts/miniaturas-compartir.mjs) porque el generador no pinta ni WebP ni AVIF.
export const OG_IMAGE_SIZE = { width: 1200, height: 630 };
export const OG_IMAGE_CONTENT_TYPE = 'image/png';

const LOGO = `data:image/svg+xml;base64,${Buffer.from(svgMarca('horizontal', 'color')).toString('base64')}`;

/** La foto de la portada de esa página, en `data:`; null si no tiene. */
async function fotoDe(path?: string): Promise<string | null> {
  const imagen = path ? (portadaDe(path) ?? solucionDe(path))?.imagen : undefined;
  if (!imagen) return null;
  const archivo = imagen.tipo === 'foto' ? imagen.archivo : imagen.src.split('/').pop()!.replace('.webp', '');
  const jpg = await readFile(join(process.cwd(), 'public', 'compartir', `${archivo}.jpg`)).catch(() => null);
  return jpg && `data:image/jpeg;base64,${jpg.toString('base64')}`;
}

export async function generarOgImage(titulo: string, subtitulo: string, path?: string) {
  const foto = await fotoDe(path);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#f3f4f2', color: '#0b1a12', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: foto ? 690 : 1200, height: '100%', padding: '64px 60px 60px' }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- dentro de un ImageResponse no hay next/image ni lector de pantalla */}
          <img src={LOGO} width={216} height={44} />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: foto ? 54 : 64, letterSpacing: '-0.035em', lineHeight: 1.08, maxWidth: 960 }}>{titulo}</div>
            <div style={{ display: 'flex', fontSize: 25, lineHeight: 1.4, color: '#4d5c54', marginTop: 24, maxWidth: 860 }}>{subtitulo}</div>
          </div>
        </div>
        {foto && (
          <div style={{ display: 'flex', width: 510, height: '100%', padding: '36px 36px 36px 0' }}>
            {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- ver arriba */}
            <img src={foto} width={474} height={558} style={{ objectFit: 'cover', borderRadius: 28 }} />
          </div>
        )}
      </div>
    ),
    OG_IMAGE_SIZE,
  );
}
