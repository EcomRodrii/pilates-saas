'use client';

import { MessageCircle, UserPlus } from 'lucide-react';
import { BuscadorEstudio } from './BuscadorEstudio';
import { QrEnCabecera } from './QrEnCabecera';
import { getBonos, getReservas } from '@/lib/student/datos';
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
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
import { pestanasDelEstudio, repartirPestanas } from '@/lib/student/pestanas-estudio';
import { Sheet } from '@/components/student/ui/Sheet';
import { usePedirAvisos } from '@/components/app-global/usePedirAvisos';
import { IconoSeccion } from '@/components/student/ui/IconoSeccion';

// El estudio por dentro, como lo aprobó el fundador (8-dic-2026, la estructura de Momence): quién es el estudio,
// «Mensaje» y su QR, y las secciones arriba (`lib/student/pestanas-estudio.ts`). Sin barra abajo: reservas y cuenta se abren desde Inicio.
export function CabeceraEstudio({ noLeidas = 0 }: { noLeidas?: number }) {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const nativa = useAppNativa();
  // Quien entra directa a su estudio no pasa por Inicio ni por el buscador de Tentare: el aviso de iOS se pide también aquí.
  usePedirAvisos();
  const { socia, autenticado, isLoading } = useSesionStudent(estudio.slug);
  // Sin ficha en este estudio, «Tu cuenta» es la de Tentare: la del estudio le pediría darse de alta.
  const cuenta = !isLoading && autenticado && !socia && capaGlobalActiva() ? '/app/cuenta' : href('/perfil');
  const seguir = useSeguir(estudio.slug);
  // Solo si el estudio puede salir en la app (hay cifra) o ya lo sigue, para poder dejar de hacerlo.
  const seSigue = seguir.seguidores !== null || seguir.estado === true;
  const [info, setInfo] = useState(false);
  const { resto } = repartirPestanas(pestanasDelEstudio(estudio.ondemandActivo === true, useLoQueOfrece(estudio.slug, estudio.id, true)));
  const cerrar = () => setInfo(false);
  return (
    <>
    <header className="cabecera-estudio">
      <div className="cabecera-estudio__arriba">
        {/* Volver a tus estudios: en la app y, con sesión, también en la web, que tiene su Inicio con todos. */}
        {nativa || (autenticado && capaGlobalActiva()) ? (
          <Link href={nativa ? '/app?elegir=1' : '/app/inicio'} aria-label="Tus estudios" className="tap tap--icono boton-redondo"><Icono nombre="chevron-izquierda" tamano={22} /></Link>
        ) : null}
        <BuscadorEstudio />
        <button type="button" onClick={() => setInfo(true)} aria-haspopup="dialog" aria-label={'Más opciones' + (noLeidas ? `, ${noLeidas} avisos sin leer` : '')} className="tap tap--icono boton-redondo">
          <IconoSeccion nombre="info" tamano={22} grosor={1.5} />
          {noLeidas > 0 && <span aria-hidden className="boton-redondo__punto" />}
        </button>
      </div>
      <div className="cabecera-estudio__quien">
        <MarcaEstudio iconoUrl={estudio.iconoMarcaUrl} logoUrl={estudio.logoUrl} nombre={estudio.nombre} flotando={false} />
        <div className="cabecera-estudio__texto" style={{ minWidth: 0 }}>
          <p className="cabecera-estudio__nombre">{estudio.nombre}</p>
        </div>
      </div>
      <div className="cabecera-estudio__acciones">
        <Link href={href('/mensajes')} className="tap boton-gris"><MessageCircle size={18} strokeWidth={1.7} aria-hidden />Mensaje</Link>
        {estudio.qrAcceso && socia && <QrEnCabecera nombre={socia.nombre} email={socia.email} />}
      </div>
      <Suspense fallback={null}>
        <Pestanas />
      </Suspense>
    </header>
    {/* Lo que no es del estudio en sí vive tras la «i»: la cabecera se queda como la referencia, solo con «Mensaje». */}
    <Sheet open={info} onClose={cerrar} label={estudio.nombre}>
      <div className="info-estudio">
        {/* Como la referencia: logo a un lado, nombre y sus cifras al otro, y las opciones juntas en una tarjeta. */}
        <div className="info-estudio__quien">
          <MarcaEstudio iconoUrl={estudio.iconoMarcaUrl} logoUrl={estudio.logoUrl} nombre={estudio.nombre} flotando={false} />
          <div>
            <p className="info-estudio__nombre">{estudio.nombre}</p>
            {info && socia && <Cifras />}
            {seguir.seguidores !== null && <p className="cabecera-estudio__seguidores">{textoSeguidores(seguir.seguidores)}</p>}
          </div>
        </div>
        {seSigue && <BotonSeguir s={seguir} className="tap boton-gris" />}
        <div className="info-estudio__lista">
        <Link href={href('/mensajes')} onClick={cerrar} className="fila-toque"><MessageCircle size={18} strokeWidth={1.6} aria-hidden /><span>Mensaje</span><Icono nombre="chevron-derecha" tamano={18} /></Link>
        {socia && <Link href={href('/amigas')} onClick={cerrar} className="fila-toque"><UserPlus size={18} strokeWidth={1.6} aria-hidden /><span>Tus amigas</span><Icono nombre="chevron-derecha" tamano={18} /></Link>}
        {resto.map((p) => <Link key={p.label} href={href(p.ruta)} onClick={cerrar} className="fila-toque"><IconoSeccion nombre={p.icono} tamano={18} grosor={1.5} /><span>{p.label}</span><Icono nombre="chevron-derecha" tamano={18} /></Link>)}
        <Link href={cuenta} onClick={cerrar} className="fila-toque"><Icono nombre="perfil" tamano={18} /><span>Tu cuenta</span><Icono nombre="chevron-derecha" tamano={18} /></Link>
        {/* Lo suyo (bono, recibos, progreso) no es la tienda: vive aquí. */}
        {socia && <Link href={href('/bonos')} onClick={cerrar} className="fila-toque"><Icono nombre="bono" tamano={18} /><span>Mi plan</span><Icono nombre="chevron-derecha" tamano={18} /></Link>}
        <Link href={href('/notificaciones')} onClick={cerrar} className="fila-toque"><Icono nombre="campana" tamano={18} /><span>Notificaciones</span>{noLeidas > 0 && <em>{noLeidas} sin leer</em>}<Icono nombre="chevron-derecha" tamano={18} /></Link>
        {estudio.qrAcceso && <Link href={href('/perfil/qr')} onClick={cerrar} className="fila-toque"><Icono nombre="qr" tamano={18} /><span>Tu QR de acceso</span><Icono nombre="chevron-derecha" tamano={18} /></Link>}
        </div>
        {seguir.seguidores !== null && <BotonCompartirEstudio slug={estudio.slug} nombre={estudio.nombre} className="tap boton-gris" icono={<><Icono nombre="compartir" tamano={19} />Compartir el estudio</>} />}
      </div>
    </Sheet>
    </>
  );
}

