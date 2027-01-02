'use client';

// ─────────────────────────────────────────────────────────────────────────────
// El Inicio adaptativo (23-dic-2026, `INICIO_ADAPTATIVO`): una sola portada que cambia con el momento
// del estudio. Arriba, la app del estudio de verdad (mientras se prepara) o el saludo (ya en marcha) y
// la caja de Tenti; debajo, y SOLO si tienen algo que decir: una recomendación, lo que
// falta por configurar, lo que ya está listo y oportunidades. El resto del resumen sigue en «Más detalle».
//
// No calcula nada por su cuenta: qué está hecho lo dice la ruta de puesta en marcha, las recomendaciones el Decision OS y qué tarjetas tocan `lib/inicio/motor.ts`.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { Share2, ChevronRight, Eye, Lock, X } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { escucharAncla } from '@/lib/estado-estudio-cliente';
import { pantallaDeAncla } from '@/lib/estado-estudio';
import { puedeAbrirEnConfiguracion } from '@/lib/configuracion/destino';
import { puedeMoverDinero, useRol } from '@/lib/permisos';
import { cn, hoyEnEstudio } from '@/lib/utils';
import { useRutaDelEstudio } from '@/components/guia/use-guia-paso-a-paso';
import { useModulosQueEsperan } from '@/components/modulos/use-modulos-que-esperan';
import { ordenarPorNecesidades, tarjetasDeConfiguracion, type TarjetaInicio } from '@/lib/inicio/tarjetas-configuracion';
import {
  momentoDelEstudio, tarjetasVisibles, titularInicio, type Accion, type Hechos, type TarjetaContextual,
} from '@/lib/inicio/motor';
import { ESTILOS_ILUSTRACION, IlustracionInicio } from '@/components/ilustraciones/inicio-configuracion';
import { BloqueEdicion } from './bloque-edicion';
import { BannerRecomendacion } from './banner-recomendacion';
import { FranjaCifras } from './franja-cifras';
import { CompositorTenti } from '@/components/asistente/compositor-tenti';
import { NOMBRE_MARCO_SOLO_MIRAR } from '@/lib/student/solo-mirar';
import { usePreferenciasInicio, usePuedeReservar } from './use-datos-inicio';

const CompartirEnlace = dynamic(() => import('@/components/guia/compartir-enlace').then(m => m.CompartirEnlace), { ssr: false });

const VISIBLES = 3;
// La rejilla de puesta en marcha enseña dos filas enteras antes de «Ver las N».
const VISIBLES_CONFIGURAR = 6;
// Imágenes propias (`public/inicio`, 2:1). La tarjeta que no tiene una sigue con su ilustración de la guía.
const IMAGEN_DE_TARJETA: Partial<Record<TarjetaInicio['id'], string>> = {
  estudio: 'estudio', salas: 'sala', instructoras: 'equipo', tarifas: 'bono', cobros: 'cobros', marca: 'app', alumnas: 'clientas',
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
const BOTON_PRINCIPAL = 'flex h-10 w-full items-center justify-center rounded-full bg-foreground text-[13px] font-semibold text-background shadow-[0_2px_8px_#00000033] transition-opacity hover:opacity-90';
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
  verFinanzas: boolean;
  avisos: ReactNode;
  centroDeControl: ReactNode;
  tuPlan: ReactNode;
  masDetalle: ReactNode;
  /** En el teléfono: solo lo que guía (recomendación, lo que falta, lo listo, oportunidades). La portada la pone `InicioMovil`. */
  soloGuia?: boolean;
}

