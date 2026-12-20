'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { useVolver } from '@/components/student/shell/volver';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { dejarAccionPendiente } from '@/lib/student/accion-pendiente';
import { useAsync } from '@/lib/student/useAsync';
import { useAforoEnVivoPortal } from '@/lib/student/use-aforo-portal';
import { useAhoraMs } from '@/lib/student/use-ahora';
import { getBonos, getClasesFrescas, getRecuperacionesVivas, getInstructoras, getReservas } from '@/lib/student/datos';
import { getFavoritos } from '@/lib/student/favoritos';
import { avisoCancelacion, disponibilidad } from '@/lib/student/maquina-reserva';
import { addDias, hoyISO } from '@/lib/student/formato';
import { accionDeFila, cerradaPorAntelacion, estadoTemporalDeFila, topeSemanalLleno } from '@/lib/student/fila-horario';
import { bonoParaClase, tieneBonoQueNoCubre } from '@/lib/student/bono-cubre';
import { seReservaSinPagar } from '@/lib/student/como-se-paga';
import { etiquetaAperturaSuave } from '@/lib/opening/apertura-suave-texto';
import { useHojaReserva } from '@/lib/student/use-hoja-reserva';
import { useOnline } from '@/lib/student/useOnline';
import { HojaReserva } from '@/components/student/domain/HojaReserva';
import type { Clase } from '@/lib/student/tipos';
import {
  avisoDeSalto, DIAS_TIRA_MIN, diasConClases, diasConReserva, diasDeLaTira, filtrarHorario, leerFiltrosGuardados, primerDiaConClases, salasDelHorario, type Franja,
} from '@/lib/student/horario-dias';
import { DateSelector } from '@/components/student/domain/DateSelector';
import { FilaHorario } from '@/components/student/domain/FilaHorario';
import { EmptyState, ErrorState, ListSkeleton, OfflineState } from '@/components/student/ui/States';
import { Sheet } from '@/components/student/ui/Sheet';
import { Icono } from '@/components/student/ui/Icono';
import { TRANSICION_ATRAS } from '@/lib/student/transiciones';
import { tiposDeLasClases } from '@/lib/student/mapeo';
import { invalidarCatalogo } from '@/lib/student/catalogo';
import { TirarParaActualizar } from '@/components/student/ui/TirarParaActualizar';
import { useCapaNueva } from '@/lib/student/use-capa-nueva';

// El día que estaba mirando, por estudio, para volver a él al cambiar de
// pestaña (con su scroll, que pone el marco). En memoria: se va al recargar. Un
// día que ya pasó no se recupera: se vuelve a hoy.
const ultimoDia = new Map<string, string>();

// La franja y la sala que ella dejó puestas, en ESTE móvil: una comodidad suya, nunca algo que decida qué se puede
// reservar. Se leen con `useSyncExternalStore` (la CADENA guardada: una primitiva estable; un objeto nuevo en cada
// lectura entraría en bucle) y se parsean fuera. `localStorage` puede lanzar o venir vacío: todo con try/catch.
const claveFiltros = (slug: string) => `cliente:${slug}:horario-filtros`;
const EVENTO_FILTROS = 'alumna:horario-filtros';
function suscribirFiltros(aviso: () => void) {
  window.addEventListener('storage', aviso);
  window.addEventListener(EVENTO_FILTROS, aviso);
  return () => { window.removeEventListener('storage', aviso); window.removeEventListener(EVENTO_FILTROS, aviso); };
}
/** En el diseño nuevo cada filtro es una fila con lo elegido; se abre al tocarla. */
function GrupoFiltro({ nueva, titulo, valor, children }: { nueva: boolean; titulo: string; valor: string; children: React.ReactNode }) {
  if (!nueva) return <><p className="t-label" style={{ margin: '16px 0 8px' }}>{titulo}</p>{children}</>;
  return (
    <details className="fila-filtro">
      <summary><span><b>{titulo}</b><small>{valor}</small></span></summary>
      {children}
    </details>
  );
}

function guardarFiltros(slug: string, f: { franja: Franja; sala: string | null }) {
  try { localStorage.setItem(claveFiltros(slug), JSON.stringify(f)); } catch { /* sin almacenamiento: no se recuerda */ }
  window.dispatchEvent(new Event(EVENTO_FILTROS));
}

