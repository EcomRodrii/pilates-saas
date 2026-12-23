'use client';

// ─────────────────────────────────────────────────────────────────────────────
// El Inicio adaptativo (23-dic-2026, `INICIO_ADAPTATIVO`): una sola portada que cambia con el momento
// del estudio. Arriba, la app del estudio de verdad (mientras se prepara) o el saludo (ya en marcha) y
// la caja de Tenti; debajo, y SOLO si tienen algo que decir: lo que pide atención, el día de hoy, lo que
// falta por configurar, oportunidades y lo que aún no usa. El resto del resumen sigue en «Más detalle».
//
// No calcula nada por su cuenta: qué está hecho lo dice la ruta de puesta en marcha, lo que espera una
// decisión la bandeja, las recomendaciones el Decision OS y qué tarjetas tocan `lib/inicio/motor.ts`.
// ─────────────────────────────────────────────────────────────────────────────

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { ExternalLink, Eye, Lock, X } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { puedeAbrirEnConfiguracion } from '@/lib/configuracion/destino';
import { puedeMoverDinero, useRol } from '@/lib/permisos';
import { cn, hoyEnEstudio } from '@/lib/utils';
import { useRutaDelEstudio } from '@/components/guia/use-guia-paso-a-paso';
import { tarjetasDeConfiguracion, type TarjetaInicio } from '@/lib/inicio/tarjetas-configuracion';
import {
  momentoDelEstudio, tarjetasVisibles, titularInicio, type Accion, type Hechos, type TarjetaContextual,
} from '@/lib/inicio/motor';
import { ESTILOS_ILUSTRACION, IlustracionInicio } from '@/components/ilustraciones/inicio-configuracion';
import { BloqueEdicion } from './bloque-edicion';
import { CompositorTenti } from '@/components/asistente/compositor-tenti';
import { HoyEnElEstudio } from '@/components/dashboard/hoy-en-el-estudio';
import { ProximasClases } from '@/components/dashboard/proximas-clases';
import { NOMBRE_MARCO_SOLO_MIRAR } from '@/lib/student/solo-mirar';
import { usePreferenciasInicio, usePuedeReservar } from './use-datos-inicio';

const CompartirEnlace = dynamic(() => import('@/components/guia/compartir-enlace').then(m => m.CompartirEnlace), { ssr: false });

const VISIBLES = 3;
// Imágenes propias (`public/inicio`, 2:1). La tarjeta que no tiene una sigue con su ilustración de la guía.
const IMAGEN_DE_TARJETA: Partial<Record<TarjetaInicio['id'], string>> = {
  estudio: 'estudio', salas: 'sala', instructoras: 'equipo', tarifas: 'bono', cobros: 'cobros', marca: 'app',
};
const IMAGEN_DE_CONTEXTUAL: Partial<Record<string, string>> = { 'compartir-enlace': 'apertura' };

function Imagen({ nombre, className }: { nombre: string; className?: string }) {
  return (
    <span className={cn('block aspect-[2/1] shrink-0 overflow-hidden rounded-[14px] bg-muted', className)}>
      <Image src={`/inicio/${nombre}.webp`} alt="" width={880} height={440} sizes="(min-width: 640px) 290px, 90vw"
        className="size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100" />
    </span>
  );
}
const SOMBRA = 'shadow-[0_0_2px_#0000001f,0_2px_12px_#00000005,0_4px_16px_#00000005]';
const BOTON = 'zona-tactil inline-flex h-7 items-center rounded-full bg-card px-3 text-[12px] font-medium text-foreground shadow-[0_0_0_1px_#00000012,0_2px_6px_#0000000a] transition-colors hover:bg-muted';

export interface InicioAdaptativoProps {
  saludo: string;
  fecha: string;
  ahora: Date;
  visible: (id: string) => boolean;
  puedeIr: (href: string) => boolean;
  verPrimerosPasos: boolean;
  gestionaClientas: boolean;
  sinVenir30d: number | null;
  avisos: ReactNode;
  bandeja: ReactNode;
  centroDeControl: ReactNode;
  tuPlan: ReactNode;
  masDetalle: ReactNode;
}

