'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { Foto } from '@/components/student/ui/Foto';
import { enVistaPreviaDelPanel } from '@/lib/student/vista-previa-panel';
import { MENSAJE_BANNER, MENSAJE_BANNER_LISTO, bannerVisible, rutaDeDestino, type BannerApp } from '@/lib/banner-app';

const ALTO = { baja: 140, media: 200, alta: 280 } as const;

/**
 * El banner que el estudio pone en Inicio. Sin banner (o sin título ni imagen) no pinta nada. Dentro del editor se
 * repinta con lo que se está escribiendo, antes de guardar: solo desde la misma web que lo enmarca.
 */
export function BannerInicio() {
  const { estudio } = useEstudio();
  const [borrador, setBorrador] = useState<BannerApp | null | undefined>(undefined);
  useEffect(() => {
    if (!enVistaPreviaDelPanel()) return;
    const oir = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      if (e.data?.tipo === MENSAJE_BANNER) setBorrador(e.data.banner as BannerApp | null);
    };
    window.addEventListener('message', oir);
    window.parent.postMessage({ tipo: MENSAJE_BANNER_LISTO }, window.location.origin);
    return () => window.removeEventListener('message', oir);
  }, []);

  const banner = borrador === undefined ? estudio.banner : borrador;
  return bannerVisible(banner) ? <Banner banner={banner} /> : null;
}

function Banner({ banner }: { banner: BannerApp }) {
  const href = usePortalHref();
  const conFoto = banner.imagenUrl !== null;
  const centro = banner.alineacion === 'centro';
  const botones = [
    { texto: banner.boton.trim(), destino: banner.destino, principal: true },
    { texto: banner.boton2.trim(), destino: banner.destino2, principal: false },
  ].filter((b) => b.texto);
  return (
    <section
      className="px a-up" data-testid="banner-inicio" aria-label={banner.titulo || 'Destacado del estudio'}
      style={{ marginTop: 14 }}
    >
      <div
        style={{
          position: 'relative', overflow: 'hidden', borderRadius: 'var(--radius-card)', minHeight: ALTO[banner.altura],
          display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: centro ? 'center' : 'flex-start',
          textAlign: centro ? 'center' : 'left', padding: 18, gap: 6,
          background: conFoto ? '#0F0F0C' : 'var(--card)', color: conFoto ? '#fff' : 'var(--foreground)',
          border: conFoto ? 'none' : '1px solid var(--border)', boxShadow: 'var(--shadow-card)',
        }}
      >
        {conFoto && (
          <>
            <Foto src={banner.imagenUrl!} ancho={400} alto={ALTO[banner.altura]} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            <div aria-hidden style={{ position: 'absolute', inset: 0, background: `rgba(8,8,8,${banner.oscurecer / 100})` }} />
          </>
        )}
        {banner.antetitulo && <p className="t-label" style={{ position: 'relative', margin: 0, color: conFoto ? 'rgba(255,255,255,.85)' : 'var(--muted-foreground)' }}>{banner.antetitulo}</p>}
        {banner.titulo && (
          <h2 style={{ position: 'relative', margin: 0, fontFamily: 'var(--font-heading)', fontWeight: 'var(--heading-weight)', fontSize: banner.tamano === 'grande' ? 30 : 23, lineHeight: 1.1, letterSpacing: '-.02em', overflowWrap: 'anywhere' }}>
            {banner.titulo}
          </h2>
        )}
        {banner.texto && <p style={{ position: 'relative', margin: 0, fontSize: 'var(--t-small)', lineHeight: 1.45, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{banner.texto}</p>}
        {botones.length > 0 && (
          <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, justifyContent: centro ? 'center' : 'flex-start' }}>
            {botones.map((b) => (
              <Link
                key={b.principal ? 1 : 2} href={href(rutaDeDestino(b.destino))}
                className={b.principal ? 'btn btn--primary btn--sm' : 'btn btn--sm'}
                style={b.principal ? undefined : { background: conFoto ? 'rgba(255,255,255,.18)' : 'var(--muted)', color: conFoto ? '#fff' : 'var(--foreground)' }}
              >
                {b.texto}
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
