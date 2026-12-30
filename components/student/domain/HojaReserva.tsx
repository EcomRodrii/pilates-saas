'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import type { CuotaSinPagar } from '@/lib/student/mi-plan-vista';
import type { Bono, BookingState, Clase, Disponibilidad, Instructora } from '@/lib/student/tipos';
import type { HojaReservaControl, ModoHoja } from '@/lib/student/use-hoja-reserva';
import { comoSePaga, esCuota, notaSinBono, type ComoVieneSinBono } from '@/lib/student/como-se-paga';
import { textoCuotaSinPagar } from '@/lib/student/como-viene-sin-bono';
import { euros, precioClaseTexto } from '@/lib/student/formato';
import { Sheet } from '@/components/student/ui/Sheet';
import { Button } from '@/components/student/ui/Button';
import { BookingStatus } from '@/components/student/domain/BookingStatus';
import { OfertaAvisosTrasReserva } from '@/components/student/domain/OfertaAvisosTrasReserva';
import { PlazaEnLaReserva, type Huecos } from '@/components/student/domain/ElegirHueco';
import { pideHueco, SIN_MAS_PLAZAS } from '@/lib/student/huecos-sala';
import { InvitarAClaseFila } from '@/components/student/domain/CompartirClase';
import { useSesionStudent } from '@/lib/student/sesion';
import { ConAlta } from '@/components/student/domain/useAltaAlReservar';
import { Plegable, TarjetaClase } from '@/components/student/domain/ReservaKit';
import { AutoReservable } from '@/components/student/domain/AutoReservable';
import { ClaseFijaEnLaReserva } from '@/components/student/domain/ClaseFijaEnLaReserva';
import { TEXTOS_PLAZA_FIJA as T } from '@/lib/student/plaza-fija-textos';
import { saldoBono } from '@/lib/student/saldo-bono';
import { textoDonde } from '@/lib/student/ficha-clase-textos';
import { textoEsperaConBono, textoListaEspera } from '@/lib/student/texto-espera';
import { avisoDeEspera, vistaCobertura } from '@/lib/student/cobertura-reserva';
import { useCoberturaReserva } from '@/lib/student/use-cobertura-reserva';
import { seArreglaComprandoPorCodigo } from '@/lib/student/reserva-acciones';

/**
 * La hoja de reserva: la de la ficha de la clase, y la que abre «Reservar» desde la fila del horario. Una sola, para
 * que las dos digan lo mismo y vayan por el mismo POST.
 *
 * `contexto` decide solo a dónde llevan los botones del final: desde la ficha, «Volver a la clase» cierra y «Ver mis
 * reservas» navega; desde la fila, «Seguir en el horario» cierra y «Ver mis reservas» navega.
 */
