'use client';

import { tarifaALaVista } from '@/lib/student/tienda';
import { usePedirAvisos } from '@/components/app-global/usePedirAvisos';
import { nombreCreditos } from '@/lib/creditos-nombre';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { MarcaEstudio } from '@/components/student/shell/StudioHeader';
import { useVolver } from '@/components/student/shell/volver';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { useAforoEnVivoPortal } from '@/lib/student/use-aforo-portal';
import { useOnline } from '@/lib/student/useOnline';
import { getBonos, getClases, getClasesFrescas, getInstructoras, getReservas, getPagos } from '@/lib/student/datos';
import { cuotaSinPagar } from '@/lib/student/mi-plan-vista';
import { getFavoritos } from '@/lib/student/favoritos';
import { bonoParaClase, porQueNoCubreSuBono } from '@/lib/student/bono-cubre';
import { catalogo } from '@/lib/student/catalogo';
import { avisoCancelacion, disponibilidad } from '@/lib/student/maquina-reserva';
import { hoyISO } from '@/lib/student/formato';
import { precioDeCuota, textoPagoCorto } from '@/lib/student/como-se-paga';
import { planCubreTipoClase } from '@/lib/bono-logic';
import { cuotaSinPagarDeLaClase, sinBonoDeClase, textoCuotaSinPagar } from '@/lib/student/como-viene-sin-bono';
import { clavePublicableStripe } from '@/lib/student/comprar';
import { comoVienes, conLoQueDiceElServidor, pagoCortoSobra } from '@/lib/student/como-vienes';
import { useCoberturaReserva } from '@/lib/student/use-cobertura-reserva';
import {
  antetituloClase, consultaMapa, textoCancelacion, textoCreditosAlAsistir, textoCuando, textoDonde, textoPlazas,
} from '@/lib/student/ficha-clase-textos';
import { urlComoLlegar } from '@/lib/student/enlaces-clase';
import { MapaFicha } from '@/components/student/domain/MapaFicha';
import { useHojaReserva } from '@/lib/student/use-hoja-reserva';
import { useAhoraMs } from '@/lib/student/use-ahora';
import { estaEnCurso, yaTermino } from '@/lib/student/estado-clase';
import { etiquetaAperturaSuave } from '@/lib/opening/apertura-suave-texto';
import { Button } from '@/components/student/ui/Button';
import { cogerPlazaDesdeEspera, puedeCogerPlaza } from '@/lib/student/reservas-acciones';
import { euros } from '@/lib/student/formato';
import { ErrorState, OfflineState } from '@/components/student/ui/States';
import { FilaDato } from '@/components/student/ui/FilaDato';
import { Icono } from '@/components/student/ui/Icono';
import { BookingButton } from '@/components/student/domain/BookingButton';
import { huecosDeClase } from '@/components/student/domain/ElegirHueco';
import { HojaReserva } from '@/components/student/domain/HojaReserva';
import { FavoritoButton } from '@/components/student/domain/FavoritoButton';
import { FichaCargando, FichaClaseHero } from '@/components/student/domain/FichaClaseHero';
import { ReservaCargando } from '@/components/student/domain/ReservaKit';
import { CaraInstructora } from '@/components/student/domain/InstructorCard';
import { partesNota } from '@/lib/student/instructora';
import { etiquetaObjetivo } from '@/lib/reservar/objetivos';
import { AutoReservable } from '@/components/student/domain/AutoReservable';
import { InstructoraSheet } from '@/components/student/domain/InstructoraSheet';
import { ComoVienes } from '@/components/student/domain/ComoVienes';
import { HojaPagarYReservar } from '@/components/student/domain/HojaPagarYReservar';
import { configLegalDe } from '@/lib/legal-textos';
import { CompartirClase, InvitarAClaseFila } from '@/components/student/domain/CompartirClase';
import { QuienVa } from '@/components/student/domain/QuienVa';
import { formasDeGanar, premioPorInvitar } from '@/lib/student/gamificacion';
import { etiquetaSeAbre } from '@/lib/reservar/apertura-texto';
import { useAunNoAbre } from '@/lib/reservar/use-aun-no-abre';
import { tomarReservaSola } from '@/lib/student/marcas-reserva';
import { useAtrasCierra } from '@/lib/student/use-atras-cierra';