export function InicioAdaptativo(p: InicioAdaptativoProps) {
  const { studio, sesiones, reservas, socios, planesTarifa, automationRules, dataLoaded } = useStudio();
  const hoy = hoyEnEstudio(p.ahora);
  const studioId = studio?.id ?? null;
  const [compartir, setCompartir] = useState(false);
  const rol = useRol();
  // Aparcar una tarjeta es cosa de quien dirige el estudio (el servidor lo comprueba igual).
  const dirige = rol === 'PROPIETARIO' || rol === 'MANAGER';

  const { ruta, ocultada, saltar } = useRutaDelEstudio(p.verPrimerosPasos, studioId, null);
  const vendibles = planesTarifa.filter(x => x.activo && x.precio > 0);
  const puedeReservar = usePuedeReservar(
    p.gestionaClientas,
    `${studioId}:${sesiones.length}:${reservas.length > 0}:${vendibles.length}:${studio?.stripeAccountId ?? ''}:${studio?.reservaExigirPlan}`,
  );
  const { datos: preferencias, aparcar, error } = usePreferenciasInicio(studioId, hoy);

  // `puedeVer` solo juzga la ruta; dentro de Configuración (y de Rendimiento) hay pestañas que son solo de la propietaria.
  const abre = (href: string) => p.puedeIr(href.split(/[?#]/)[0]) && puedeAbrirEnConfiguracion(rol, href)
    && (rol === 'PROPIETARIO' || !href.startsWith('/rendimiento?tab=autopilot'));

  // Mientras la carga no está entera no se concluye nada: ni «te falta» ni «está abierta».
  const listo = dataLoaded && !!studio && (!p.verPrimerosPasos || ruta !== null);
  const obligatorios = ruta?.pasos.filter(x => x.nivel === 'obligatoria' && x.id !== 'lanzamiento' && x.estado !== 'hecho').length ?? 0;
  const paginaOculta = puedeReservar?.estado === 'NO' && puedeReservar.motivo === 'PAGINA_OCULTA';

  const hechos: Hechos = {
    hoy,
    obligatoriosPendientes: obligatorios,
    paginaOculta,
    puedeReservar,
    numSocios: socios.length,
    numReservas: reservas.length,
    numPlanesVendibles: vendibles.filter(x => !x.esPrueba).length,
    tienePlanPrueba: planesTarifa.some(x => x.activo && x.esPrueba),
    automatizacionesActivas: automationRules.filter(r => r.activa).length,
    sinVenir30d: p.sinVenir30d,
    hayCentroDeControl: p.visible('accion') && !!p.centroDeControl,
    edicion: preferencias?.edicion ?? null,
  };
  const momento = listo ? momentoDelEstudio(hechos) : null;
  const tarjetas = listo && preferencias ? tarjetasVisibles(hechos, preferencias.aparcadas, abre)
    // Crear un precio es cosa de quien puede mover dinero.
    .filter(t => t.id !== 'clase-de-prueba' || puedeMoverDinero(rol)) : [];
  const atencion = tarjetas.filter(t => t.seccion === 'atencion');
  const oportunidades = tarjetas.filter(t => t.seccion === 'oportunidad');
  const tarjetaEdicion = tarjetas.find(t => t.id.startsWith('edicion:'));
  const edicion = dirige ? preferencias?.edicion : null;

  // Lo hecho o saltado desaparece. Con el estudio ya en marcha, las «reglas de serie por revisar» no son
  // una tarea pendiente; y «abrir reservas» lo cubren las tarjetas de arriba, que miran al servidor.
  // «Primeros pasos» ocultados se quedan ocultados.
  const configurar = !listo || !ruta || ocultada ? [] : tarjetasDeConfiguracion(ruta).filter(t =>
    t.estado !== 'hecha' && t.estado !== 'saltada' && t.id !== 'lanzamiento' && !(momento === 'en-marcha' && t.id === 'reglas')
    && (!('href' in t.boton) || abre(t.boton.href)));
  configurar.sort((a, b) => Number(b.estado === 'ahora') - Number(a.estado === 'ahora') || Number(a.estado === 'bloqueada') - Number(b.estado === 'bloqueada'));

  const titular = titularInicio(momento ?? 'en-marcha', studio?.nombre?.trim() || 'Tu estudio', p.saludo);
  const preparando = momento !== null && momento !== 'en-marcha';

  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-8 pb-12 pt-1" data-testid="resumen-nuevo" data-inicio-adaptativo data-momento={momento ?? 'cargando'}>
      <style>{ESTILOS_ILUSTRACION}</style>

      <header className="flex flex-col items-center gap-4 text-center">
        {preparando && studio?.slug && <VistaDeTuApp puedeEditar={abre('/configuracion?tab=marca')} oculta={paginaOculta} conClave={puedeReservar?.estado === 'NO' && puedeReservar.conClave === true} abierta={puedeReservar?.estado === 'SI'} />}
        <div>
          <h1 className="text-balance text-[26px] font-medium leading-[1.2] tracking-[-0.025em] text-foreground sm:text-[28px]">{titular.titulo}</h1>
          <p className="mt-1 text-[15px] text-muted-foreground">{titular.subtitulo || p.fecha}</p>
        </div>
        <div className="w-full empty:hidden"><CompositorTenti /></div>
      </header>

      {p.avisos}

      <div className="flex flex-col gap-4 empty:hidden">
        <Contextuales titulo="Requiere tu atención" tarjetas={atencion} onAparcar={dirige ? aparcar : null} onCompartir={() => setCompartir(true)} />
        {p.bandeja}
      </div>

      {tarjetaEdicion && edicion && <BloqueEdicion edicion={edicion} onDescartar={() => aparcar(tarjetaEdicion.id, 'descartar')} />}

      {p.visible('hoy') && sesiones.length > 0 && (
        <div className="flex flex-col gap-4">
          <HoyEnElEstudio nueva />
          {p.visible('proximas') && <div className="empty:hidden"><ProximasClases nueva /></div>}
        </div>
      )}

      {configurar.length > 0 && <Configurar tarjetas={configurar} onSaltar={rol === 'PROPIETARIO' ? saltar : null} onCompartir={() => setCompartir(true)} />}

      <div className="flex flex-col gap-4 empty:hidden">
        {p.visible('accion') && p.centroDeControl}
        <Contextuales titulo="Oportunidades para tu negocio" tarjetas={oportunidades} onAparcar={dirige ? aparcar : null} onCompartir={() => setCompartir(true)} />
      </div>

      {p.tuPlan}

      {error && <p role="alert" className="text-center text-[13px] text-destructive">{error}</p>}

      {p.masDetalle}

      {compartir && studio?.slug && (
        <CompartirEnlace abierto onCerrar={() => setCompartir(false)} slug={studio.slug} nombreEstudio={studio.nombre ?? 'tu estudio'} esPropietaria={rol === 'PROPIETARIO'}
          avisoSinClase={puedeReservar?.estado === 'NO' ? 'Ahora mismo una alumna nueva todavía no puede reservar.' : null} />
      )}
    </div>
  );
}

/**
 * La app del estudio tal y como la ve un cliente (no una captura): el portal de verdad en un marco de
 * «solo mirar», recortado a su parte de arriba. Cambia con la marca porque se vuelve a cargar con ella.
 */
function VistaDeTuApp({ puedeEditar, oculta, conClave, abierta }: { puedeEditar: boolean; oculta: boolean; conClave: boolean; abierta: boolean }) {
  const { studio } = useStudio();
  if (!studio?.slug) return null;
  const marca = [studio.logoUrl, studio.colorPrimario, studio.temaPortal, studio.nombre].join('|');
  const ruta = `/portal/${encodeURIComponent(studio.slug)}`;
  const estado = oculta ? (conClave ? 'Con contraseña' : 'Oculta') : abierta ? 'Pública' : null;
  return (
    <figure className="m-0 flex flex-col items-center gap-2" data-testid="vista-de-tu-app">
      <div className={cn('relative h-[176px] w-[292px] overflow-hidden rounded-[20px] border border-border bg-muted', SOMBRA)}>
        <iframe
          key={marca}
          name={NOMBRE_MARCO_SOLO_MIRAR}
          src={ruta}
          title={`La app de ${studio.nombre ?? 'tu estudio'}`}
          tabIndex={-1}
          loading="lazy"
          className="pointer-events-none absolute left-0 top-0 origin-top-left border-0 bg-white"
          style={{ width: 390, height: 235, transform: 'scale(0.7487)' }}
        />
        {estado && (
          <span className="absolute bottom-2 left-2 inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#303030]/85 px-2.5 text-[12px] font-medium text-white backdrop-blur-[6px]">
            {oculta ? <Lock size={12} aria-hidden /> : <Eye size={12} aria-hidden />}{estado}
          </span>
        )}
      </div>
      <figcaption className="flex items-center gap-2">
        {puedeEditar && <Link href="/configuracion?tab=marca" className={BOTON}>Editar diseño</Link>}
        <a href={ruta} target="_blank" rel="noopener noreferrer" className={cn(BOTON, 'gap-1.5')}>Probar como cliente<ExternalLink size={12} aria-hidden /></a>
      </figcaption>
    </figure>
  );
}

function Seccion({ titulo, total, abierta, onAlternar, maximo, rejilla, children }: {
  titulo: string; total: number; maximo: number; abierta: boolean; onAlternar: () => void; rejilla?: boolean; children: ReactNode;
}) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3 px-0.5">
        <h2 className="text-[13px] font-semibold text-foreground">{titulo}</h2>
        {total > maximo && (
          <button type="button" onClick={onAlternar} aria-expanded={abierta} className="zona-tactil text-[13px] font-medium text-muted-foreground hover:text-foreground">
            {abierta ? 'Ver menos' : `Ver las ${total}`}
          </button>
        )}
      </div>
      <ul className={rejilla ? 'grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3' : cn('divide-y divide-border overflow-hidden rounded-[16px] bg-card', SOMBRA)}>{children}</ul>
    </section>
  );
}