export function HojaReserva({
  hoja, clase, desaparecida = false, instructora, disp, bono, bonoNoCubre, politicaHoras, huecos = null, yaEmpezo, contexto,
  sinBono = null, onVerOpciones, pagaRecuperacion = false, onFicha, cuotaPendiente = null, directa = false, onCerrar,
}: {
  hoja: HojaReservaControl;
  /** La clase que se pinta: la de los datos vivos o, si ha desaparecido, la última conocida. */
  clase: Clase;
  /** La clase ya no está en los datos (cancelada, movida): se pinta la última conocida y no se deja confirmar. */
  desaparecida?: boolean;
  instructora?: Instructora;
  disp: Disponibilidad;
  bono: Bono | null;
  /** Por qué sus bonos no pagan esta clase (`porQueNoCubreSuBono`). */
  bonoNoCubre: string | null;
  /** La ventana de cancelación YA resuelta (tipo ?? estudio). */
  politicaHoras: number;
  /** Los sitios de la sala, si los tiene (solo la ficha deja elegir sitio). */
  huecos?: Huecos | null;
  /** La clase ha empezado con la hoja abierta: ya no se puede reservar (el servidor la rechazaría). */
  yaEmpezo: boolean;
  contexto: 'ficha' | 'fila';
  /**
   * Sin nada que cubra la clase, cuál de los cuatro casos es (`comoVieneSinBono`, P01). `null` = no se sabe (payload
   * sin el ajuste de «exigir plan»): la hoja hace lo de siempre y decide el servidor.
   */
  sinBono?: ComoVieneSinBono | null;
  /** Sin plan, la paga una de sus recuperaciones (migr 20261020134420): se reserva sin pagar, y lo dice. */
  pagaRecuperacion?: boolean;
  /**
   * «Ver cómo venir»: a las opciones de pago de ESTA clase. Abre la hoja de pagar y reservar (P06), donde también se elige
   * el sitio de la sala.
   */
  onVerOpciones?: () => void;
  /** Su cuota vencida y sin pagar (`cuotaSinPagar`): donde se ofrecería comprar, se ofrece pagar ESA. */
  cuotaPendiente?: CuotaSinPagar | null;
  /** Se acaba de crear su ficha en el estudio: la pantalla relee sus datos. */
  onFicha?: () => unknown;
  /** Ha llegado con la navegación, sin ficha debajo (desde el horario): la mueve la página, no ella. */
  directa?: boolean;
  /** Cerrar no deja en lo de debajo: devuelve a donde estaba. Sin él, solo se cierra la hoja. */
  onCerrar?: () => void;
}) {
  const router = useRouter();
  const href = usePortalHref();
  const { estudio } = useEstudio();
  const { socia: sesion } = useSesionStudent(estudio.slug);
  // El sitio elegido en la sala; si alguien se lo queda antes, deja de estar elegido.
  const [plaza, setPlaza] = useState<string | null>(null);
  const [eligiendoPlaza, setEligiendoPlaza] = useState(false);
  const [marcarPlaza, setMarcarPlaza] = useState(false);
  const [sinMasPlazas, setSinMasPlazas] = useState(false);
  const hueco = plaza && !huecos?.ocupados.has(plaza) ? plaza : null;
  const { bk, desenlace, modoEnviado } = hoja;
  // De ESTA reserva: al cerrar la hoja (que se reutiliza entre clases), o si el servidor dice que ese sitio ya no está, se olvida.
  if (plaza && (bk === 'idle' || desenlace?.acciones?.includes('elegir_otro_sitio'))) setPlaza(null);
  if (bk === 'idle' && marcarPlaza) setMarcarPlaza(false);
  if (bk === 'idle' && sinMasPlazas) setSinMasPlazas(false);
  if (bk === 'idle' && eligiendoPlaza) setEligiendoPlaza(false);
  // «Clase fija», elegida aquí y activada con la plaza ya confirmada. De esta reserva: al cerrarse la hoja, se olvida.
  const [quiereFija, setQuiereFija] = useState(false);
  if (quiereFija && bk === 'idle') setQuiereFija(false);
  // La salida de la alumna (✕, «Cerrar», «Volver al horario»). Pasar de aquí a otra hoja sigue siendo `hoja.cerrar`.
  const cerrar = onCerrar ?? hoja.cerrar;

  // Mientras envía, el modo con el que se envió: el aforo en vivo puede traer SU propia reserva y llenar la clase.
  const modo: ModoHoja = bk === 'submitting' && modoEnviado ? modoEnviado : disp === 'completa' ? 'espera' : 'reservar';
  const enEspera = modo === 'espera';
  const abierta = bk !== 'idle';
  const esFinal = abierta && bk !== 'reviewing' && bk !== 'submitting';
  // La app cree que algo la cubre: se le pregunta al servidor qué pagaría de verdad (topes, pausa, baja, bono de respaldo).
  // Sin mirar la sesión del navegador: un bono solo llega con datos autenticados, y quién es lo decide el servidor.
  const { estado: cobertura, recomprobar } = useCoberturaReserva({
    activa: (bk === 'reviewing' || bk === 'submitting') && !desaparecida && !yaEmpezo && (!!bono || pagaRecuperacion),
    studioId: estudio.id, sesionId: clase.id,
  });
  // Antes de enviar se vuelve a preguntar; mientras, la hoja no se cierra (la reserva saldría igual).
  const [revisando, setRevisando] = useState(false);
  const [pagoCambiado, setPagoCambiado] = useState(false);
  // La hoja se reutiliza entre clases: el aviso es de esta.
  if (pagoCambiado && bk === 'idle') setPagoCambiado(false);
  // Lo que se avisó al apuntarse a la espera: el mensaje de después no puede prometer lo contrario.
  const [avisoApuntada, setAvisoApuntada] = useState<string | null>(null);
  if (avisoApuntada && bk === 'idle') setAvisoApuntada(null);
  const confirmar = async (spot: string | null) => {
    setRevisando(true);
    const sigue = await recomprobar();
    setRevisando(false);
    setPagoCambiado(!sigue);
    setAvisoApuntada(sigue ? avisoDeEspera(cobertura) : null);
    if (sigue) await hoja.confirmar(clase.id, spot, modo);
  };
  // La plaza va en esta misma pantalla, como en la de pagar. Con sitios libres hay que elegir uno; en la espera, no hay cuál.
  const conPlaza = pideHueco(huecos) && !enEspera && !desaparecida && !yaEmpezo;
  if (eligiendoPlaza && !conPlaza) setEligiendoPlaza(false);
  /** ¿Falta elegir plaza? Lo marca en rojo y la lleva a la vista. */
  const pedirPlaza = () => {
    // Tenía una y se la han quitado, sin otra que elegir: se le dice y decide con el siguiente toque.
    if (!conPlaza && !enEspera && plaza && !hueco) { setPlaza(null); setSinMasPlazas(true); return true; }
    if (!conPlaza || hueco) return false;
    setMarcarPlaza(true);
    document.querySelector('[data-pide="plaza"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return true;
  };
  // Solo cuenta si NADA cubre la clase: con bono o cuota, la hoja de siempre.
  const caso = bono ? null : sinBono;
  const nota = !bono && pagaRecuperacion && !enEspera
    ? { texto: 'Usas una de tus recuperaciones', tono: 'ok' as const }
    : caso ? notaSinBono(caso, bonoNoCubre) : null;
  // Con el plan exigido, ni reservar ni apuntarse a la espera sin algo que la cubra: el servidor lo rechazaría
  // (`evaluar_reserva` corta en «sin-plan» antes de mirar el aforo). No se ofrece un botón que va a decir que no.
  const exigePlanSinBono = caso?.caso === 'PAGA_AQUI' || caso?.caso === 'PIDE_BONO_EN_ESTUDIO';
  // Sin nada que la cubra, sin saber el caso y sin precio suelto: solo se viene con bono o cuota.
  const soloConPlan = !bono && !caso && !pagaRecuperacion && clase.sinPrecioSuelto === true && !enEspera;
  // El muro de «necesitas un bono» sin forma de pagarlo aquí: ahí solo se cierra, no hay nada que aceptar.
  // Sin nada con qué venir y pagable aquí, «Ver cómo venir» lleva a la pantalla de pagar: con plaza, paga y reserva;
  // con la clase llena, compra un bono y se apunta a la lista de espera.
  const vaAPagar = caso?.caso === 'PAGA_AQUI' && !!onVerOpciones;
  const exigeSinPago = exigePlanSinBono && !vaAPagar;
  // En esta hoja no se cobra el precio de otro plan: primero se elige una opción de pago.
  const sinCargo = enEspera || !!bono || pagaRecuperacion || caso?.caso === 'RESERVA_SIN_PAGAR';
  const mostrarImporte = !desaparecida && !yaEmpezo && !exigePlanSinBono && !soloConPlan;
  const importe = sinCargo ? euros(0) : precioClaseTexto(clase);
  const rotuloImporte = sinCargo ? 'A pagar hoy' : caso?.caso === 'PAGA_EN_ESTUDIO' ? 'A pagar en el estudio' : 'Precio de la clase';

  // Con la cuota sin pagar no se le vende otra igual: se le dice y paga la que debe.
  const debe = !bono && !pagaRecuperacion ? cuotaPendiente : null;
  const pagarLaDebida = (otras: (() => void) | null) => debe && (
    <div className="reserva__pie">
      <p role="status" className="note note--warn" data-testid="cuota-sin-pagar">
        {textoCuotaSinPagar(debe)}
      </p>
      {debe.pagaElla && <Button full onClick={() => { hoja.cerrar(); router.push(href('/pagos')); }}>Pagar mi cuota</Button>}
      {otras && <Button full variant="secondary" onClick={otras}>Ver otras formas de venir</Button>}
      <Button full variant="secondary" onClick={cerrar}>Cerrar</Button>
    </div>
  );

  // «Comprar» tras un «necesitas un plan» del servidor: a la pantalla de pagar ESTA clase (desde la ficha, la de encima;
  // desde el horario, la ficha con `?pagar=1`), no a la tienda.
  const irAPagar = () => {
    if (onVerOpciones) { hoja.cerrar(); onVerOpciones(); return; }
    router.push(`${href(`/reservar/${encodeURIComponent(clase.id)}`)}?pagar=1`);
  };

  const finalizar = () => {
    if (bk === 'session-expired') { router.push(href('/acceso/login')); return; }
    // Desde la ficha, «Ver mis reservas» lleva a Mis clases; desde la fila, «Seguir en el horario» solo cierra.
    if ((bk === 'confirmed' || bk === 'waitlisted') && contexto === 'ficha') { router.push(href('/mis-reservas')); return; }
    cerrar();
  };

  // ── El diseño nuevo: la MISMA pantalla «Reserva» que la de pagar (`HojaPagarYReservar`), a pantalla completa ──────
  const donde = textoDonde(estudio, clase.sala);
    const saldo = bono && !esCuota(bono) ? saldoBono(bono) : null;
    // Cómo viene, en una «píldora» como las opciones de pago: con lo que tiene, nada que elegir.
    const como = bono
      ? {
        nombre: bono.nombre,
        detalle: esCuota(bono) ? 'Incluida en tu cuota'
          : saldo && !saldo.ilimitado ? `Te ${saldo.quedan === 1 ? 'queda 1 clase' : `quedan ${saldo.quedan} clases`}${enEspera ? '' : '; esta gasta 1'}` : 'Con tu bono',
      }
      : pagaRecuperacion && !enEspera ? { nombre: 'Una recuperación', detalle: 'Usas una de tus recuperaciones: no pagas nada' }
        : caso?.caso === 'PAGA_EN_ESTUDIO' ? { nombre: 'En el estudio', detalle: `Pagas ${euros(caso.importe)} al llegar` }
          : caso?.caso === 'RESERVA_SIN_PAGAR' ? { nombre: 'Sin pagar ahora', detalle: 'Reservas sin pagar nada' }
            : null;
    const vista = vistaCobertura(cobertura, {
      hora: clase.hora, nombre: como?.nombre ?? '', visto: bono ? (esCuota(bono) ? 'cuota' : 'bono') : 'recuperacion',
      quedan: saldo && !saldo.ilimitado ? saldo.quedan : null,
    });
    // Con la plaza liberada saliendo distinta (bono, recuperación o sin plaza) lo dice la nota de la espera, no esta fila.
    const avisoEspera = enEspera ? avisoDeEspera(cobertura) : null;
    const comoVisto = avisoEspera ? null : vista?.tipo === 'como' && vista.nombre ? { nombre: vista.nombre, detalle: vista.detalle } : como;
    // Solo al revisar: con la reserva ya en curso manda su resultado.
    const rechazo = vista?.tipo === 'rechazo' && bk === 'reviewing' ? vista : null;
    const comprobando = cobertura.fase === 'comprobando';
    return (
      <ConAlta onFicha={onFicha}>{(alta) => {
        const accion = desaparecida ? (
          <p role="status" className="note note--warn">Esta clase ya no está en el horario: puede que se haya cancelado o movido de hora.</p>
        ) : yaEmpezo && bk !== 'submitting' ? (
          <Button full disabled>La clase ya ha empezado</Button>
        ) : debe && (clase.exigePlan === true || exigePlanSinBono || soloConPlan || (rechazo && seArreglaComprandoPorCodigo(rechazo.codigo))) ? (
          // Lo demás (suelta, bonos) solo desde la ficha, donde las opciones ya van sin ninguna cuota.
          pagarLaDebida(vaAPagar ? () => void alta.conFicha(() => onVerOpciones!()) : null)
        ) : rechazo ? (
          // Si se arregla comprando, se ofrece aquí lo mismo que ofrecía el rechazo al confirmar.
          <div className="reserva__pie">
            {seArreglaComprandoPorCodigo(rechazo.codigo) && <Button full data-testid="ver-opciones" onClick={irAPagar}>Ver opciones</Button>}
            <Button full variant="secondary" onClick={cerrar}>Cerrar</Button>
          </div>
        ) : vaAPagar && caso?.caso === 'PAGA_AQUI' ? (
          <Button full loading={alta.ocupado} onClick={() => void alta.conFicha(() => onVerOpciones!())} data-testid="ver-como-venir">
            {enEspera ? 'Ver membresías y apuntarme' : `Ver cómo venir · desde ${euros(caso.desde)}`}
          </Button>
        ) : exigePlanSinBono ? (
          <Button full variant="secondary" onClick={cerrar}>Cerrar</Button>
        ) : soloConPlan ? (
          <div className="reserva__pie">
            <Button full data-testid="ver-opciones" onClick={irAPagar}>Ver opciones</Button>
            <Button full variant="secondary" loading={alta.ocupado || bk === 'submitting' || revisando} onClick={() => { if (!pedirPlaza()) void alta.conFicha(() => confirmar(hueco)); }}>
              {`Confirmar ${clase.hora} igualmente`}
            </Button>
          </div>
        ) : (
          <div className="reserva__pie-fila">
            {mostrarImporte && !(vista?.tipo === 'como' && !vista.gratis) && <span className="reserva__precio t-num" aria-label={`${rotuloImporte}: ${importe}`}>{importe}</span>}
            <Button
              loading={alta.ocupado || bk === 'submitting' || comprobando || revisando}
              onClick={() => { if (!pedirPlaza()) void alta.conFicha(() => confirmar(enEspera ? null : hueco)); }}
            >
              {enEspera
                ? 'Unirme a la lista de espera'
                : vista?.tipo === 'como' && vista.boton ? vista.boton
                : caso?.caso === 'PAGA_EN_ESTUDIO'
                  ? 'Reservar · pagas en el estudio'
                  : caso?.caso === 'RESERVA_SIN_PAGAR'
                    ? `Confirmar ${clase.hora}`
                    : `Confirmar ${clase.hora}${bono ? (esCuota(bono) ? ' con tu cuota' : ' con bono') : ` · ${precioClaseTexto(clase)}`}`}
            </Button>
          </div>
        );
        return (
          <Sheet
            open={abierta} onClose={revisando || alta.enCurso ? () => {} : cerrar} label="Reservar clase"
            completa={{ titulo: 'Reserva', directa, sinCerrar: bk === 'submitting' || revisando || alta.enCurso, pie: bk === 'reviewing' || bk === 'submitting' ? accion : undefined }}
          >
            <div className="reserva">
              <TarjetaClase clase={{
                id: clase.id, nombre: clase.nombre, fecha: clase.fecha, hora: clase.hora, duracionMin: clase.duracionMin,
                instructora: instructora?.nombre ?? null, lugar: donde.linea, foto: clase.fotoUrl ?? null, quien: instructora ?? null,
              }} />
              {(bk === 'reviewing' || bk === 'submitting') ? (
                <div className="reserva__fase a-fade" data-testid="reserva-con-lo-que-tiene">
                  <h3 className="sr-only">{enEspera ? 'Clase llena: lista de espera' : 'Confirma tu plaza'}</h3>
                  {enEspera && (
                    <p role="status" className="note" data-testid="reserva-espera">
                      {rechazo ? 'Esta clase está llena.'
                        : avisoEspera ? `Esta clase está llena. ${avisoEspera}`
                        : vaAPagar
                        ? `Esta clase está llena. Con un bono te apuntamos a su lista de espera. ${textoEsperaConBono(clase.plazoEsperaMin, clase.requiereAprobacion)}`
                        : exigePlanSinBono
                          ? 'Esta clase está llena, y para apuntarte a su lista de espera necesitas una membresía que la cubra.'
                          : `Esta clase está llena. ${textoListaEspera(clase.plazoEsperaMin, clase.requiereAprobacion)}`}
                    </p>
                  )}
                  {rechazo && <p role="status" className="note note--warn" data-testid="reserva-no-puede">{rechazo.mensaje}</p>}
                  {pagoCambiado && !rechazo && bk === 'reviewing' && (
                    <p role="status" className="note note--warn" data-testid="reserva-pago-cambiado">Revisa cómo vienes y vuelve a confirmar.</p>
                  )}
                  {comoVisto && !rechazo && (
                    <section className="reserva__caja">
                      <h3>Cómo vienes</h3>
                      <div className="reserva__chips">
                        <span className="reserva__chip" data-elegida="">
                          <span className="reserva__chip-nombre">{comoVisto.nombre}</span>
                          {!(vista?.tipo === 'como' && !vista.gratis) && (
                            <span className="reserva__chip-precio t-num">{bono || pagaRecuperacion || caso?.caso === 'RESERVA_SIN_PAGAR' ? euros(0) : importe}</span>
                          )}
                        </span>
                      </div>
                      <p className="reserva__detalle">{comoVisto.detalle}</p>
                    </section>
                  )}
                  {/* Sin el dato de «exigir plan»: se dice igual que esta clase solo se reserva con bono. */}
                  {soloConPlan && <p role="status" className="note note--warn">{comoSePaga(clase, bono, bonoNoCubre).texto}</p>}
                  {!como && nota && !vaAPagar && !(debe && exigeSinPago) && <p role="status" className={`note${nota.tono === 'ok' ? '' : ' note--warn'}`}>{nota.texto}</p>}
                  {sinMasPlazas && !conPlaza && !enEspera && <p role="status" className="note note--warn" data-testid="sin-mas-plazas">{SIN_MAS_PLAZAS}</p>}
                  {conPlaza && !exigeSinPago && !vaAPagar && (
                    <PlazaEnLaReserva
                      huecos={huecos!} elegido={hueco} onElegir={setPlaza} abierta={eligiendoPlaza} onAbierta={setEligiendoPlaza}
                      falta={marcarPlaza && !hueco} ocupado={bk === 'submitting' || revisando}
                    />
                  )}
                  {!enEspera && !rechazo && !!bono && esCuota(bono) && (
                    <ClaseFijaEnLaReserva
                      slug={estudio.slug} fecha={clase.fecha} hora={clase.hora} salaId={clase.salaId} cuota="la-suya"
                      alConfirmar={T.alReservar} quiere={quiereFija} ocupado={bk === 'submitting' || revisando} onQuiere={setQuiereFija}
                    />
                  )}
                  {!enEspera && mostrarImporte && !bono && !pagaRecuperacion && caso?.caso !== 'RESERVA_SIN_PAGAR' && (
                    <Plegable titulo="Desglose del precio" className="reserva__desglose">
                      <div className="reserva__linea"><span>{clase.nombre} <small className="t-dim">x1</small></span><span className="t-num">{importe}</span></div>
                      <div className="reserva__linea reserva__total"><span>{rotuloImporte}</span><span className="t-num">{importe}</span></div>
                    </Plegable>
                  )}
                  <div className="reserva__letra-pequena">
                    <p>Cancelación gratuita hasta {politicaHoras} h antes del comienzo.</p>
                    <Link href={href('/ayuda')}>Dudas y contacto del estudio</Link>
                  </div>
                  {!desaparecida && !yaEmpezo && !exigeSinPago && alta.campos}
                  {bk === 'submitting' && (
                    <p role="status" className="t-small t-dim reserva__nota">Confirmando con el estudio… no cierres la app.</p>
                  )}
                </div>
              ) : esFinal ? (
                <>
                <section className="reserva__caja">
                  <BookingStatus
                    state={bk as Exclude<BookingState, 'idle' | 'reviewing' | 'submitting'>}
                    titulo={desenlace?.titulo}
                    mensaje={bk === 'waitlisted' && avisoApuntada ? avisoApuntada : desenlace?.mensaje}
                    acciones={desenlace?.acciones}
                    contexto={contexto}
                    oferta={bk === 'confirmed' ? (
                      <>
                        <OfertaAvisosTrasReserva estudioId={estudio.id} slug={estudio.slug} />
                        <div style={{ marginTop: 12 }}><InvitarAClaseFila clase={clase} socioId={sesion?.socioId ?? null} premio="Envíale el enlace de esta clase." /></div>
                      </>
                    ) : undefined}
                    onRetry={hoja.volverARevisar}
                    onWaitlist={desenlace?.ofreceEspera ? hoja.volverARevisar : undefined}
                    onComprar={irAPagar}
                    onClose={finalizar}
                    onVerReservas={() => router.push(href('/mis-reservas'))}
                  />
                </section>
                {/* Con la plaza confirmada: activarla (con sus fechas a la vista) sigue siendo su toque. */}
                {bk === 'confirmed' && (
                  <AutoReservable
                    claseId={clase.id} fecha={clase.fecha} hora={clase.hora} salaId={clase.salaId} tipoClaseId={clase.tipoClaseId}
                    ventanaCancelacionHoras={clase.ventanaCancelacionHoras ?? politicaHoras} marco="reserva" abrirSola={quiereFija}
                  />
                )}
                </>
              ) : null}
            </div>
          </Sheet>
        );
      }}</ConAlta>
    );
}