// Ficha de clase + hoja de reserva (§A.7). Es la pantalla donde la máquina de
// estados del paquete se conecta al servidor real.
//
// La acción principal es RESERVAR (el botón fijo de abajo). La clase fija se pide
// aquí también, pero con el interruptor «Clase fija» (`AutoReservable`), una
// tarjeta y no un segundo botón: el 23-sep, con dos botones iguales, las alumnas no
// sabían cuál tocar. Es el ÚNICO sitio donde se pide (4-oct-2026).
//
// Rediseño P10 (5-oct-2026): la foto se ve entera y el título va DEBAJO; los datos van en filas con icono («Cómo llegar»
// y «Escribe al estudio» incluidos), y «Cómo vienes» (P02) le dice con SUS datos con qué viene. Compartir pasa a un
// icono sobre la foto (P04). Nada de lo de antes se ha quitado: ver el inventario del PR.
//
// ⚠️ Lo que NO se hace aquí, y es el punto entero de la fase:
//   · No se decide si hay plaza. Se pide, y el servidor contesta.
//   · No se pinta `confirmed` optimistamente ni «mientras carga».
//   · `?outcome=` del paquete NO existe: era una ayuda de revisión para forzar
//     el desenlace, y en producción es una vía para enseñarle a una alumna una
//     confirmación que nadie ha confirmado (§K.8 del handoff pide quitarlo).
//   · ⚠️ Antes de la barra fija no puede haber ningún BOTÓN con «reservar» en su nombre: es el que buscan las guardas.
export default function FichaClasePage() {
  // En la app, el permiso de avisos de iOS antes de su primera reserva (también si llega por un enlace). Solo pregunta una vez.
  usePedirAvisos();
  const { claseId } = useParams<{ claseId: string }>();
  const router = useRouter();
  const href = usePortalHref();
  const { estudio } = useEstudio();
  const { online } = useOnline();
  // Corazón optimista: `null` = lo que diga el payload; true/false = lo que
  // acaba de pulsar la alumna (y se revierte si el servidor dice que no).
  const [favoritaLocal, setFavoritaLocal] = useState<boolean | null>(null);
  const [verInstructora, setVerInstructora] = useState(false);
  // I-043: con sitio libre, quien espera y tiene con qué venir puede coger la plaza sin salirse de la lista.
  const [cogiendo, setCogiendo] = useState(false);
  const [avisoPlaza, setAvisoPlaza] = useState<string | null>(null);
  const [plaza, setPlaza] = useState<{ id: string; paga: string | null } | null>(null);
  const params = useSearchParams();
  // Al llegar a la ficha:
  //  · `?reservar=1`: abre la «Reserva» (el atajo del horario).
  //  · `?reservar=auto`: la vuelta desde la tienda tras comprar el bono PARA esta clase (solo cuando el servidor ya
  //    confirmó la compra, HojaCompra): la reserva se hace sola con ese bono, como «Reserva automática» de la referencia.
  //  · `?pagar=1`: sin nada con qué venir, directamente a pagar y reservar (desde el horario, tras decirle el servidor que
  //    necesita un plan). Si resulta que ya tiene con qué venir, la propia pantalla lo dice (`ya-cubierta`) sin cobrar.
  // Se lee al montar: luego se quita de la URL y no debe cambiar lo que ya está abierto.
  const [alLlegar] = useState(() => (params.get('reservar') === 'auto' ? 'auto' : params.get('reservar') === '1' ? 'abrir' : params.get('pagar') === '1' ? 'pagar' : null));
  const reservarAlVolver = alLlegar === 'abrir' || alLlegar === 'auto';
  // P06 · Fase A: la pantalla de pagar y reservar ESTA clase (si la sala tiene mapa, su sitio se elige allí).
  const [pagar, setPagar] = useState(alLlegar === 'pagar');
  // Desde el horario se entra DIRECTAMENTE en la «Reserva», como en la referencia: la ficha no llega a pintarse (ni
  // cargando), y cerrar devuelve al horario. Una sola vez: cerrar consume la entrada de la hoja y el `popstate` de volver
  // al horario vuelve a pasar por aquí; sin la marca retrocedería dos pantallas.
  const directa = alLlegar === 'abrir' || alLlegar === 'pagar';
  const volver = useVolver();
  const yendose = useRef(false);
  const alHorario = useCallback(() => {
    if (yendose.current) return;
    yendose.current = true;
    volver();
  }, [volver]);
  // «Atrás» cierra la hoja de pago y deja en la ficha. No se ata hasta que la dirección está limpia (limpiarla
  // al llegar borraría la marca). La hoja decide cuándo se queda con ese «atrás».
  const atrasDeLaHoja = useRef<(conLaX: boolean) => boolean>(() => false);
  const cerrarPago = useAtrasCierra(!!pagar && !params.get('pagar') && !params.get('reservar'), () => { if (directa) alHorario(); else setPagar(false); }, atrasDeLaHoja);

  const cargar = useCallback(async () => {
    // `getClases` sale del MISMO payload que `getClase`: la ficha de la
    // instructora enseña sus próximas clases sin una petición más.
    const [clase, reservas, bonos, instructoras, favoritos, clases, payload, pagos] = await Promise.all([
      getClasesFrescas(estudio.slug).then((cs) => cs.find((c) => c.id === claseId) ?? null), getReservas(estudio.slug), getBonos(estudio.slug), getInstructoras(estudio.slug), getFavoritos(estudio.slug), getClases(estudio.slug),
      // Los huecos de la sala y quién los ocupa. Son los ÚNICOS dos campos que
      // esta pantalla necesita en crudo: no tienen proyección propia porque
      // hasta ahora nadie los usaba en la app de la alumna. `catalogo` está
      // cacheado, así que no es una petición más.
      catalogo(estudio.slug),
      getPagos(estudio.slug),
    ]);
    return {
      clase, reservas, bonos, instructoras, favoritos, clases, pagos,
      spots: payload?.spots, aforoReservas: payload?.aforoReservas,
      // Del mismo payload, 0 peticiones: quién es (el enlace de compartir lleva quién invita), qué vende el estudio
      // («Ver bonos y cuotas» solo si algo la cubre) y los nombres de los tipos (los topes por actividad).
      socioId: payload?.socia?.socio?.id ?? null,
      // Cómo premia el estudio (sus reglas activas): la fila de invitar dice lo que gana, o no sale.
      formasDeGanar: formasDeGanar(payload?.rewardRules ?? []),
      planesTarifa: payload?.planesTarifa ?? [],
      suscripciones: payload?.socia?.suscripciones ?? [],
      // ¿Puede pagar aquí? Cuenta conectada del estudio (la clave pública se mira al pintar).
      stripeAccountId: payload?.studio?.stripeAccountId ?? null,
      // Las condiciones del estudio SOLO si las reescribió (el mismo criterio que la tienda y que el servidor,
      // `exigeAceptacionExplicita`): entonces hay que aceptarlas antes de cobrar.
      textosLegales: (() => {
        const s2 = payload?.studio as { politicaPrivacidad?: string | null; terminosServicio?: string | null } | undefined;
        return s2?.politicaPrivacidad || s2?.terminosServicio ? configLegalDe(payload?.studio, payload?.studio) : null;
      })(),
      recuperaciones: payload?.socia?.recuperaciones ?? [],
      nombresTipo: Object.fromEntries((payload?.tiposClase ?? []).map((t) => [t.id, t.nombre])) as Record<string, string>,
    };
  }, [estudio.slug, claseId]);

  const { data, estado, reintentar, refrescar } = useAsync(cargar, (d) => !d.clase);
  // La hoja de reserva: la MISMA que abre «Reservar» desde la fila del horario (`useHojaReserva` + `HojaReserva`).
  // Tras confirmar relee con `refrescar` (sin esqueleto): con `reintentar` el esqueleto desmontaba la hoja a mitad de la
  // celebración. Una hoja a la vez: al abrir esta se cierra la de la instructora.
  const cerrarInstructora = useCallback(() => setVerInstructora(false), []);
  const hoja = useHojaReserva({ slug: estudio.slug, studioId: estudio.id, online, onCambio: refrescar, alCambiarDeEstado: cerrarInstructora, abiertaAlEmpezar: reservarAlVolver });
  // Aforo en vivo: si alguien reserva, cancela o el estudio quita a una
  // alumna, esta pantalla se entera sola. Sin sondeo: si nadie toca nada,
  // no se pide nada.
  useAforoEnVivoPortal(estudio.slug, estudio.id, refrescar);

  const clase = data?.clase ?? null;

  const inst = data?.instructoras.find((i) => i.id === clase?.instructoraId);
  const disp = clase ? disponibilidad(clase, data?.reservas ?? [], estudio.soportaListaEspera) : 'disponible';
  // RES-11: `disponibilidad()` no sabe nada del reloj. Sobre una clase que ya
  // empezó o terminó ofrecía «Reservar» y el servidor la rechazaba
  // (`sesionYaEmpezada`). Solo se cierra la reserva NUEVA: quien ya tiene su
  // plaza o su sitio en la lista sigue viendo «Gestionar».
  const ahoraMs = useAhoraMs();
  const enCurso = clase ? estaEnCurso(clase, ahoraMs) : false;
  const terminada = clase ? yaTermino(clase, ahoraMs) : false;
  const empezada = enCurso || terminada;
  const yaApuntada = disp === 'reservada' || disp === 'lista-espera' || disp === 'por-aprobar';
  const yaNoSeReserva = empezada && !yaApuntada;
  // Hora fija del estudio: hasta que se abra, el botón espera y dice cuándo, y
  // se enciende solo a la hora exacta (`useAunNoAbre`, un temporizador).
  const aunNoAbre = useAunNoAbre(clase && !yaApuntada ? clase.seAbreEl : null);
  // El que de VERDAD paga esta clase: la cuota que la cubre, si la hay («la mensual gana», como el servidor), o el bono
  // que gastaría. Un plan puede estar acotado a ciertos tipos, y el servidor lo aplica al reservar.
  const bono = clase ? bonoParaClase(data?.bonos ?? [], clase.tipoClaseId, clase.fecha) : null;
  const enEsperaId = disp === 'lista-espera' ? (data?.reservas ?? []).find((r) => r.claseId === claseId && r.estado === 'en-espera')?.id ?? null : null;
  // Lo decide la base (sitio, derecho, orden, plazo; si no le tocara a ella, no sale): aquí solo se le pregunta cuando hay sitio libre.
  const mirarPlaza = enEsperaId && !!clase && clase.plazasLibres > 0 ? enEsperaId : null;
  useEffect(() => {
    if (!mirarPlaza) return;
    let vivo = true;
    void puedeCogerPlaza(estudio.id, mirarPlaza).then((r) => { if (vivo) setPlaza(r && { id: mirarPlaza, paga: r.paga }); });
    return () => { vivo = false; };
  }, [mirarPlaza, estudio.id]);
  const bonoNoCubre = clase ? porQueNoCubreSuBono(data?.bonos ?? [], { tipoClaseId: clase.tipoClaseId, dia: clase.fecha }, hoyISO()) : null;
  const aviso = clase ? avisoCancelacion(clase, estudio.politicaCancelacionHoras) : null;
  const favorita = favoritaLocal ?? (clase ? (data?.favoritos.has(clase.tipoClaseId) ?? false) : false);

  const hoy = hoyISO();
  // Sin nada que la cubra: cuál de los cuatro casos es (P01). Con la misma regla de «exigir plan» que el servidor.
  // Sin plan, una recuperación paga la clase si hay plaza (`evaluar_reserva`, migr 20261020134420): ni «paga» ni
  // «necesitas un bono» para quien tiene recuperaciones. En la espera no pagan (promocionar volvería a pedir el plan).
  const recuperacionesVivas = (data?.recuperaciones ?? []).filter((r) => r.estado === 'DISPONIBLE' && r.caducaEl >= hoy).length;
  const pagaRecuperacion = !!clase && !bono && recuperacionesVivas > 0 && (disp === 'disponible' || disp === 'pocas') && !yaNoSeReserva;
  // Cuota vencida sin pagar (I-021): se le pide pagar esa y no se le ofrece NINGUNA cuota; la clase suelta y los
  // bonos siguen siendo suyos.
  const cuotaPendiente = clase && !bono && !pagaRecuperacion
    ? cuotaSinPagarDeLaClase(data?.pagos ?? [], data?.bonos ?? [], hoy, clase, data?.planesTarifa ?? []) : null;
  // Qué se le vende se decide SIN mirar la clase, como el servidor: debiendo una cuota no se le cobra ninguna, cubra o
  // no esta clase la que debe. El aviso y el botón de pagar sí son de la que la cubre.
  const debeCuota = !!cuotaSinPagar(data?.pagos ?? [], data?.bonos ?? [], hoy);
  const planesQueSeLeVenden = (data?.planesTarifa ?? []).filter((p) => !debeCuota || p.tipo !== 'MENSUAL');
  // La tarjeta «Cómo vienes» afirma que algo suyo la cubre: se le pregunta al servidor, como hace la hoja.
  const { estado: coberturaFicha } = useCoberturaReserva({
    activa: !!data?.socioId && !!bono && !yaNoSeReserva && (disp === 'disponible' || disp === 'pocas' || disp === 'completa' || ((disp === 'lista-espera' || disp === 'por-aprobar') && !empezada)),
    studioId: estudio.id, sesionId: claseId,
  });
  const sinBono = !!clase && !bono && !pagaRecuperacion
    ? sinBonoDeClase(clase, planesQueSeLeVenden, !!data?.stripeAccountId && !!clavePublicableStripe(), { suscripciones: data?.suscripciones ?? [], hoy })
    : null;
  // Sin nada con qué venir y pagable aquí: directamente la «Reserva» de pagar (plaza → cobro → reserva), también con la
  // clase llena (bono + lista de espera). El sitio de la sala se elige allí, en el resumen. Sin ficha en el estudio todavía,
  // primero la hoja de siempre (que la crea) y de ahí a pagar.
  const huecos = clase ? huecosDeClase(data?.spots, data?.aforoReservas, clase.salaId, clase.id) : null;
  const directoAPagar = sinBono?.caso.caso === 'PAGA_AQUI' && !!data?.socioId && !cuotaPendiente;
  // Lo que pide la URL al llegar (`alLlegar`), UNA sola vez y con los datos ya cargados. Se quita de la URL al hacerlo:
  // recargar no lo repite (y el servidor rechazaría igual una segunda reserva de la misma clase).
  const llegadaHecha = useRef(false);
  const [atendida, setAtendida] = useState(false);
  useEffect(() => {
    if (llegadaHecha.current || !alLlegar || !data?.clase) return;
    llegadaHecha.current = true;
    const c = data.clase;
    // Con el historial y no con `router.replace`: ese pide la pantalla otra vez al servidor y, si entretanto se ha publicado
    // otra versión, Next recarga la página entera (en blanco, y sin la hoja que se acaba de abrir). Con `null` el router se
    // entera de la dirección nueva sin pedir nada; con su propio estado, no.
    window.history.replaceState(null, '', href(`/reservar/${c.id}`));
    // «Reserva automática»: el bono recién comprado PARA esta clase la cubre, así que se reserva sin otro toque. Si se ha
    // llenado mientras compraba, a su lista de espera. El servidor decide, como en cualquier reserva.
    // Solo como continuación de una compra hecha aquí por esta cuenta; en cualquier otro caso queda la hoja, con su botón.
    const trasComprar = alLlegar === 'auto' && tomarReservaSola({ studioId: estudio.id, socioId: data.socioId ?? '', claseId: c.id });
    if (trasComprar && bono && !yaNoSeReserva && !yaApuntada) {
      void hoja.confirmar(c.id, null, disp === 'completa' ? 'espera' : 'reservar');
    }
    // El atajo del horario (`?reservar=1`) va a la MISMA pantalla que el botón de aquí: sin nada con qué venir, a pagar.
    const aPagar = alLlegar === 'abrir' && directoAPagar && !yaNoSeReserva && !yaApuntada;
    // Las dos cosas a la vez: si no hay nada que abrir (ya la tiene, acaba de empezar), se ve la ficha, que dice por qué.
    queueMicrotask(() => { setAtendida(true); if (aPagar) { hoja.cerrar(); setPagar(true); } });
  }, [alLlegar, data?.clase, data?.socioId, estudio.id, bono, disp, yaApuntada, yaNoSeReserva, directoAPagar, hoja, href]);

  const cogerPlaza = async (reservaId: string) => {
    setCogiendo(true); setAvisoPlaza(null);
    const r = await cogerPlazaDesdeEspera(estudio.slug, estudio.id, reservaId);
    if (!r.ok) setAvisoPlaza(r.error);
    await refrescar();
    setCogiendo(false);
  };

  if (estado === 'loading') {
    return (
      <StudentShell headerTransparente sinCabecera>
        {directa ? <ReservaCargando onCerrar={alHorario} /> : <FichaCargando />}
      </StudentShell>
    );
  }

  if (estado === 'error' || estado === 'offline' || !clase) {
    // Sin red o con el servidor fallando, la clase no «ha desaparecido»: decirle «puede que se haya cancelado» a quien
    // solo no tiene cobertura la mandaba a buscar otra. Cada caso con su frase.
    return (
      <StudentShell>
        <div className="px" style={{ paddingTop: 12 }}>
          {estado === 'offline' ? <OfflineState cuerpo="Para ver esta clase hace falta conexión. Vuelve a abrirla cuando la tengas." /> : estado === 'error' ? <ErrorState onRetry={reintentar} /> : (
            <ErrorState
              titulo="No encontramos esta clase"
              cuerpo="Puede que se haya cancelado o movido de hora."
              onRetry={reintentar}
            />
          )}
        </div>
      </StudentShell>
    );
  }

  const notaInst = inst ? partesNota(inst.rating, inst.valoraciones) : null;
  const vienesSegunLaApp = comoVienes({
    clase, bonos: data?.bonos ?? [], disp, reservas: data?.reservas ?? [], yaNoSeReserva,
    planesTarifa: planesQueSeLeVenden, nombresTipo: data?.nombresTipo ?? {}, hoy, sinBono: sinBono?.caso ?? null,
    recuperaciones: pagaRecuperacion ? recuperacionesVivas : 0,
  });
  // Sin nada que comprar y con una cuota sin pagar, el motivo es la deuda: ni «se consigue en recepción» ni «solo con bono».
  // Con su plaza o su sitio en la espera ya no está intentando venir: la tarjeta cuenta lo que tiene.
  const deudaEnFicha = cuotaPendiente && !yaNoSeReserva && !yaApuntada
    && sinBono?.caso.caso === 'PIDE_BONO_EN_ESTUDIO' && sinBono.caso.motivo !== 'precio-especial' ? cuotaPendiente : null;
  const vienes = deudaEnFicha
    ? { caso: 'sin-nada' as const, titulo: 'Tienes tu cuota sin pagar', detalle: textoCuotaSinPagar(deudaEnFicha, { conPago: true }), tono: 'bloqueo' as const }
    : conLoQueDiceElServidor(vienesSegunLaApp, coberturaFicha, disp === 'lista-espera' || disp === 'por-aprobar');
  // Con bono, «Reservar las próximas» va dentro de su tarjeta; si no, «Clase fija» es una sección más de la ficha. El
  // interruptor no se mueve al tocarlo: abre lo que toque y sigue lo que conteste el servidor. Se carga aparte: no frena la reserva.
  const autoEnElBono = vienes?.caso === 'bono';
  const autoReservable = (embebido: boolean) => (
    <AutoReservable
      claseId={clase.id} fecha={clase.fecha} hora={clase.hora} salaId={clase.salaId} tipoClaseId={clase.tipoClaseId}
      ventanaCancelacionHoras={clase.ventanaCancelacionHoras ?? estudio.politicaCancelacionHoras}
      onCambio={refrescar} embebido={embebido} marco="ficha"
    />
  );
  // Viene con su cuota, con un plan sin límite o con su clase fija: ninguna sesión que devolver al cancelar.
  // En la espera el servidor no nombra pagador: si trae aviso, puede que se descuente de un bono.
  const cubre = coberturaFicha.fase === 'lista' && coberturaFicha.cobertura.puede ? coberturaFicha.cobertura : null;
  const puedeGastarSesion = cubre?.paga.origen === 'bono' || !!cubre?.avisoEspera;
  // Ya en la lista, o pendiente de confirmar, no se ha gastado nada: salir no puede «no devolver» ninguna sesión.
  const noGastaSesion = disp === 'lista-espera' || disp === 'por-aprobar' || (!puedeGastarSesion && (vienes?.caso === 'clase-fija' || vienes?.caso === 'cuota'
    || vienes?.caso === 'ilimitado' || (!!bono && !Number.isFinite(bono.creditosTotales))));
  const donde = textoDonde(estudio, clase.sala);
  const abrirReserva = () => { if (directoAPagar) { hoja.cerrar(); setPagar(true); } else hoja.abrir(); };
  // «Cómo llegar» abre Mapas con la MISMA búsqueda que la tarjeta de Inicio (`consultaMapa`). Sin dirección no se pinta.
  const comoLlegar = () => window.open(urlComoLlegar(consultaMapa(estudio.direccion, estudio.ciudad), estudio.nombre, navigator.userAgent), '_blank', 'noopener');
  const suave = etiquetaAperturaSuave(clase.inicio, estudio.aperturaSuaveHasta);
  const premio = premioPorInvitar(data?.formasDeGanar ?? [], nombreCreditos(estudio.creditosNombre));

  // Solo las que sirven para ESTA clase, como en la «Reserva» y en «Ver todo».
  const planes = planesQueSeLeVenden.filter((p) => tarifaALaVista(p) && planCubreTipoClase(p, clase.tipoClaseId));
  // Cinco y «Ver todo», con la clase suelta la última: el mismo orden que en la «Reserva».
  const planSuelto = planes.find((p) => p.tipo === 'PUNTUAL');
  const planesALaVista = planSuelto ? [...planes.filter((p) => p !== planSuelto).slice(0, 4), planSuelto] : planes.slice(0, 5);
  // Pudiendo pagar aquí, lo dicen las propias membresías (con su precio y «Ver todo») y el botón de abajo, que abre el
  // pago. «Sin membresía para esta clase · desde 15 €» encima y la lista de precios al final eran lo mismo tres veces.
  const loDicenLasMembresias = sinBono?.caso.caso === 'PAGA_AQUI' && !yaNoSeReserva && planes.length > 0;

  // Lo que dice y hace la ficha además de presentar la clase: igual en los dos diseños.
  const comoVienesCaja = (
          <ComoVienes vista={vienes} claseId={clase.id}
            onVerOpciones={sinBono?.caso.caso === 'PAGA_AQUI' && !yaNoSeReserva && (disp === 'disponible' || disp === 'pocas' || disp === 'completa') ? abrirReserva : undefined}>
            {/* Con bono, «Reservar las próximas» va DENTRO de la tarjeta del bono: una tarjeta, no tres menciones. */}
            {autoEnElBono && autoReservable(true)}
          </ComoVienes>
  );
  const extras = (
    <>
          {/* Apertura suave: solo avisa. Una fundadora o invitada sí puede
              reservarla; eso lo decide el servidor (crearReservaPublica). */}
          {suave && <p style={{ fontSize: 'var(--t-small)', fontWeight: 700, color: 'var(--foreground)', margin: 0 }}>{suave}</p>}

          {/* Lo que ya dice «Cómo vienes» no se repite (`pagoCortoSobra`). Sin plan exigido y sin nada que cobrar
              (`RESERVA_SIN_PAGAR`) tampoco: «Solo con bono» mentiría. Ni donde lo que se vende es una cuota. */}
          {!pagoCortoSobra(vienes) && !loDicenLasMembresias && sinBono?.caso.caso !== 'RESERVA_SIN_PAGAR' && !sinBono?.opciones.cuota && !deudaEnFicha && (
            <p data-testid="pago-corto" style={{ margin: 0, fontSize: 'var(--t-small)', color: 'var(--muted-foreground)' }}>
              {textoPagoCorto(clase, bono)}
            </p>
          )}

          {(aviso || clase.creditosAlAsistir != null) && <div className="card" style={{ padding: '2px 16px' }}>
            {aviso && <FilaDato icono="reloj" fila="cancelacion">{textoCancelacion(aviso, { gastaSesion: !noGastaSesion && !estudio.devuelveBonoTarde })}</FilaDato>}
            {/* Lo que da venir a ESTA clase, solo si el estudio premia la asistencia. Se gana al registrar la asistencia,
                no al reservar. */}
            {clase.creditosAlAsistir != null && (
              <FilaDato icono="estrella" fila="creditos">{textoCreditosAlAsistir(clase.creditosAlAsistir, nombreCreditos(estudio.creditosNombre))}</FilaDato>
            )}
          </div>}
          {data?.socioId && !empezada && <QuienVa sesionId={clase.id} />}
          {/* Invitar a una amiga a ESTA clase, con lo que gana: solo si el estudio premia invitar y la clase no ha
              empezado (el enlace la ofrecería con «Reservar mi plaza» y el servidor la rechazaría). */}
          {premio && !empezada && <InvitarAClaseFila clase={clase} socioId={data?.socioId ?? null} premio={premio} />}

          {/* Una duda sobre la clase: al estudio, por la bandeja de siempre (la misma de Perfil → «Escribir al estudio»). */}
          <Link href={href('/mensajes')} className="card card--tap" data-testid="escribe-al-estudio" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px' }}>
            <span aria-hidden style={{ display: 'flex', color: 'var(--accent)' }}><Icono nombre="mensaje" tamano={20} /></span>
            <span className="t-small" style={{ flex: 1, minWidth: 0 }}>¿Dudas sobre esta clase? <b>Escribe al estudio</b></span>
            <span aria-hidden className="t-faint" style={{ display: 'flex' }}><Icono nombre="chevron-derecha" tamano={18} /></span>
          </Link>

          {!online && <OfflineState cuerpo="Puedes ver la clase, pero reservar necesita conexión." />}
    </>
  );

  // Lo que tapa la ficha entera: la hoja de pagar o la de reservar con lo que tiene.
  // Esta última, sin pasar ni un fotograma por ella cuando se va directa a pagar. Pero con la reserva ya enviada se queda:
  // quien gasta su última clase pasa a `directoAPagar` al releer, y se desmontaba la confirmación antes de leerla.
  const conHojaReserva = !directoAPagar || (hoja.bk !== 'idle' && hoja.bk !== 'reviewing');
  const tapada = !!pagar || (conHojaReserva && hoja.bk !== 'idle');

  // La foto sube hasta arriba (`headerTransparente`) y SIN la barra del estudio (decisión del fundador, 6-oct-2026):
  // encima solo va una fila, volver · favorita · compartir, y se queda quieta al bajar.
  const ficha = (
    <>
      <FichaClaseHero
        clase={clase} tapada={tapada}
        derecha={(
          <>
            <FavoritoButton slug={estudio.slug} studioId={estudio.id} tipoClaseId={clase.tipoClaseId} marcada={favorita} onCambio={setFavoritaLocal} />
            {/* Una clase ya empezada no se ofrece a nadie: el enlace la abriría con «Reservar mi plaza» y el servidor la
                rechazaría. */}
            {!empezada && <CompartirClase clase={clase} socioId={data?.socioId ?? null} />}
          </>
        )}
      />

      {/* Dos bloques y no una lista plana: en escritorio cada uno es una columna. En el móvil van uno debajo del otro, en
          el orden de la referencia: datos, mapa, quién la da, el estudio, la descripción y con qué se viene.
          El margen de abajo deja leer y tocar lo último por encima de la barra fija de «Reservar». */}
      <div className="ficha va-detras">
          <div data-bloque="a">
          <p className="ficha__antetitulo">Clase | Presencial</p>
          <div className="ficha__nombre">
            {clase.logoUrl && (
              <span aria-hidden data-testid="logo-clase" style={{ flexShrink: 0, width: 32, height: 32, borderRadius: 8, background: `url(${clase.logoUrl}) center/cover`, border: '1px solid var(--border)' }} />
            )}
            <h1 className="ficha__titulo">{clase.nombre}</h1>
          </div>
          <ul className="ficha__datos" data-testid="meta-ficha">
            <li data-fila="cuando"><Icono nombre="dia" tamano={20} />{textoCuando(clase)}</li>
            <li data-fila="duracion"><Icono nombre="reloj" tamano={20} />Duración: {clase.duracionMin} min</li>
            <li data-fila="donde">
              <Icono nombre="ubicacion" tamano={20} />
              {/* La dirección es el propio enlace a Mapas, como el mapa de debajo. */}
              {donde.sub
                ? <button type="button" className="ficha__direccion" onClick={comoLlegar}>{donde.linea}, {donde.sub}<span className="sr-only">. Cómo llegar</span></button>
                : <span>{donde.linea}</span>}
            </li>
            {/* En vivo con el aforo. Con la clase empezada o terminada, solo el aforo (RES-11). */}
            <li data-fila="plazas"><Icono nombre="plazas" tamano={20} />{textoPlazas(clase.capacidad, clase.plazasLibres, empezada)}</li>
          </ul>
          {donde.sub && (
            <MapaFicha estudio={estudio} alTocar={comoLlegar} />
          )}
          {inst && (
            <section>
              <h2>Instructor</h2>
              <button type="button" className="ficha__fila" data-testid="fila-instructora" onClick={() => setVerInstructora(true)}>
                <CaraInstructora i={inst} lado={32} />
                {/* La nota solo se publica con 5 alumnas distintas (`agregadoPublicable`, para que la instructora
                    no sepa quién puntuó qué). Hasta entonces, solo su nombre: que aún no hay nota se dice a un lector. */}
                <span>{inst.nombre}{notaInst
                  ? <small data-testid="nota-instructora"> ★ {notaInst.valor} {notaInst.votos}</small>
                  : <span className="sr-only" data-testid="nota-instructora-pendiente"> · Aún sin valoraciones</span>}</span>
              </button>
            </section>
          )}
          <section>
            <h2>Negocio anfitrión</h2>
            <Link href={href('')} className="ficha__fila">
              <span className="ficha__logo" aria-hidden><MarcaEstudio iconoUrl={estudio.iconoMarcaUrl} logoUrl={estudio.logoUrl} nombre={estudio.nombre} flotando={false} /></span>
              <span>{estudio.nombre}</span>
            </Link>
          </section>
          {clase.descripcion?.trim() && <section><h2>Descripción</h2><p>{clase.descripcion}</p></section>}
          {/* Con qué viene y, si la clase se repite, hacerla su clase fija: juntas y justo antes de lo que se puede comprar. */}
          {!(loDicenLasMembresias && vienes?.caso === 'sin-nada') && comoVienesCaja}
          {!autoEnElBono && autoReservable(false)}
          {planes.length > 0 && (
            <section>
              <div className="ficha__cabeza"><h2>Membresías disponibles</h2><Link href={`${href('/comprar')}?para=${encodeURIComponent(clase.id)}`}>Ver todo</Link></div>
              <ul className="ficha__chips" data-testid="membresias-de-la-clase">
                {planesALaVista.map((p) => <li key={p.id}>{p.nombre} <small>{p.tipo === 'MENSUAL' ? precioDeCuota(p.precio, p.periodicidadMeses ?? 1) : euros(p.precio)}</small></li>)}
              </ul>
            </section>
          )}
          <section>
            <h2>Etiquetas</h2>
            <ul aria-label="Nivel y objetivos" data-testid="etiquetas-clase" className="ficha__chips">
              <li>{antetituloClase(clase.nivel)}</li>
              {(clase.objetivos ?? []).map((o) => <li key={o}>{etiquetaObjetivo(o)}</li>)}
            </ul>
          </section>
          </div>
          <div className="ficha__extras" data-bloque="b">{extras}</div>
        </div>

      {/* La acción, siempre abajo: una barra a sangre con su línea, no un botón flotando sobre el texto (`.cta-flotante`). */}
      <div className="cta-flotante va-detras">
        {yaNoSeReserva ? (
          <Button full disabled data-testid="reserva-cerrada">
            {enCurso ? 'La clase ya ha empezado' : 'La clase ya ha terminado'}
          </Button>
        ) : aunNoAbre ? (
          <Button full disabled data-testid="reserva-aun-no-abre">
            {etiquetaSeAbre(aunNoAbre)}
          </Button>
        ) : (
          <>
          {mirarPlaza && plaza?.id === mirarPlaza && (
            <div className="mb-2">
              <Button full loading={cogiendo} disabled={!online} data-testid="coger-plaza" onClick={() => void cogerPlaza(mirarPlaza)}>Coger la plaza libre</Button>
              <p className="note mt-1">{plaza.paga ? `Gasta una clase de ${plaza.paga}.` : 'No gasta tu clase suelta.'}</p>
              {avisoPlaza && <p role="status" className="note note--warn mt-1">{avisoPlaza}</p>}
            </div>
          )}
          <BookingButton
            estado={disp}
            online={online}
            onReservar={abrirReserva}
            onEspera={abrirReserva}
            onCancelar={() => router.push(href('/mis-reservas'))}
          />
          </>
        )}
      </div>

      {/* Solo montada abierta: cerrada no deja un diálogo vacío en el DOM detrás de la hoja de reserva (que es la última). */}
      {verInstructora && (
        <InstructoraSheet
          instructora={inst ?? null} clases={data?.clases ?? []} reservas={data?.reservas ?? []} soportaEspera={estudio.soportaListaEspera} href={href}
          open={verInstructora} onClose={() => setVerInstructora(false)}
        />
      )}

    </>
  );

  return (
    <StudentShell headerTransparente sinCabecera>
      {/* Entrando directa, debajo no hay nada mientras la «Reserva» lo tapa. Atendida la llegada y sin nada encima (clase ya
          reservada, empezada, o el bono gastado mientras tanto), la ficha: nunca un «cargando» sin final. */}
      {!directa || (atendida && !tapada) ? ficha : !tapada && <ReservaCargando onCerrar={alHorario} />}

      {conHojaReserva && <HojaReserva
        hoja={hoja}
        clase={clase}
        instructora={inst}
        disp={disp}
        bono={bono}
        bonoNoCubre={bonoNoCubre}
        politicaHoras={aviso?.horasVentana ?? estudio.politicaCancelacionHoras}
        huecos={huecos}
        yaEmpezo={empezada}
        contexto={directa ? 'fila' : 'ficha'}
        directa={directa}
        onCerrar={directa ? alHorario : undefined}
        sinBono={sinBono?.caso ?? null}
        pagaRecuperacion={pagaRecuperacion}
        cuotaPendiente={cuotaPendiente}
        onFicha={refrescar}
        // Con la reserva de camino no se abre la de pagar encima (el aforo en vivo puede dar su bono por gastado antes).
        onVerOpciones={() => { if (hoja.bk === 'submitting') return; hoja.cerrar(); setPagar(true); }}
      />}

      {pagar && (
        <HojaPagarYReservar
          slug={estudio.slug}
          studioId={estudio.id}
          socioId={data?.socioId ?? null}
          clase={{
            id: clase.id, nombre: clase.nombre, fecha: clase.fecha, hora: clase.hora, duracionMin: clase.duracionMin,
            instructora: inst?.nombre ?? null, lugar: donde.linea, foto: clase.fotoUrl ?? null, quien: inst ?? null,
            plazoEsperaMin: clase.plazoEsperaMin, requiereAprobacion: clase.requiereAprobacion,
          }}
          huecos={huecos}
          planes={planesQueSeLeVenden}
          stripeAccountId={data?.stripeAccountId ?? null}
          textosLegales={data?.textosLegales ?? null}
          onCerrar={cerrarPago}
          atrasRef={atrasDeLaHoja}
          directa={directa}
          franja={{ salaId: clase.salaId, tipoClaseId: clase.tipoClaseId, ventanaCancelacionHoras: clase.ventanaCancelacionHoras ?? estudio.politicaCancelacionHoras }}
          cancelacion={aviso ? textoCancelacion(aviso, { gastaSesion: !estudio.devuelveBonoTarde }) : null}
          onReservada={() => void refrescar()}
          onSesionCaducada={() => router.replace(href('/acceso/login'))}
          onSegundoPaso={() => router.replace(`${href('/acceso/dos-pasos')}?next=${encodeURIComponent(href(`/reservar/${clase.id}`))}`)}
          hrefPagos={href('/pagos')}
          hrefMisReservas={href('/mis-reservas')}
          hrefMensajes={href('/mensajes')}
        />
      )}
    </StudentShell>
  );
}
