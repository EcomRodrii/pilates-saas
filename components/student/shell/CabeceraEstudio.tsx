'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useLoQueOfrece } from '@/lib/student/use-lo-que-ofrece';
import { useSesionStudent } from '@/lib/student/sesion';
import { capaGlobalActiva } from '@/lib/app-nativa/capa-global';
import { BotonCompartirEstudio, BotonSeguir } from '@/components/app-global/Seguir';
import { textoSeguidores } from '@/lib/descubrir/modelo';
import { useSeguir } from '@/lib/student/use-seguir';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { Icono } from '@/components/student/ui/Icono';
import { useAppNativa } from '@/lib/nativo/use-app-nativa';
import { TRANSICION_PESTANA } from '@/lib/student/transiciones';
import { MarcaEstudio } from './StudioHeader';
import { pestanasDelEstudio } from '@/lib/student/pestanas-estudio';

// El estudio por dentro, como lo aprobó el fundador (8-dic-2026, la estructura de Momence): quién es el estudio,
// «Mensaje» y su QR, y las secciones arriba (`lib/student/pestanas-estudio.ts`). Sin barra abajo: reservas y cuenta se abren desde Inicio.
export function CabeceraEstudio({ noLeidas = 0 }: { noLeidas?: number }) {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const nativa = useAppNativa();
  const { socia, autenticado, isLoading } = useSesionStudent(estudio.slug);
  // Sin ficha en este estudio, «Tu cuenta» es la de Tentare: la del estudio le pediría darse de alta.
  const cuenta = !isLoading && autenticado && !socia && capaGlobalActiva() ? '/app/cuenta' : href('/perfil');
  const seguir = useSeguir(estudio.slug);
  // Solo si el estudio puede salir en la app (hay cifra) o ya lo sigue, para poder dejar de hacerlo.
  const seSigue = seguir.seguidores !== null || seguir.estado === true;
  return (
    <header className="cabecera-estudio">
      <div className="cabecera-estudio__arriba">
        {/* Volver a tus estudios: solo en la app, que es donde hay más de uno. */}
        {nativa ? (
          <Link href="/app?elegir=1" aria-label="Tus estudios" className="tap tap--icono boton-redondo"><Icono nombre="chevron-izquierda" tamano={22} /></Link>
        ) : <span />}
        <span style={{ display: 'flex', gap: 10 }}>
          <Link href={href('/notificaciones')} aria-label={'Notificaciones' + (noLeidas ? `, ${noLeidas} sin leer` : '')} className="tap tap--icono boton-redondo">
            <Icono nombre="campana" tamano={20} />
            {noLeidas > 0 && <span aria-hidden className="boton-redondo__punto" />}
          </Link>
          <Link href={cuenta} aria-label="Tu cuenta" className="tap tap--icono boton-redondo"><Icono nombre="perfil" tamano={20} /></Link>
        </span>
      </div>
      <Buscador />
      <div className="cabecera-estudio__quien">
        <MarcaEstudio iconoUrl={estudio.iconoMarcaUrl} logoUrl={estudio.logoUrl} nombre={estudio.nombre} flotando={false} />
        <div className="cabecera-estudio__texto" style={{ minWidth: 0 }}>
          <p className="cabecera-estudio__nombre">{estudio.nombre}</p>
          {seguir.seguidores !== null && <p className="cabecera-estudio__seguidores">{textoSeguidores(seguir.seguidores)}</p>}
        </div>
      </div>
      <div className="cabecera-estudio__acciones">
        {seSigue && <BotonSeguir s={seguir} className="tap boton-gris" />}
        <Link href={href('/mensajes')} className="tap boton-gris"><Icono nombre="comentario" tamano={18} />Mensaje</Link>
        {seguir.seguidores !== null && <BotonCompartirEstudio slug={estudio.slug} nombre={estudio.nombre} className="tap boton-gris boton-gris--cuadrado" icono={<Icono nombre="compartir" tamano={20} />} />}
        {estudio.qrAcceso && (
          <Link href={href('/perfil/qr')} aria-label="Tu QR de acceso" className="tap boton-gris boton-gris--cuadrado"><Icono nombre="qr" tamano={20} /></Link>
        )}
      </div>
      <Suspense fallback={null}>
        <Pestanas />
      </Suspense>
    </header>
  );
}

function Buscador() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const router = useRouter();
  const [q, setQ] = useState('');
  return (
    <form role="search" className="buscador-estudio" onSubmit={(e) => { e.preventDefault(); const t = q.trim(); router.push(t ? `${href('/reservar')}?q=${encodeURIComponent(t)}` : href('/reservar')); }}>
      <Icono nombre="buscar" tamano={19} />
      <input type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Buscar en ${estudio.nombre}`} aria-label={`Buscar en ${estudio.nombre}`} />
    </form>
  );
}

function Pestanas() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const path = usePathname();
  const ver = useSearchParams().get('ver');
  const ofrece = useLoQueOfrece(estudio.slug, estudio.id, true);
  const pestanas = pestanasDelEstudio(estudio.ondemandActivo === true, ofrece);
  const actual = ver ? `${path}?ver=${ver}` : path;
  const exacta = pestanas.find((p) => href(p.ruta) === actual)?.ruta;
  return (
    <nav aria-label="Principal" className="pestanas-estudio">
      {pestanas.map((p) => (
        <Link key={p.label} href={href(p.ruta)} scroll={false} transitionTypes={TRANSICION_PESTANA} // La tienda es la sección de bonos.
          aria-current={p.ruta === exacta || (!exacta && p.ruta === '/bonos' && path === href('/comprar')) ? 'page' : undefined}>
          <Icono nombre={p.icono} tamano={21} />
          <span>{p.label}</span>
        </Link>
      ))}
    </nav>
  );
}