export function InicioAdaptativo(p: InicioAdaptativoProps) {
  const { studio, sesiones, reservas, socios, planesTarifa, automationRules, dataLoaded } = useStudio();
  const hoy = hoyEnEstudio(p.ahora);
  const studioId = studio?.id ?? null;
  const [compartir, setCompartir] = useState(false);
  const router = useRouter();
  // Los avisos y correos ya enviados apuntan a `/dashboard#decidir-…`: se llevan a la pantalla donde ahora se decide.
  const { soloGuia = false } = p;
  useEffect(() => {
    // En el teléfono la bandeja está en la misma pantalla: el ancla ya acierta.
    if (soloGuia) return;
    const llevar = (ancla: string, peticion: string | null) => {
      const pantalla = pantallaDeAncla(ancla);
      if (pantalla) router.replace(`${pantalla}${peticion ? `?peticion=${encodeURIComponent(peticion)}` : ''}#${ancla}`);
    };
    llevar(window.location.hash.slice(1), new URLSearchParams(window.location.search).get('peticion'));
    return escucharAncla(llevar);
  }, [router, soloGuia]);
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
  const modulosQueEsperan = useModulosQueEsperan();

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
    modulosQueEsperan,
    edicion: preferencias?.edicion ?? null,
  };
  const momento = listo ? momentoDelEstudio(hechos) : null;
  const tarjetas = listo && preferencias ? tarjetasVisibles(hechos, preferencias.aparcadas, abre)
    // Crear un precio es cosa de quien puede mover dinero.
    .filter(t => t.id !== 'clase-de-prueba' || puedeMoverDinero(rol)) : [];
  // Una se anuncia en grande; el resto, en la lista. Nunca la misma dos veces.
  const recomendada = tarjetas.find(t => t.sabias);
  const oportunidades = tarjetas.filter(t => t.seccion === 'oportunidad' && t !== recomendada);
  const tarjetaEdicion = tarjetas.find(t => t.id.startsWith('edicion:'));
  const edicion = dirige ? preferencias?.edicion : null;

  // Lo hecho o saltado desaparece. Con el estudio ya en marcha, las «reglas de serie por revisar» no son
  // una tarea pendiente; y «abrir reservas» lo cubren las tarjetas de arriba, que miran al servidor.
  // «Primeros pasos» ocultados se quedan ocultados.
  const porHacer = !listo || !ruta || ocultada ? [] : tarjetasDeConfiguracion(ruta).filter(t =>
    t.estado !== 'hecha' && t.id !== 'lanzamiento' && !(momento === 'en-marcha' && t.id === 'reglas')
    && (!('href' in t.boton) || abre(t.boton.href)));
  // Delante, lo que contestó en «¿Cómo podemos ayudarte?» del alta. Lo saltado no se pierde: se vuelve a ver desde la sección.
  const configurar = ordenarPorNecesidades(porHacer.filter(t => t.estado !== 'saltada'), studio?.onbPrioridad);
  const saltadas = porHacer.filter(t => t.estado === 'saltada');

  const nombre = studio?.nombre?.trim() || 'Tu estudio';
  const titular = titularInicio(momento ?? 'en-marcha', nombre, p.saludo);
  const preparando = momento !== null && momento !== 'en-marcha';
  const [antes, despues] = titular.titulo.split(nombre);
  const abierta = puedeReservar?.estado === 'SI';
  const estado = !momento ? null : abierta ? 'Listo para reservar' : puedeReservar ? 'Todavía no se puede reservar' : null;
  // El botón grande bajo la vista previa: compartir si ya se puede reservar; si no, el siguiente paso.
  const siguiente = configurar.find(t => t.estado === 'ahora') ?? configurar[0];
  const principal = !preparando ? null : abierta
    ? <button type="button" onClick={() => setCompartir(true)} className={BOTON_PRINCIPAL}>Comparte tu enlace</button>
    : siguiente && 'href' in siguiente.boton ? <Link href={siguiente.boton.href} className={BOTON_PRINCIPAL}>{siguiente.boton.label}</Link> : null;
  // Preparando, todo lo hecho; ya en marcha, solo que se cobra online (lo demás ya se ve usándolo).
  const hechas = !momento || !ruta || ocultada || preferencias?.aparcadas.listo ? [] : tarjetasDeConfiguracion(ruta)
    .filter(t => t.estado === 'hecha' && t.id !== 'lanzamiento' && (preparando || t.id === 'cobros') && (!('href' in t.boton) || abre(t.boton.href)));
  const pastilla = estado && (
    <p className="flex items-center gap-2 text-[13px] text-foreground">
      <span aria-hidden className={cn('size-2 rounded-full ring-4', abierta ? 'bg-success ring-success/15' : 'bg-warning ring-warning/15')} />
      {estado}
    </p>
  );

  return (
    <div className={cn('mx-auto flex w-full max-w-[880px] flex-col', soloGuia ? 'gap-5 empty:hidden' : 'gap-8 pb-12 pt-1')} data-testid={soloGuia ? undefined : 'resumen-nuevo'} data-inicio-adaptativo data-momento={momento ?? 'cargando'}>
      <style>{ESTILOS_ILUSTRACION}</style>

      {soloGuia ? momento && (
        <div className="flex flex-col gap-4 rounded-[26px] border border-border bg-card p-4">
          {preparando && studio?.slug && <VistaDeTuApp oculta={paginaOculta} conClave={puedeReservar?.estado === 'NO' && puedeReservar.conClave === true} abierta={abierta} />}
          {momento === 'en-marcha' || momento === 'abierta'
            ? <FranjaCifras hoy={hoy} verFinanzas={p.verFinanzas} verClientes={p.gestionaClientas} estado={pastilla} />
            : pastilla}
          {principal}
        </div>
      ) : (<>
      {momento === 'en-marcha' || momento === 'abierta'
        ? <FranjaCifras hoy={hoy} verFinanzas={p.verFinanzas} verClientes={p.gestionaClientas} estado={pastilla} />
        : pastilla}

      <header className={'flex flex-col items-center gap-7 pb-6 pt-6 text-center sm:pt-10'}>
        {momento && studio?.slug && (
          <div className="flex w-[320px] max-w-full flex-col gap-3">
            <VistaDeTuApp oculta={paginaOculta} conClave={puedeReservar?.estado === 'NO' && puedeReservar.conClave === true} abierta={abierta} onCompartir={() => setCompartir(true)} />
            {principal}
          </div>
        )}
        <div>
          <h1 className="text-balance text-[26px] font-semibold leading-[1.2] tracking-[-0.025em] text-foreground sm:text-[32px]">
            {preparando && despues !== undefined
              ? <>{antes}<span className="underline decoration-dotted decoration-2 underline-offset-[6px]">{nombre}</span>{despues}</>
              : titular.titulo}
            {preparando && <span className="block">{titular.subtitulo}</span>}
          </h1>
          {!preparando && <p className="mt-1 text-[15px] text-muted-foreground">{p.fecha}</p>}
        </div>
        <div className="w-full empty:hidden"><CompositorTenti /></div>
      </header>
      </>)}

      {p.avisos}

      {recomendada && <BannerRecomendacion tarjeta={recomendada} onAparcar={dirige ? aparcar : null} onCompartir={() => setCompartir(true)} />}

      {(configurar.length > 0 || (preparando && saltadas.length > 0)) && <Configurar tarjetas={configurar} saltadas={saltadas} onSaltar={rol === 'PROPIETARIO' ? saltar : null} onCompartir={() => setCompartir(true)} />}

      {hechas.length > 0 && <YaListo tarjetas={hechas} onOcultar={dirige ? () => aparcar('listo', 'descartar') : null} />}

      {/* Mientras se prepara no hay datos de los que sacar oportunidades ni resumen: solo lo que falta. */}
      <div className="flex flex-col gap-4 empty:hidden">
        {!soloGuia && !preparando && p.visible('accion') && p.centroDeControl}
        <Contextuales titulo="Oportunidades para tu negocio" tarjetas={oportunidades} onAparcar={dirige ? aparcar : null} onCompartir={() => setCompartir(true)} />
      </div>

      {tarjetaEdicion && edicion && <BloqueEdicion edicion={edicion} onDescartar={() => aparcar(tarjetaEdicion.id, 'descartar')} />}

      {p.tuPlan}

      {error && <p role="alert" className="text-center text-[13px] text-destructive">{error}</p>}

      {!preparando && p.masDetalle}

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
function VistaDeTuApp({ oculta, conClave, abierta, onCompartir }: { oculta: boolean; conClave: boolean; abierta: boolean; onCompartir?: () => void }) {
  const { studio } = useStudio();
  if (!studio?.slug) return null;
  const marca = [studio.logoUrl, studio.colorPrimario, studio.temaPortal, studio.nombre].join('|');
  const ruta = `/portal/${encodeURIComponent(studio.slug)}`;
  const estado = oculta ? (conClave ? 'Con contraseña' : 'Privada') : abierta ? 'Pública' : 'Sin abrir';
  return (
    <figure className="m-0" data-testid="vista-de-tu-app">
      <div className={cn('relative aspect-[320/192] w-full overflow-hidden rounded-[20px] border border-border bg-muted', SOMBRA)}>
        <iframe
          key={marca}
          name={NOMBRE_MARCO_SOLO_MIRAR}
          src={ruta}
          title={`La app de ${studio.nombre ?? 'tu estudio'}`}
          tabIndex={-1}
          loading="lazy"
          className="pointer-events-none absolute left-0 top-0 origin-top-left border-0 bg-white"
          style={{ width: 390, height: 234, transform: 'scale(0.8206)' }}
        />
        <a href={ruta} target="_blank" rel="noopener noreferrer" aria-label="Probar como cliente" className="absolute inset-0" />
        <span className="pointer-events-none absolute bottom-3 left-3 inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-[#303030]/85 px-3 text-[13px] font-medium text-white backdrop-blur-[6px]">
          {abierta ? <Eye size={14} aria-hidden /> : <Lock size={14} aria-hidden />}{estado}
        </span>
        {onCompartir && (
          <button type="button" onClick={onCompartir} className="zona-tactil absolute bottom-3 right-3 inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-white px-3 text-[13px] font-medium text-[#1f1f1f] shadow-sm transition-transform duration-150 hover:bg-white/90 active:scale-[0.97]">
            <Share2 size={14} aria-hidden />Compartir
          </button>
        )}
      </div>
    </figure>
  );
}

/** Lo que ya está hecho, en filas, como «Todo listo para el día del lanzamiento». */
function YaListo({ tarjetas, onOcultar }: { tarjetas: TarjetaInicio[]; onOcultar: (() => void) | null }) {
  return (
    <section aria-label="Ya está listo" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3 px-0.5">
        <h2 className="text-[13px] font-semibold text-foreground">Todo listo</h2>
        {onOcultar && <button type="button" onClick={onOcultar} className="zona-tactil text-[13px] font-medium text-muted-foreground hover:text-foreground">Ocultar</button>}
      </div>
      <ul className={cn('divide-y divide-border overflow-hidden rounded-[20px] bg-card', SOMBRA)}>
        {tarjetas.map(t => {
          const contenido = (
            <>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                  <span aria-hidden className="size-2 shrink-0 rounded-full bg-success" />{t.id === 'cobros' ? 'Aceptas pagos con tarjeta' : t.titulo}
                </span>
                <span className="mt-0.5 block pl-4 text-[13px] text-muted-foreground">{t.id === 'cobros' ? 'Tus clientes ya pueden pagar con tarjeta desde su app.' : t.texto}</span>
              </span>
              {t.id === 'cobros' && (
                <span className="hidden shrink-0 gap-1.5 sm:flex">
                  {['VISA', 'Mastercard'].map(m => <span key={m} className="rounded-md border border-border px-2 py-1 text-[11px] font-bold text-foreground">{m}</span>)}
                </span>
              )}
              <ChevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground" />
            </>
          );
          return (
            <li key={t.id} data-hecho={t.id}>
              {'href' in t.boton
                ? <Link href={t.boton.href} className="flex items-center gap-4 px-5 py-3.5 hover:bg-muted/50">{contenido}</Link>
                : <div className="flex items-center gap-4 px-5 py-3.5">{contenido}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Seccion({ titulo, total, abierta, onAlternar, maximo, rejilla, pie, children }: {
  titulo: string; total: number; maximo: number; abierta: boolean; onAlternar: () => void; rejilla?: boolean; pie?: ReactNode; children: ReactNode;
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
      {pie}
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

function Configurar({ tarjetas, saltadas, onSaltar, onCompartir }: {
  tarjetas: TarjetaInicio[]; saltadas: TarjetaInicio[]; onSaltar: ((id: string) => void) | null; onCompartir: () => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const [conSaltadas, setConSaltadas] = useState(false);
  const visibles = [...(abierta ? tarjetas : tarjetas.slice(0, VISIBLES_CONFIGURAR)), ...(conSaltadas ? saltadas : [])];
  return (
    <Seccion rejilla titulo="Continúa preparando tu estudio" total={tarjetas.length} maximo={VISIBLES_CONFIGURAR} abierta={abierta} onAlternar={() => setAbierta(v => !v)}
      pie={saltadas.length > 0 && (
        <button type="button" onClick={() => setConSaltadas(v => !v)} aria-expanded={conSaltadas} className="zona-tactil self-start px-0.5 text-[13px] font-medium text-muted-foreground hover:text-foreground">
          {conSaltadas ? 'Esconder lo que saltaste' : `Ver lo que saltaste (${saltadas.length})`}
        </button>
      )}>
      {visibles.map(t => (
        <li key={t.id} data-tarjeta-inicio={t.id} className={cn('ic-tarjeta group relative flex min-w-0 flex-col rounded-[20px] bg-card p-[7px]', SOMBRA)}>
          {IMAGEN_DE_TARJETA[t.id] ? <Imagen nombre={IMAGEN_DE_TARJETA[t.id]!} /> : <IlustracionInicio id={t.id} />}
          {t.tareas && (
            <span className="absolute left-4 top-4 inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#303030]/85 px-2.5 text-[12px] font-medium text-white">
              <span aria-hidden className="size-3 rounded-full border-2 border-white/45 border-t-white" />
              Tareas completadas: {t.tareas.hechas} de {t.tareas.total}
            </span>
          )}
          {onSaltar && t.saltables.length > 0 && t.estado !== 'saltada' && (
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
