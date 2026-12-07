'use client';

// La ficha de un estudio y de una clase suya. Reservar lleva a su página de reservas,
// con la clase ya abierta: las reglas y el pago viven allí.
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Heart, Share } from 'lucide-react';
import { Atras, Barra, useBarraSobreFoto, usePreferencias } from '@/components/app-descubrir/piezas';
import { VistaClase, VistaFicha } from '@/components/app-descubrir/Ficha';
import type { FichaEstudio } from '@/lib/descubrir/modelo';
import { conFavorito } from '@/lib/descubrir/preferencias';

type Datos = FichaEstudio | 'error' | 'no' | null;

function useFicha(slug: string): [Datos, () => void] {
  const [datos, setDatos] = useState<Datos>(null);
  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/public/app/descubrir/${encodeURIComponent(slug)}`);
      if (r.status === 404) { setDatos('no'); return; }
      const d = r.ok ? (await r.json()) as FichaEstudio : null;
      setDatos(d?.estudio && Array.isArray(d.clases) ? d : 'error');
    } catch {
      setDatos('error');
    }
  }, [slug]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- La carga es asíncrona: no hay estado antes de pedirlo.
  useEffect(() => { void cargar(); }, [cargar]);
  return [datos, () => { setDatos(null); void cargar(); }];
}

function Pantalla() {
  const r = useRouter();
  const slug = String(useParams()?.slug ?? '');
  const claseId = useSearchParams().get('clase');
  const [datos, recargar] = useFicha(slug);
  const [prefs, guardar] = usePreferencias();
  const [dia, setDia] = useState<string | null>(null);
  const ficha = datos && typeof datos === 'object' ? datos : null;
  const clase = ficha?.clases.find((c) => c.id === claseId) ?? null;
  useBarraSobreFoto(Boolean(ficha));
  // Quien llega con un enlace directo no tiene a dónde «volver».
  const volver = () => (window.history.length > 1 ? r.back() : r.push('/app/descubrir'));

  if (!ficha) {
    return (
      <main className="dsc-hoja">
        <div className="dsc-otop"><Atras onClick={volver} /></div>
        {datos === null && <p className="dsc-sub" role="status">Cargando…</p>}
        {datos === 'no' && (
          <div className="dsc-aviso">
            <p>Este estudio no está disponible.</p>
            <Link className="dsc-btn" href="/app/descubrir">Ver otros estudios</Link>
          </div>
        )}
        {datos === 'error' && (
          <div className="dsc-aviso" role="alert">
            <p>No hemos podido cargar este estudio.</p>
            <button type="button" className="dsc-btn" onClick={recargar}>Reintentar</button>
          </div>
        )}
      </main>
    );
  }

  const { estudio } = ficha;
  const favorito = prefs?.favoritos.includes(estudio.slug) ?? false;
  const compartir = async () => {
    const url = `${window.location.origin}/reservar/${estudio.slug}`;
    try {
      if (navigator.share) await navigator.share({ title: estudio.nombre, url });
      else await navigator.clipboard.writeText(url);
    } catch { /* lo ha cerrado */ }
  };
  const acciones = (
    <div className="dsc-sobre">
      <Atras onClick={volver} />
      <span>
        <button type="button" className="dsc-ib" aria-label="Compartir" onClick={() => void compartir()}><Share size={17} strokeWidth={1.75} /></button>
        <button type="button" className="dsc-ib" aria-pressed={favorito} aria-label={favorito ? 'Quitar de favoritos' : 'Guardar en favoritos'}
          onClick={() => guardar({ favoritos: conFavorito(prefs?.favoritos ?? [], estudio.slug) })}>
          <Heart size={17} strokeWidth={1.75} fill={favorito ? 'currentColor' : 'none'} />
        </button>
      </span>
    </div>
  );

  if (clase) return <VistaClase clase={clase} estudio={estudio} acciones={acciones} />;

  return (
    <VistaFicha ficha={ficha} acciones={acciones} dia={dia} onDia={setDia}
      hrefClase={(id) => `/app/descubrir/${estudio.slug}?clase=${id}`} barra={<Barra activa="descubrir" />} />
  );
}

export default function EstudioDescubrirPage() {
  return <Suspense fallback={null}><Pantalla /></Suspense>;
}