function BotonAccion({ accion, onCompartir }: { accion: Accion; onCompartir: () => void }) {
  return accion.href
    ? <Link href={accion.href} className={BOTON}>{accion.label}</Link>
    : <button type="button" onClick={onCompartir} className={BOTON}>{accion.label}</button>;
}

function Contextuales({ titulo, tarjetas, onAparcar, onCompartir }: {
  titulo: string; tarjetas: TarjetaContextual[];
  onAparcar: ((id: string, accion: 'posponer' | 'descartar') => void) | null; onCompartir: () => void;
}) {
  const [abierta, setAbierta] = useState(false);
  if (tarjetas.length === 0) return null;
  return (
    <Seccion titulo={titulo} total={tarjetas.length} maximo={VISIBLES} abierta={abierta} onAlternar={() => setAbierta(v => !v)}>
      {(abierta ? tarjetas : tarjetas.slice(0, VISIBLES)).map(t => (
        <li key={t.id} data-tarjeta-inicio={t.id} className="group flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          {IMAGEN_DE_CONTEXTUAL[t.id] && <Imagen nombre={IMAGEN_DE_CONTEXTUAL[t.id]!} className="sm:w-[180px]" />}
          <div className="min-w-0 sm:flex-1">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <span aria-hidden className={cn('size-2 shrink-0 rounded-full', t.seccion === 'atencion' ? 'bg-warning' : 'bg-muted-foreground/40')} />
              {t.titulo}
            </h3>
            <p className="mt-0.5 pl-4 text-[13px] leading-[1.45] text-muted-foreground">{t.texto}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 pl-4 sm:pl-0">
            {t.posponible && onAparcar && (
              <button type="button" onClick={() => onAparcar(t.id, 'posponer')} className="zona-tactil h-7 rounded-full px-2 text-[12px] text-muted-foreground hover:text-foreground">
                Más tarde
              </button>
            )}
            {t.secundaria && <BotonAccion accion={t.secundaria} onCompartir={onCompartir} />}
            <BotonAccion accion={t.accion} onCompartir={onCompartir} />
            {t.descartable && onAparcar && (
              <button type="button" onClick={() => onAparcar(t.id, 'descartar')} aria-label={`Descartar: ${t.titulo}`} className="zona-tactil inline-flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
                <X size={14} aria-hidden />
              </button>
            )}
          </div>
        </li>
      ))}
    </Seccion>
  );
}

