'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BotonCompartirEstudio, BotonSeguir } from '@/components/app-global/Seguir';
import { textoSeguidores } from '@/lib/descubrir/modelo';
import { useSeguir } from '@/lib/student/use-seguir';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { Icono, type NombreIcono } from '@/components/student/ui/Icono';
import { useAppNativa } from '@/lib/nativo/use-app-nativa';
import { TRANSICION_PESTANA } from '@/lib/student/transiciones';
import { MarcaEstudio } from './StudioHeader';

// El estudio por dentro, como lo aprobó el fundador (8-dic-2026, la estructura de Momence): quién es el estudio,
// «Mensaje» y su QR, y las secciones arriba. Sin barra abajo: reservas y cuenta se abren desde Inicio.
export const PESTANAS_ESTUDIO: Array<{ ruta: string; label: string; icono: NombreIcono }> = [
  { ruta: '', label: 'Inicio', icono: 'inicio' },
  { ruta: '/reservar', label: 'Clases', icono: 'calendario' },
  { ruta: '/bonos', label: 'Bonos', icono: 'bono' },
  { ruta: '/comunidad', label: 'Comunidad', icono: 'instructoras' },
];

export function CabeceraEstudio({ noLeidas = 0 }: { noLeidas?: number }) {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const path = usePathname();
  const nativa = useAppNativa();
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
          <Link href={href('/perfil')} aria-label="Tu cuenta" className="tap tap--icono boton-redondo"><Icono nombre="perfil" tamano={20} /></Link>
        </span>
      </div>
      <div className="cabecera-estudio__quien">
        <MarcaEstudio iconoUrl={estudio.iconoMarcaUrl} logoUrl={estudio.logoUrl} nombre={estudio.nombre} flotando={false} />
        <div style={{ minWidth: 0 }}>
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
      <nav aria-label="Principal" className="pestanas-estudio">
        {PESTANAS_ESTUDIO.map((p) => {
          const destino = href(p.ruta);
          return (
            <Link key={p.label} href={destino} scroll={false} transitionTypes={TRANSICION_PESTANA} aria-current={path === destino ? 'page' : undefined}>
              <Icono nombre={p.icono} tamano={21} />
              <span>{p.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
