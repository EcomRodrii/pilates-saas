'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import type { Bono, BookingState, Clase, Disponibilidad, Instructora } from '@/lib/student/tipos';
import type { HojaReservaControl, ModoHoja } from '@/lib/student/use-hoja-reserva';
import { esCuota, notaSinBono, type ComoVieneSinBono } from '@/lib/student/como-se-paga';
import { euros, precioClaseTexto } from '@/lib/student/formato';
import { Sheet } from '@/components/student/ui/Sheet';
import { Button } from '@/components/student/ui/Button';
import { BookingSummary } from '@/components/student/domain/BookingSummary';
import { BookingStatus } from '@/components/student/domain/BookingStatus';
import { OfertaAvisosTrasReserva } from '@/components/student/domain/OfertaAvisosTrasReserva';
import { ElegirHueco, type SpotMin } from '@/components/student/domain/ElegirHueco';
import { InvitarAClaseFila } from '@/components/student/domain/CompartirClase';
import { useCapaNueva } from '@/lib/student/use-capa-nueva';
import { useSesionStudent } from '@/lib/student/sesion';
import { ConAlta } from '@/components/student/domain/useAltaAlReservar';
import { TarjetaClase } from '@/components/student/domain/ReservaKit';
import { saldoBono } from '@/lib/student/saldo-bono';
import { textoDonde } from '@/lib/student/ficha-clase-textos';

/**
 * La hoja de reserva: la de la ficha de la clase, y la que abre «Reservar» desde la fila del horario. Una sola, para
 * que las dos digan lo mismo y vayan por el mismo POST.
 *
 * `contexto` decide solo a dónde llevan los botones del final: desde la ficha, «Volver a la clase» cierra y «Ver mis
 * reservas» navega; desde la fila, «Seguir en el horario» cierra y «Ver mis reservas» navega.
 */