function Configurar({ tarjetas, onSaltar, onCompartir }: { tarjetas: TarjetaInicio[]; onSaltar: ((id: string) => void) | null; onCompartir: () => void }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <Seccion rejilla titulo="Continúa configurando" total={tarjetas.length} maximo={VISIBLES} abierta={abierta} onAlternar={() => setAbierta(v => !v)}>
      {(abierta ? tarjetas : tarjetas.slice(0, VISIBLES)).map(t => (
        <li key={t.id} data-tarjeta-inicio={t.id} className={cn('ic-tarjeta group relative flex min-w-0 flex-col rounded-[20px] bg-card p-[7px]', SOMBRA)}>
          {IMAGEN_DE_TARJETA[t.id] ? <Imagen nombre={IMAGEN_DE_TARJETA[t.id]!} /> : <IlustracionInicio id={t.id} />}
          {t.tareas && (
            <span className="absolute left-4 top-4 inline-flex h-6 items-center rounded-lg bg-[#303030]/85 px-2 text-[11px] font-medium text-white">
              Tareas completadas: {t.tareas.hechas} de {t.tareas.total}
            </span>
          )}
          {onSaltar && t.saltables.length > 0 && (
            <button type="button" onClick={() => t.saltables.forEach(onSaltar)} aria-label={t.id === 'reglas' ? 'Me valen las reglas de serie' : `Saltar: ${t.titulo}`} className="zona-tactil absolute right-4 top-4 inline-flex size-6 items-center justify-center rounded-full bg-white/85 text-[#1b1b1b]/70 shadow-[0_2px_8px_#0000001f]">
              <X size={14} aria-hidden />
            </button>
          )}
          <div className="px-2 pt-3">
            <h3 className="text-[14px] font-semibold leading-[1.3] text-foreground">{t.titulo}</h3>
            <p className="mt-1 text-[13px] leading-[1.45] text-muted-foreground">{t.texto}</p>
          </div>
          <div className="mt-auto px-2 pb-2 pt-4">
            {'abre' in t.boton
              ? <button type="button" onClick={onCompartir} className={BOTON}>{t.boton.label}</button>
              : <Link href={t.boton.href} className={BOTON}>{t.boton.label}</Link>}
          </div>
        </li>
      ))}
    </Seccion>
  );
}