/** Sus visitas y las clases que le quedan en este estudio; solo lo que de verdad hay en su ficha. */
function Cifras() {
  const { estudio } = useEstudio();
  const [c, setC] = useState<{ visitas: number; creditos: number | null } | null>(null);
  useEffect(() => {
    let vivo = true;
    void Promise.all([getReservas(estudio.slug), getBonos(estudio.slug)]).then(([reservas, bonos]) => {
      const contados = bonos.filter((b) => b.estado === 'activo' && Number.isFinite(b.creditosTotales));
      if (vivo) setC({
        visitas: reservas.filter((r) => r.estado === 'asistida').length,
        creditos: contados.length ? contados.reduce((n, b) => n + Math.max(0, b.creditosTotales - b.creditosUsados), 0) : null,
      });
    }).catch(() => {});
    return () => { vivo = false; };
  }, [estudio.slug]);
  if (!c) return null;
  return (
    <p className="info-estudio__cifras">
      <span><Icono nombre="calendario" tamano={15} />{c.visitas === 1 ? '1 visita' : `${c.visitas} visitas`}</span>
      {c.creditos !== null && <span><Icono nombre="bono" tamano={15} />{c.creditos === 1 ? '1 clase disponible' : `${c.creditos} clases disponibles`}</span>}
    </p>
  );
}

function Pestanas() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const path = usePathname();
  const ver = useSearchParams().get('ver');
  const ofrece = useLoQueOfrece(estudio.slug, estudio.id, true);
  const { visibles: pestanas } = repartirPestanas(pestanasDelEstudio(estudio.ondemandActivo === true, ofrece));
  const actual = ver ? `${path}?ver=${ver}` : path;
  const exacta = pestanas.find((p) => href(p.ruta) === actual)?.ruta;
  return (
    <nav aria-label="Principal" className="pestanas-estudio">
      {pestanas.map((p) => (
        <Link key={p.label} href={href(p.ruta)} scroll={false} transitionTypes={TRANSICION_PESTANA} // Bonos es la tienda, también con un `?ver=` sin pestaña propia.
          aria-current={p.ruta === exacta || (!exacta && p.ruta === '/comprar' && path === href('/comprar')) ? 'page' : undefined}>
          <IconoSeccion nombre={p.icono} />
          <span>{p.label}</span>
        </Link>
      ))}
    </nav>
  );
}