export function HojaReserva({
  hoja, clase, desaparecida = false, instructora, disp, bono, bonoNoCubre, politicaHoras, huecos = null, yaEmpezo, contexto,
  sinBono = null, onVerOpciones, pagaRecuperacion = false, onFicha,
}: {
  hoja: HojaReservaControl;
  /** La clase que se pinta: la de los datos vivos o, si ha desaparecido, la última conocida. */
  clase: Clase;
  /** La clase ya no está en los datos (cancelada, movida): se pinta la última conocida y no se deja confirmar. */
  desaparecida?: boolean;
  instructora?: Instructora;
  disp: Disponibilidad;
  bono: Bono | null;
  bonoNoCubre: boolean;
  /** La ventana de cancelación YA resuelta (tipo ?? estudio). */
  politicaHoras: number;
  /** Los sitios de la sala, si los tiene (solo la ficha deja elegir sitio). */
  huecos?: { spots: SpotMin[]; ocupados: Set<string> } | null;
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
   * «Ver cómo venir»: a las opciones de pago de ESTA clase. Lleva el sitio elegido (si la sala tiene mapa): desde la
   * ficha abre la hoja de pagar y reservar (P06), que comprueba la plaza CON ese sitio antes de cobrar.
   */
  onVerOpciones?: (spotId: string | null) => void;
  /** Se acaba de crear su ficha en el estudio: la pantalla relee sus datos. */
  onFicha?: () => unknown;
}) {
  const router = useRouter();
  const href = usePortalHref();
  const { estudio } = useEstudio();
  const nueva = useCapaNueva();
  const { socia: sesion } = useSesionStudent(estudio.slug);
  // El sitio elegido. `null` = que lo asigne el estudio.
  const [hueco, setHueco] = useState<string | null>(null);
  const { bk, desenlace, modoEnviado } = hoja;

  // Mientras envía, el modo con el que se envió: el aforo en vivo puede traer SU propia reserva y llenar la clase.
  const modo: ModoHoja = bk === 'submitting' && modoEnviado ? modoEnviado : disp === 'completa' ? 'espera' : 'reservar';
  const enEspera = modo === 'espera';
  const abierta = bk !== 'idle';
  const esFinal = abierta && bk !== 'reviewing' && bk !== 'submitting';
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

  // «Comprar» tras un «necesitas un plan» del servidor: a la pantalla de pagar ESTA clase (desde la ficha, la de encima;
  // desde el horario, la ficha con `?pagar=1`), no a la tienda.
  const irAPagar = () => {
    if (onVerOpciones) { hoja.cerrar(); onVerOpciones(null); return; }
    router.push(`${href(`/reservar/${encodeURIComponent(clase.id)}`)}?pagar=1`);
  };

  const finalizar = () => {
    if (bk === 'session-expired') { router.push(href('/acceso/login')); return; }
    // Desde la ficha, «Ver mis reservas» lleva a Mis clases; desde la fila, «Seguir en el horario» solo cierra.
    if ((bk === 'confirmed' || bk === 'waitlisted') && contexto === 'ficha') { router.push(href('/mis-reservas')); return; }
    hoja.cerrar();
  };

  // ── El diseño nuevo: la MISMA pantalla «Reserva» que la de pagar (`HojaPagarYReservar`), a pantalla completa ──────
  if (nueva) {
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
    return (
      <ConAlta onFicha={onFicha}>{(alta) => {
        const accion = desaparecida ? (
          <p role="status" className="note note--warn">Esta clase ya no está en el horario: puede que se haya cancelado o movido de hora.</p>
        ) : yaEmpezo && bk !== 'submitting' ? (
          <Button full disabled>La clase ya ha empezado</Button>
        ) : vaAPagar && caso?.caso === 'PAGA_AQUI' ? (
          <Button full loading={alta.ocupado} onClick={() => void alta.conFicha(() => onVerOpciones!(enEspera ? null : hueco))} data-testid="ver-como-venir">
            {enEspera ? 'Ver bonos y apuntarme' : `Ver cómo venir · desde ${euros(caso.desde)}`}
          </Button>
        ) : exigePlanSinBono ? (
          <Button full variant="secondary" onClick={hoja.cerrar}>Cerrar</Button>
        ) : soloConPlan ? (
          <div className="reserva__pie">
            <Button full data-testid="ver-opciones" onClick={irAPagar}>Ver opciones</Button>
            <Button full variant="secondary" loading={alta.ocupado || bk === 'submitting'} onClick={() => void alta.conFicha(() => hoja.confirmar(clase.id, hueco, modo))}>
              {`Confirmar ${clase.hora} igualmente`}
            </Button>
          </div>
        ) : (
          <div className="reserva__pie-fila">
            {mostrarImporte && <span className="reserva__precio t-num" aria-label={`${rotuloImporte}: ${importe}`}>{importe}</span>}
            <Button
              loading={alta.ocupado || bk === 'submitting'}
              onClick={() => void alta.conFicha(() => hoja.confirmar(clase.id, enEspera ? null : hueco, modo))}
            >
              {enEspera
                ? 'Unirme a la lista de espera'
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
            open={abierta} onClose={hoja.cerrar} label="Reservar clase"
            completa={{ titulo: 'Reserva', sinCerrar: bk === 'submitting', pie: bk === 'reviewing' || bk === 'submitting' ? accion : undefined }}
          >
            <div className="reserva">
              <TarjetaClase clase={{
                id: clase.id, nombre: clase.nombre, fecha: clase.fecha, hora: clase.hora, duracionMin: clase.duracionMin,
                instructora: instructora?.nombre ?? null, lugar: donde.sub ?? donde.linea, foto: clase.fotoUrl ?? null,
              }} />
              {(bk === 'reviewing' || bk === 'submitting') ? (
                <div className="reserva__fase a-fade" data-testid="reserva-con-lo-que-tiene">
                  <h3 className="sr-only">{enEspera ? 'Clase llena — lista de espera' : 'Confirma tu plaza'}</h3>
                  {enEspera && (
                    <p role="status" className="note" data-testid="reserva-espera">
                      {vaAPagar
                        ? 'Esta clase está llena. Con un bono te apuntamos a su lista de espera: si se libera una plaza, entras sola.'
                        : exigePlanSinBono
                          ? 'Esta clase está llena, y para apuntarte a su lista de espera necesitas un bono o una cuota que la cubra.'
                          : 'Esta clase está llena. Apuntarte no cuesta nada: si se libera una plaza entras sola, te avisamos y cuenta como una reserva normal.'}
                    </p>
                  )}
                  {como && (
                    <section className="reserva__caja">
                      <h3>Cómo vienes</h3>
                      <div className="reserva__chips">
                        <span className="reserva__chip" data-elegida="">
                          <span className="reserva__chip-nombre">{como.nombre}</span>
                          <span className="reserva__chip-precio t-num">{bono || pagaRecuperacion || caso?.caso === 'RESERVA_SIN_PAGAR' ? '0 €' : importe}</span>
                        </span>
                      </div>
                      <p className="t-small t-dim reserva__detalle">{como.detalle}</p>
                    </section>
                  )}
                  {!como && nota && !vaAPagar && <p role="status" className={`note${nota.tono === 'ok' ? '' : ' note--warn'}`}>{nota.texto}</p>}
                  {huecos && !enEspera && (
                    <section className="reserva__caja">
                      <ElegirHueco spots={huecos.spots} ocupados={huecos.ocupados} elegido={hueco} onElegir={setHueco} />
                    </section>
                  )}
                  {!enEspera && mostrarImporte && !bono && !pagaRecuperacion && caso?.caso !== 'RESERVA_SIN_PAGAR' && (
                    <details className="reserva__caja reserva__desglose" open>
                      <summary><h3>Desglose del precio</h3></summary>
                      <div className="reserva__linea"><span>{clase.nombre} <small className="t-dim">x1</small></span><span className="t-num">{importe}</span></div>
                      <div className="reserva__linea reserva__total"><span>{rotuloImporte}</span><span className="t-num">{importe}</span></div>
                    </details>
                  )}
                  <details className="reserva__caja reserva__desglose">
                    <summary><h3>Condiciones</h3></summary>
                    <p className="t-small t-dim">Cancelación gratuita hasta {politicaHoras} h antes del comienzo.</p>
                    <Link href={href('/ayuda')} className="t-small">Dudas y contacto del estudio</Link>
                  </details>
                  {!desaparecida && !yaEmpezo && !exigeSinPago && alta.campos}
                  {bk === 'submitting' && (
                    <p role="status" className="t-small t-dim reserva__nota">Confirmando con el estudio… no cierres la app.</p>
                  )}
                </div>
              ) : esFinal ? (
                <section className="reserva__caja">
                  <BookingStatus
                    state={bk as Exclude<BookingState, 'idle' | 'reviewing' | 'submitting'>}
                    titulo={desenlace?.titulo}
                    mensaje={desenlace?.mensaje}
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
              ) : null}
            </div>
          </Sheet>
        );
      }}</ConAlta>
    );
  }

  return (
    <Sheet open={abierta} onClose={hoja.cerrar} label="Reservar clase">
      {(bk === 'reviewing' || bk === 'submitting') && (
        // Primera reserva en este estudio: antes de reservar o pagar se crea su ficha.
        <ConAlta onFicha={onFicha}>{(alta) => (<>
          <h3 className="t-h2">{enEspera ? 'Clase llena — lista de espera' : 'Confirma tu plaza'}</h3>
          <div style={{ marginTop: 12 }}>
            <BookingSummary
              clase={clase}
              instructora={instructora}
              bono={enEspera ? null : bono}
              bonoNoCubre={bonoNoCubre}
              enEspera={enEspera}
              politicaHoras={politicaHoras}
              nota={nota}
            />
          </div>
          {/* Elegir sitio: solo si la sala tiene huecos definidos, y solo cuando hay plaza — en lista de espera no hay
              sitio que elegir todavía. */}
          {huecos && !enEspera && (
            <ElegirHueco spots={huecos.spots} ocupados={huecos.ocupados} elegido={hueco} onElegir={setHueco} />
          )}
          {enEspera && !exigePlanSinBono && (
            // Era «Sin coste — solo reservas si se libera y tú confirmas»: la plaza se da SOLA al liberarse
            // (`trasPromocionDeEspera`) y consume como cualquier reserva; ella no confirma nada.
            <p className="t-meta" style={{ marginTop: 8, textAlign: 'center' }}>
              Sin coste al apuntarte. Si se libera una plaza, te avisamos; al entrar cuenta como una reserva normal.
            </p>
          )}
          {enEspera && exigePlanSinBono && !vaAPagar && (
            <p role="status" className="note note--warn" data-testid="espera-necesita-bono" style={{ marginTop: 10 }}>
              Esta clase está llena, y para apuntarte a su lista de espera necesitas un bono o una cuota que la cubra.
            </p>
          )}
          {!desaparecida && !yaEmpezo && !exigeSinPago && alta.campos}
          <div className="contents">
          {desaparecida ? (
            <p role="status" className="note note--warn" style={{ marginTop: 14 }}>
              Esta clase ya no está en el horario: puede que se haya cancelado o movido de hora.
            </p>
          ) : yaEmpezo && bk !== 'submitting' ? (
            <Button full disabled style={{ marginTop: 14, height: 50, fontSize: 'var(--t-body)' }}>La clase ya ha empezado</Button>
          ) : vaAPagar && caso?.caso === 'PAGA_AQUI' ? (
            // No se reserva aquí: sin nada que la cubra y con el plan exigido, primero se paga (la pantalla de pagar).
            <Button full loading={alta.ocupado} onClick={() => void alta.conFicha(() => onVerOpciones!(enEspera ? null : hueco))} data-testid="ver-como-venir" style={{ marginTop: 14, height: 50, fontSize: 'var(--t-body)' }}>
              {enEspera ? 'Ver bonos y apuntarme' : `Ver cómo venir · desde ${euros(caso.desde)}`}
            </Button>
          ) : exigePlanSinBono ? (
            // El muro dicho con todas las letras, y sin un botón que mande al servidor algo que va a rechazar.
            <Button full variant="secondary" onClick={hoja.cerrar} style={{ marginTop: 14, height: 50, fontSize: 'var(--t-body)' }}>Cerrar</Button>
          ) : soloConPlan ? (
            // Sin bono ni cuota, la clase no se vende suelta y no se sabe si el estudio exige plan (payload sin el dato):
            // «Confirmar · Solo con bono» parecía un botón que funcionaba. Lo principal es ver con qué se puede venir (la
            // tienda filtrada por ESTA clase); intentar reservar igual queda debajo, y decide el servidor.
            <>
              <Button full data-testid="ver-opciones" onClick={() => router.push(`${href('/comprar')}?para=${encodeURIComponent(clase.id)}`)} style={{ marginTop: 14, height: 50, fontSize: 'var(--t-body)' }}>
                Ver opciones
              </Button>
              <Button full variant="secondary" loading={alta.ocupado || bk === 'submitting'} onClick={() => void alta.conFicha(() => hoja.confirmar(clase.id, hueco, modo))} style={{ marginTop: 8 }}>
                {`Confirmar ${clase.hora} igualmente`}
              </Button>
            </>
          ) : (
            <Button
              full
              loading={alta.ocupado || bk === 'submitting'}
              onClick={() => void alta.conFicha(() => hoja.confirmar(clase.id, enEspera ? null : hueco, modo))}
              style={{ marginTop: 14, height: 50, fontSize: 'var(--t-body)' }}
            >
              {enEspera
                ? 'Unirme a la lista de espera'
                : caso?.caso === 'PAGA_EN_ESTUDIO'
                  ? 'Reservar · pagas en el estudio'
                  : caso?.caso === 'RESERVA_SIN_PAGAR'
                    ? `Confirmar ${clase.hora}`
                    : `Confirmar ${clase.hora}${bono ? (esCuota(bono) ? ' con tu cuota' : ' con bono') : ` · ${precioClaseTexto(clase)}`}`}
            </Button>
          )}
          </div>
          {bk === 'submitting' && (
            <p className="t-meta" style={{ marginTop: 8, textAlign: 'center' }}>
              Confirmando con el estudio… no cierres la app.
            </p>
          )}
        </>)}</ConAlta>
      )}

      {/* Sin respuesta del servidor (no había red al tocar) no hay desenlace: el copy de la máquina. */}
      {esFinal && (
        <BookingStatus
          state={bk as Exclude<BookingState, 'idle' | 'reviewing' | 'submitting'>}
          titulo={desenlace?.titulo}
          mensaje={desenlace?.mensaje}
          acciones={desenlace?.acciones}
          contexto={contexto}
          // Solo con la reserva hecha (no en lista de espera: ahí aún no hay clase de la que avisar).
          oferta={bk === 'confirmed' ? (
            <>
              <OfertaAvisosTrasReserva estudioId={estudio.id} slug={estudio.slug} />
            </>
          ) : undefined}
          onRetry={hoja.volverARevisar}
          // Solo si la clase admite lista de espera: tras «aforo-lleno» no la tiene (`desenlaceDeLaHoja`).
          onWaitlist={desenlace?.ofreceEspera ? hoja.volverARevisar : undefined}
          // A la tienda CON esta clase (P01): las opciones que la cubren, y la vuelta aquí tras comprar.
          onComprar={irAPagar}
          onClose={finalizar}
          onVerReservas={() => router.push(href('/mis-reservas'))}
        />
      )}
    </Sheet>
  );
}