const FRANJAS: Array<[Franja, string]> = [['todo', 'Todo el día'], ['manana', 'Mañanas'], ['tarde', 'Tardes']];

// Horario (§A.6): días + filtros + lista de clases.
//
// ⚠️ El filtrado por día se hace en CLIENTE, igual que en el paquete, y aquí eso
// es una decisión con coste conocido: `getClases` sirve del catálogo que ya está
// en memoria, así que cambiar de día no dispara una petición — la pantalla
// responde al instante y sin red. Lo que NO se hace es pedir el catálogo entero
// por cada día.
//
// El catálogo trae las sesiones del estudio con cota por ABAJO (`fin >= ahora`,
// I-11) y sin cota por arriba: las ya terminadas no llegan (por eso no hay un pliegue
// de «ya terminadas»: saldría casi siempre vacío). Este comentario decía «sin cota
// de fecha»; no era así.
//
// P11–P13 (5-oct-2026): la fila lleva la foto propia de la clase y «Reservar» cuando la hoja diría «No pagas nada hoy»
// (abre LA MISMA hoja que la ficha y va por el mismo POST); la tira es de dos semanas, con un punto en sus días; si hoy
// ya no queda nada por empezar, abre el siguiente día con clases y lo dice; y se puede filtrar por franja y por sala.
export default function HorarioPage() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const router = useRouter();
  const sp = useSearchParams();
  const nueva = useCapaNueva();
  const ahoraMs = useAhoraMs();
  // El instante en que se abrió la pantalla, para el día automático (el patrón de `useAsync`): nada de `setState` en
  // render ni en un efecto.
  const [abiertoEn] = useState<number | null>(() => (typeof window === 'undefined' ? null : Date.now()));
  // El día que ELIGIÓ (o el que miraba al volver). `null` = el automático.
  const [elegido, setElegido] = useState<string | null>(() => {
    const hoy = hoyISO();
    const antes = typeof window !== 'undefined' ? ultimoDia.get(estudio.slug) : undefined;
    return antes && antes >= hoy ? antes : null;
  });
  const setDia = useCallback((d: string) => {
    ultimoDia.set(estudio.slug, d);
    setElegido(d);
  }, [estudio.slug]);
  // `?filtro=` — lo usan la baldosa «Mis favoritas» y la hoja de filtros de
  // Inicio, que si no llevarían a un horario sin filtrar y dejarían a la alumna
  // buscando ella misma la píldora.
  //
  // ⚠️ Aquí se acepta CUALQUIER valor a propósito, porque quien decide es
  // `filtroReal` (abajo): solo vale si está en las píldoras que esta alumna
  // tiene de verdad.
  const [filtro, setFiltro] = useState(sp.get('filtro') ?? 'Todo');
  // Búsqueda por texto, que el paquete no tenía. Llega desde el buscador de la
  // Home como `?q=`, y se puede editar aquí.
  const [q, setQ] = useState(sp.get('q') ?? '');
  // Buscar desde la cabecera estando ya aquí cambia `?q=` sin volver a montar la pantalla.
  const qUrl = sp.get('q');
  const [qVista, setQVista] = useState(qUrl);
  if (qUrl !== qVista) { setQVista(qUrl); setQ(qUrl ?? ''); }
  const [verFiltros, setVerFiltros] = useState(false);
  const volver = useVolver();
  // La sombra del bloque fijo solo con la lista ya por debajo. Un atributo puesto a mano, sin estado de React: el scroll
  // no vuelve a pintar la pantalla.
  const fijo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let pendiente = 0;
    const mirar = () => {
      pendiente = 0;
      fijo.current?.toggleAttribute('data-pegado', window.scrollY > 4 && fijo.current.getBoundingClientRect().top <= 0);
    };
    const alScroll = () => { if (!pendiente) pendiente = requestAnimationFrame(mirar); };
    window.addEventListener('scroll', alScroll, { passive: true });
    mirar();
    return () => { window.removeEventListener('scroll', alScroll); if (pendiente) cancelAnimationFrame(pendiente); };
  }, []);

  const cargar = useCallback(async () => {
    const [clases, reservas, bonos, instructoras, favoritos, recuperaciones] = await Promise.all([
      getClasesFrescas(estudio.slug), getReservas(estudio.slug), getBonos(estudio.slug), getInstructoras(estudio.slug), getFavoritos(estudio.slug),
      getRecuperacionesVivas(estudio.slug),
    ]);
    return { clases, reservas, bonos, instructoras, favoritos, recuperaciones };
  }, [estudio.slug]);

  const { data, estado, reintentar, refrescar } = useAsync(cargar, () => false, `cliente:${estudio.slug}:horario`);
  // Aforo en vivo: si alguien reserva, cancela o el estudio quita a una
  // alumna, esta pantalla se entera sola. Sin sondeo: si nadie toca nada,
  // no se pide nada.
  useAforoEnVivoPortal(estudio.slug, estudio.id, refrescar);
  const actualizar = useCallback(async () => {
    invalidarCatalogo(estudio.slug, { conservarVistas: true });
    await refrescar();
  }, [estudio.slug, refrescar]);

  // Al volver a la app (otra pestaña, el móvil bloqueado) las plazas pueden
  // haber cambiado: se relee el aforo ligero, no el payload entero, y en
  // silencio — sin esqueleto sobre una lista que ya se ve.
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible') void refrescar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [refrescar]);

  // ── La hoja de reserva de la fila (P12): la MISMA que la ficha ──
  // La clase elegida se busca en los datos VIVOS (aforo en vivo incluido); si desaparece, la hoja pinta la última
  // conocida con «ya no está en el horario» y no deja confirmar.
  const { online } = useOnline();
  const [elegida, setElegida] = useState<Clase | null>(null);
  // Las que acaba de reservar desde aquí: sin botón hasta que los datos digan «reservada». Ni optimismo ni un segundo
  // toque sobre la misma fila mientras se releen.
  const [recien, setRecien] = useState<ReadonlySet<string>>(() => new Set());
  const trasReservar = useCallback(async () => {
    if (elegida) setRecien((r) => new Set(r).add(elegida.id));
    await refrescar();
  }, [elegida, refrescar]);
  // La hoja abierta desde una clase con la semana llena: la paga una recuperación, y la hoja lo dice.
  const [conRecuperacion, setConRecuperacion] = useState(false);
  const hoja = useHojaReserva({ slug: estudio.slug, studioId: estudio.id, online, onCambio: trasReservar });
  const hoy = hoyISO();
  // La tira llega hasta la última clase publicada (mínimo dos semanas): con 14 fijos no se veía el mes siguiente.
  const diasTira = useMemo(() => (data ? diasDeLaTira(data.clases, hoy) : DIAS_TIRA_MIN), [data, hoy]);
  const salas = useMemo(
    () => (data ? salasDelHorario(data.clases, hoy, addDias(hoy, diasTira - 1)) : []),
    [data, hoy, diasTira],
  );
  const leerGuardado = useCallback(() => {
    try { return localStorage.getItem(claveFiltros(estudio.slug)); } catch { return null; }
  }, [estudio.slug]);
  const guardado = useSyncExternalStore(suscribirFiltros, leerGuardado, () => null);
  // Un filtro recordado que ya no vale (una sala que no está, algo roto) no filtra.
  const { franja, sala } = leerFiltrosGuardados(guardado, salas);
  const salaVisible = salas.length >= 2 ? sala : null;
  const nombreSala = salas.find((s) => s.id === salaVisible)?.nombre ?? null;

  const tipos = useMemo(
    // «Favoritas» solo aparece cuando hay alguna: una píldora que filtra a
    // vacío para todo el mundo es ruido.
    // Los tipos, en el orden que decidió el estudio (no en el de su primera clase).
    () => ['Todo', ...(data?.favoritos.size ? ['Favoritas'] : []), ...tiposDeLasClases(data?.clases ?? []), 'Con hueco'],
    [data],
  );
  // Las píldoras de la maqueta: «Todos» y los tipos de clase. «Favoritas» y «Con hueco» siguen valiendo (la baldosa de
  // Inicio abre `?filtro=Favoritas`), pero se eligen en la hoja de filtros.
  const pildoras = useMemo(() => ['Todo', ...tiposDeLasClases(data?.clases ?? [])], [data]);

  // ⚠️ Si el filtro que pide la URL no existe para ESTA alumna, vale «Todo».
  const filtroReal = tipos.includes(filtro) ? filtro : 'Todo';
  const consulta = q.trim();

  // El día con el que abre (P13): hoy, o el siguiente con clases si hoy ya no queda ninguna por empezar. Con búsqueda,
  // ni salto ni aviso (busca en todo el horario). Lo que ella eligió manda.
  const automatico = data && !consulta
    ? primerDiaConClases(data.clases, { hoy, ahoraMs: abiertoEn, dias: diasTira, reservas: data.reservas })
    : { dia: hoy, saltado: false };
  const dia = elegido ?? automatico.dia;
  const aviso = !elegido && !consulta && automatico.saltado ? avisoDeSalto(hoy, automatico.dia) : null;

  const nombreInstructora = (id: string) => data?.instructoras.find((i) => i.id === id)?.nombre ?? '';
  const lista = filtrarHorario(data?.clases ?? [], {
    dia, consulta, tipo: filtroReal, favoritos: data?.favoritos ?? new Set<string>(), franja, sala: salaVisible,
    salasVisibles: salas.length, nombreInstructora,
  });
  const hayFiltro = filtroReal !== 'Todo' || franja !== 'todo' || salaVisible !== null;
  const quitarFiltros = () => { setFiltro('Todo'); guardarFiltros(estudio.slug, { franja: 'todo', sala: null }); };
  const vacioDelDia = (() => {
    const que = filtroReal === 'Todo' ? 'clases' : filtroReal === 'Con hueco' ? 'clases con hueco' : filtroReal === 'Favoritas' ? 'favoritas' : filtroReal.toLowerCase();
    const donde = nombreSala ? ` en ${nombreSala}` : '';
    const cuando = franja === 'manana' ? ' por la mañana' : franja === 'tarde' ? ' por la tarde' : '';
    return `No hay ${que}${donde}${cuando} este día`;
  })();

  const filtrosActivos = (filtroReal === 'Favoritas' || filtroReal === 'Con hueco' ? 1 : 0) + (franja !== 'todo' ? 1 : 0) + (salaVisible ? 1 : 0) + (consulta ? 1 : 0);

  const claseViva = elegida ? data?.clases.find((c) => c.id === elegida.id) ?? null : null;
  const dispElegida = claseViva && data ? disponibilidad(claseViva, data.reservas, estudio.soportaListaEspera) : 'disponible';
  const temporalElegida = claseViva ? estadoTemporalDeFila(claseViva, dispElegida, ahoraMs) : null;

  return (
    // Copia de la maqueta de los cuatro iPhones (fundador, 19-oct-2026): sin la barra del estudio; volver, «Reservar»
    // centrado y el botón de filtros; las píldoras de tipos; la tira de días; las filas con foto. El buscador, la franja,
    // la sala, «Con hueco», «Favoritas» y el calendario no se pierden: viven en la hoja del botón de filtros.
    <StudentShell sinCabecera>
      <TirarParaActualizar onRefrescar={actualizar} />
      {/* Fijo arriba al hacer scroll: la cabecera, las píldoras y la tira de días se quedan a mano mientras la lista pasa
          por debajo, como en una app (fondo opaco, sin desenfoque: el blur sobre una lista con fotos cuesta en iPhone). */}
      <div className="reservar-fijo" ref={fijo}>
        {/* Al pegarse arriba, de qué estudio es el horario (la cabecera ya se ha ido). */}
        {/* ⚠️ Con el horario ya desplazado, la cabecera con las secciones se ha ido y abajo no hay barra: lo único fijo era el pie
            (Hoy, Filtrar). Una salida SIEMPRE a la vista —un enlace, no el gesto de iOS— a Inicio del estudio, que existe aunque el
            horario se abriera por un enlace directo o sin historial. No toca ninguna reserva. */}
        {nueva && (
          <div className="reservar-fijo__estudio">
            <Link href={href('')} transitionTypes={TRANSICION_ATRAS} className="reservar-fijo__volver tap" data-testid="horario-volver-estudio">
              <Icono nombre="chevron-izquierda" tamano={18} />Volver al estudio
            </Link>
            <p className="reservar-fijo__nombre">{estudio.nombre}</p>
          </div>
        )}
      {!nueva && (
      <header className="px cabecera-pantalla">
        <button type="button" onClick={volver} aria-label="Volver" className="tap tap--icono cabecera-pantalla__boton">
          <Icono nombre="chevron-izquierda" tamano={22} />
        </button>
        <h1 className="cabecera-pantalla__titulo">Reservar</h1>
        <button type="button" onClick={() => setVerFiltros(true)} aria-label={filtrosActivos ? `Filtros, ${filtrosActivos} activos` : 'Filtros'} data-testid="abrir-filtros" className="tap tap--icono cabecera-pantalla__boton cabecera-pantalla__boton--caja">
          <Icono nombre="filtros" tamano={20} />
          {filtrosActivos > 0 && <span aria-hidden className="cabecera-pantalla__punto" />}
        </button>
      </header>
      )}

      {!nueva && (
      <div className="px no-scrollbar" style={{ display: 'flex', gap: 7, overflowX: 'auto', marginTop: 8 }}>
        {pildoras.map((t) => (
          <button key={t} type="button" className="pill pill--maqueta" aria-pressed={filtroReal === t} onClick={() => setFiltro(t)} style={{ flexShrink: 0 }}>
            {t === 'Todo' ? 'Todos' : t}
          </button>
        ))}
      </div>
      )}

      <div style={{ marginTop: nueva ? 0 : 12, paddingBottom: 10 }}>
        <DateSelector
          value={dia}
          onChange={setDia}
          dias={diasTira}
          formato="semana"
          desdeLunes={nueva}
          marcados={data ? diasConReserva(data.reservas, data.clases) : undefined}
          habilitados={data ? diasConClases(data.clases) : undefined}
        />
      </div>
      </div>

      {consulta && <p className="t-meta px" style={{ margin: '10px 0 0' }}>Buscando «{consulta}» en todo el horario</p>}
      {aviso && <p className="t-meta px" role="status" data-testid="aviso-salto" style={{ margin: '8px 0 0' }}>{aviso}</p>}
      <div style={{ height: 12 }} />

      <div className="px" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {estado === 'loading' && <ListSkeleton n={4} h={96} />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {estado === 'offline' && !data && <OfflineState />}

        {data && estado !== 'loading' && estado !== 'error' && (
          lista.length === 0 ? (
            consulta ? (
              <EmptyState
                ilustracion="busqueda"
                titulo={`Nada para «${consulta}»`}
                cuerpo="Hemos buscado en todo el horario, no solo en este día."
                accion="Borrar la búsqueda"
                onAccion={() => setQ('')}
              />
            ) : (
              <EmptyState
                ilustracion="calendario"
                titulo={vacioDelDia}
                cuerpo={hayFiltro ? 'Prueba otro día o quita el filtro.' : 'Prueba otro día.'}
                accion={hayFiltro ? 'Quitar filtro' : undefined}
                onAccion={quitarFiltros}
              />
            )
          ) : (
            lista.map((c, i) => {
              const disp = disponibilidad(c, data.reservas, estudio.soportaListaEspera);
              const temporal = estadoTemporalDeFila(c, disp, ahoraMs);
              const bono = bonoParaClase(data.bonos, c.tipoClaseId);
              const cerrada = cerradaPorAntelacion(c, ahoraMs);
              const accion = accionDeFila({
                disp, temporal, sinPagar: seReservaSinPagar(c, bono), cerrada,
                salaConSitios: c.salaConSitios === true, requiereAprobacion: c.requiereAprobacion === true,
                requiereAutorizacion: c.requiereAutorizacion === true,
                aperturaSuave: etiquetaAperturaSuave(c.inicio, estudio.aperturaSuaveHasta) !== null,
                online, relojListo: ahoraMs !== null, recienReservada: recien.has(c.id) && disp !== 'reservada',
                topeLleno: topeSemanalLleno(c, bono, data.reservas, data.clases, hoy),
                recuperaciones: data.recuperaciones,
              });
              const suya = temporal === 'en-curso' || temporal === 'terminada' ? undefined
                : data.reservas.find((r) => r.claseId === c.id && r.estado === 'confirmada');
              return (
                <FilaHorario
                  key={c.id}
                  clase={c}
                  reserva={suya ? {
                    href: href(`/mis-reservas/${suya.id}`),
                    // La misma confirmación de siempre (plazo, penalización, plaza fija), que vive en Mis clases.
                    onCancelar: () => { dejarAccionPendiente({ tipo: 'no-puedo-ir', sesionId: c.id, slug: estudio.slug }); router.push(href('/mis-reservas')); },
                  } : undefined}
                  instructora={data.instructoras.find((x) => x.id === c.instructoraId)}
                  estado={disp}
                  temporal={temporal}
                  onReservar={accion === 'reservar' || accion === 'recuperacion' ? () => { setElegida(c); setConRecuperacion(accion === 'recuperacion'); hoja.abrir(); } : undefined}
                  usaRecuperacion={accion === 'recuperacion'}
                  semanaLlena={accion === 'semana-llena'}
                  atajoFicha={accion !== 'ninguna' || temporal !== 'plazas' || cerrada || recien.has(c.id) ? undefined
                    : disp === 'disponible' || disp === 'pocas' ? 'reservar' : disp === 'completa' ? 'espera' : undefined}
                  // Solo las seis primeras entran animadas, y seguidas (30 ms): lo que hay debajo de la pantalla no tiene que
                  // esperar su turno ni gastar fotogramas al hacer scroll.
                  entrada={i < 6}
                  delay={i * 30}
                />
              );
            })
          )
        )}
      </div>

      {nueva && (
        <div className="pie-horario">
          {dia !== hoy && <button type="button" className="pie-horario__hoy" onClick={() => setDia(hoy)}>Hoy</button>}
          <span className="pie-horario__fecha">{new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>
          <span className="pie-horario__n">{lista.length === 1 ? '1 clase' : `${lista.length} clases`}</span>
          <button type="button" onClick={() => setVerFiltros(true)} aria-label={filtrosActivos ? `Filtros, ${filtrosActivos} activos` : 'Filtros'} data-testid="abrir-filtros" className="tap pie-horario__filtrar">
            <Icono nombre="filtros" tamano={16} />Filtrar{filtrosActivos > 0 ? ` (${filtrosActivos})` : ''}
          </button>
        </div>
      )}

      {/* La hoja de filtros: lo que la maqueta no enseña en la pantalla, a un toque. */}
      <Sheet open={verFiltros} onClose={() => setVerFiltros(false)} label="Filtros">
        {nueva ? (
          <>
            <div className="cabecera-hoja cabecera-hoja--filtros">
              <button type="button" className="cabecera-hoja__cerrar" onClick={() => setVerFiltros(false)} aria-label="Cerrar"><Icono nombre="cerrar" tamano={18} /></button>
              <h3 className="t-h2">Filtrar clases</h3>
            </div>
            <p className="t-small" style={{ color: 'var(--muted-foreground)', margin: '0 0 4px' }}>Selecciona filtros para acotar las clases.</p>
          </>
        ) : <h3 className="t-h2">Filtros</h3>}
        <div style={{ position: 'relative', marginTop: 12 }}>
          <span aria-hidden style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--subtle-foreground)', display: 'flex' }}>
            <Icono nombre="buscar" tamano={18} />
          </span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar clases, instructores…"
            aria-label="Buscar clases o instructores"
            style={{ width: '100%', height: 44, paddingLeft: 40, paddingRight: q ? 40 : 14, border: '1px solid var(--border)', borderRadius: 999, background: 'var(--card)', fontSize: 'max(16px, var(--t-body))', fontFamily: 'inherit', color: 'var(--foreground)' }}
          />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="Borrar búsqueda"
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', width: 28, height: 28, borderRadius: 999, border: 'none', background: 'var(--muted)', color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icono nombre="cerrar" tamano={16} /></button>
          )}
        </div>
        {/* Con el diseño nuevo las píldoras de tipos viven aquí, no sobre el horario. */}
        {nueva && pildoras.length > 2 && (
          <GrupoFiltro nueva={nueva} titulo="Tipo de clase" valor={filtroReal === 'Todo' || filtroReal === 'Favoritas' || filtroReal === 'Con hueco' ? 'Todos' : filtroReal}>

            
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {pildoras.map((t) => (
                <button key={t} type="button" className="pill" aria-pressed={filtroReal === t} onClick={() => setFiltro(t)}>
                  {t === 'Todo' ? 'Todos' : t}
                </button>
              ))}
            </div>
          </GrupoFiltro>
        )}
        <GrupoFiltro nueva={nueva} titulo="Mostrar" valor={filtroReal === 'Favoritas' || filtroReal === 'Con hueco' ? filtroReal : 'Todas las clases'}>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {(['Todo', ...(data?.favoritos.size ? ['Favoritas'] : []), 'Con hueco'] as const).map((t) => (
            <button key={t} type="button" className="pill" aria-pressed={t === 'Todo' ? filtroReal !== 'Favoritas' && filtroReal !== 'Con hueco' : filtroReal === t} onClick={() => setFiltro(t)}>
              {t === 'Todo' ? 'Todas las clases' : t}
            </button>
          ))}
        </div>
        </GrupoFiltro>
        <GrupoFiltro nueva={nueva} titulo="Hora" valor={FRANJAS.find(([f]) => f === franja)?.[1] ?? ''}>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }} data-testid="filtros-franja">
          {FRANJAS.map(([f, rotulo]) => (
            <button key={f} type="button" className="pill" aria-pressed={franja === f} onClick={() => guardarFiltros(estudio.slug, { franja: f, sala: salaVisible })}>
              {rotulo}
            </button>
          ))}
        </div>
        </GrupoFiltro>
        {salas.length >= 2 && (
          <GrupoFiltro nueva={nueva} titulo="Sala" valor={salas.find((x) => x.id === salaVisible)?.nombre ?? 'Todas'}>

            
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }} data-testid="filtro-sala">
              <button type="button" className="pill" aria-pressed={salaVisible === null} onClick={() => guardarFiltros(estudio.slug, { franja, sala: null })}>Todas</button>
              {salas.map((s) => (
                <button key={s.id} type="button" className="pill" aria-pressed={salaVisible === s.id} onClick={() => guardarFiltros(estudio.slug, { franja, sala: s.id })}>
                  {s.nombre}
                </button>
              ))}
            </div>
          </GrupoFiltro>
        )}
        {nueva && <Link href={href('/calendario')} className="fila-filtro fila-filtro--enlace">Ver calendario</Link>}
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          {nueva
            ? <button type="button" className="btn btn--ghost" style={{ flex: 1 }} onClick={quitarFiltros}>Borrar todo</button>
            : <Link href={href('/calendario')} className="btn btn--secondary" style={{ flex: 1 }}>Ver calendario</Link>}
          <button type="button" className="btn btn--primary" style={{ flex: 1 }} onClick={() => setVerFiltros(false)}>
            {lista.length === 1 ? 'Ver 1 clase' : `Ver ${lista.length} clases`}
          </button>
        </div>
            </Sheet>

      {elegida && (
        <HojaReserva
          hoja={hoja}
          clase={claseViva ?? elegida}
          desaparecida={!claseViva}
          instructora={data?.instructoras.find((x) => x.id === elegida.instructoraId)}
          disp={dispElegida}
          bono={claseViva && data && !conRecuperacion ? bonoParaClase(data.bonos, claseViva.tipoClaseId) : null}
          pagaRecuperacion={conRecuperacion}
          bonoNoCubre={claseViva && data ? tieneBonoQueNoCubre(data.bonos, claseViva.tipoClaseId) : false}
          politicaHoras={avisoCancelacion(claseViva ?? elegida, estudio.politicaCancelacionHoras).horasVentana}
          yaEmpezo={temporalElegida === 'en-curso' || temporalElegida === 'terminada'}
          contexto="fila"
        />
      )}
    </StudentShell>
  );
}
