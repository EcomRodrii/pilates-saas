'use client';

import { vigenciaHastaDeDuracion } from '@/lib/clases-fijas-reglas';
import { avisoFinPlazaFija } from '@/lib/student/plaza-fija';
import { useCallback, useEffect, useId, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { useOnline } from '@/lib/student/useOnline';
import { getBonos, getClasesFijas } from '@/lib/student/datos';
import { autoReservableDe, trasAnularla, trasDejarla, trasPedirla, type EstadoAutoReservable } from '@/lib/student/auto-reservable';
import { bonoParaVariasSemanas } from '@/lib/student/bono-cubre';
import { saldoBono } from '@/lib/student/saldo-bono';
import { anularPeticionPlazaFija, pedirPlazaFija, previsualizarClaseFijaAlumna, type ResultadoPrevisualizacion } from '@/lib/student/plaza-fija-peticion';
import { TEXTOS_PLAZA_FIJA as T } from '@/lib/student/plaza-fija-textos';
import { hoyEnEstudio } from '@/lib/utils';
import { Button } from '@/components/student/ui/Button';
import { ConfirmationDialog } from '@/components/student/ui/ConfirmationDialog';
import { InterruptorAuto } from '@/components/student/ui/InterruptorAuto';
import { Sheet } from '@/components/student/ui/Sheet';
import { useToast } from '@/components/student/ui/Toast';
import { SelectorDuracion } from '@/components/student/domain/SelectorDuracion';
import { DialogoDejarClaseFija, type PlazaADejar } from '@/components/student/domain/DialogoDejarClaseFija';
import { ReservarProximas } from '@/components/student/domain/ReservarProximas';
import { PlanClaseFijaVista } from '@/components/student/domain/PlanClaseFija';

// «Clase fija», en la ficha de una clase que se repite: el interruptor que la reserva cada semana sin volver a hacerlo. Es el
// ÚNICO camino de la alumna para pedirla (4-oct-2026: antes había además una página «Clases fijas», una ficha aparte y clases
// fijas con nombre, y el estudio y sus alumnas se perdían). Qué enseña y qué abre lo decide `autoReservableDe` (puro, con tests).
//
// ⚠️ El interruptor NO se mueve al tocarlo: un toque abre lo que toque (elegir cuánto tiempo, confirmar que la dejas, anular la
// petición) y solo se mueve con lo que CONTESTA el servidor. Reserva cada semana y puede cancelar clases: nada optimista.
// Solo aparece si la clase se repite y el estudio deja pedirla desde la app; sin eso, o si no se ha podido saber, no pinta nada
// —nunca un aviso de error por algo que no ha pedido— y no frena la reserva: el catálogo se pide aparte.
//
// Sin cuota no hay clase fija (sus reservas no descuentan bono: `res-pf-`). Con bono, la ficha ofrece en su lugar «Reservar
// las próximas clases», que es RESERVAR (N reservas normales) y por eso no lleva el nombre ni el interruptor de la clase fija.
export function AutoReservable({ claseId, fecha, hora, salaId, tipoClaseId, ventanaCancelacionHoras, onCambio, embebido = false, marco = 'tarjeta', abrirSola = false }: {
  claseId: string; fecha: string; hora: string; salaId: string; tipoClaseId: string; ventanaCancelacionHoras: number;
  /** Dentro de la tarjeta del bono de la ficha: «Reservar las próximas» sin tarjeta propia. */
  embebido?: boolean;
  /** Cómo se enmarca: suelta en su tarjeta, una sección más de la ficha, o una tarjeta más de la «Reserva». */
  marco?: 'tarjeta' | 'ficha' | 'reserva';
  /** Viene de elegirla al pagar: la hoja se abre sola, con sus fechas. Activarla sigue siendo su toque. */
  abrirSola?: boolean;
  /** Tras cualquier cambio que confirma el servidor: la ficha vuelve a leer sus reservas (puede haber reservado o cancelado esta). */
  onCambio?: () => void;
}) {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const router = useRouter();
  const ruta = usePathname();
  const { online } = useOnline();
  const { toast } = useToast();
  const cargar = useCallback(
    async () => autoReservableDe(await getClasesFijas(estudio.slug), { fecha, hora, salaId }, hoyEnEstudio()),
    [estudio.slug, fecha, hora, salaId],
  );
  const { data } = useAsync(cargar, (d) => !d);
  // Lo último que contestó el servidor: el catálogo cacheado aún no lo sabe, y lo que se enseña es lo que ha pasado de verdad.
  const [local, setLocal] = useState<EstadoAutoReservable | null>(null);
  const [hoja, setHoja] = useState(false);
  // Sin fin por defecto: la clase fija dura lo que dure su cuota, como la «reserva automática» de TIMP. Quien la quiera hasta
  // una fecha, la elige.
  const [meses, setMeses] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [anulando, setAnulando] = useState(false);
  const [dejando, setDejando] = useState<PlazaADejar | null>(null);
  const [buscando, setBuscando] = useState(false);
  // «Solo esta clase» o «Cada semana», y la vista previa de las fechas (solo lee: no reserva ni cobra). Se calcula al abrir la hoja.
  const [modo, setModo] = useState<'SOLO' | 'SEMANAL'>('SEMANAL');
  const [vista, setVista] = useState<ResultadoPrevisualizacion | null>(null);
  // Si al confirmar la sesión ya no vale: la hoja lo dice y ofrece entrar; no se manda a ninguna parte sin que ella lo toque.
  const [sesionPerdida, setSesionPerdida] = useState(false);
  const idCuerpo = useId();
  const e = local ?? data;
  // Sin una vista previa válida no se confirma «Cada semana»: nadie pide sin ver qué fechas se cubren. `intento` la vuelve a pedir.
  const [intento, setIntento] = useState(0);
  const sesionPrevia = e?.accion?.tipo === 'PEDIR' ? e.accion.sesionId : null;
  useEffect(() => {
    if (!hoja || !sesionPrevia || modo !== 'SEMANAL') return;
    let vivo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Pide al servidor lo que se va a reservar: un sistema externo.
    setVista(null);
    void previsualizarClaseFijaAlumna(estudio.slug, estudio.id, sesionPrevia).then((r) => { if (vivo) setVista(r); });
    return () => { vivo = false; };
  }, [hoja, sesionPrevia, modo, intento, estudio.slug, estudio.id]);
  // Al volver de entrar (`?fija=1`), la hoja se reabre en la misma clase y con la misma duración. Se lee una vez, y se quita de la dirección.
  const [reabierta, setReabierta] = useState(false);
  useEffect(() => {
    if (reabierta || !sesionPrevia) return;
    const q = new URLSearchParams(window.location.search);
    if (q.get('fija') !== '1') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Restaura la hoja que había antes de entrar: lee la dirección, un sistema externo.
    setReabierta(true);
    const m = Number(q.get('meses'));
    setMeses(Number.isInteger(m) && m > 0 && m <= 24 ? m : null);
    setModo('SEMANAL');
    setHoja(true);
    q.delete('fija'); q.delete('meses');
    const resto = q.toString();
    window.history.replaceState(window.history.state, '', window.location.pathname + (resto ? `?${resto}` : '') + window.location.hash);
  }, [reabierta, sesionPrevia]);
  // Una sola vez, y solo si se puede pedir: si no, la tarjeta dice en qué punto está.
  const [abiertaSola, setAbiertaSola] = useState(false);
  if (abrirSola && !abiertaSola && sesionPrevia) { setAbiertaSola(true); setHoja(true); }
  if (!e) return null;

  // Entrar de nuevo y volver A ESTA clase, con la hoja abierta y su duración. `next` solo acepta rutas de este estudio (login).
  function entrar() {
    const q = new URLSearchParams(window.location.search);
    q.set('fija', '1');
    if (meses !== null) q.set('meses', String(meses)); else q.delete('meses');
    router.push(`${href('/acceso/login')}?next=${encodeURIComponent(`${ruta}?${q.toString()}`)}`);
  }

  // Sin cuota: no hay clase fija. Con bono, reservar las próximas clases (otra cosa, con su propio nombre); sin bono, una frase.
  if (e.accion?.tipo === 'SOLO_CON_CUOTA') {
    // En la «Reserva» no se ofrece otra cosa encima de lo que acaba de reservar; si la había elegido, se le dice.
    if (marco === 'reserva') return abrirSola ? <p role="status" className="note note--warn" data-testid="clase-fija-aun-no">{T.aunNoSePuede}</p> : null;
    return <VariasSemanas claseId={claseId} tipoClaseId={tipoClaseId} ventanaCancelacionHoras={ventanaCancelacionHoras} onReservadas={onCambio} embebido={embebido} titulo={marco === 'ficha'} />;
  }

  const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  const fin = e.plaza?.hasta ?? e.finPedido;
  const cuerpo = e.visual === 'encendido' ? (fin ? `${T.autoTiene} ${avisoFinPlazaFija(fin, 'alumna')}` : T.autoTiene) : e.visual === 'pendiente' ? T.autoPedida : T.autoPuede(dia, hora);

  function cambio(siguiente: EstadoAutoReservable) {
    setLocal(siguiente);
    onCambio?.();
  }

  async function activar() {
    if (enviando || !e || e.accion?.tipo !== 'PEDIR') return;
    setEnviando(true);
    setError('');
    setSesionPerdida(false);
    const r = await pedirPlazaFija(estudio.slug, estudio.id, e.sesionId, meses);
    setEnviando(false);
    if (!r.ok) {
      if (r.sesionCaducada) setSesionPerdida(true);
      setError(r.error);
      return;
    }
    setHoja(false);
    // Aprobación automática: el servidor ya la ha dado (`resuelta`) y lo que se dice es SU texto. Una petición con id que no viene
    // `resuelta` sigue pendiente, aunque el estudio sea automático (algo no pasó sus reglas).
    const siguiente = trasPedirla(e, { solicitudId: r.solicitudId, resuelta: r.resuelta === true },
      meses === null ? null : vigenciaHastaDeDuracion(hoyEnEstudio(), meses));
    toast(siguiente.visual === 'encendido' ? (r.mensaje || T.dada) : T.pedida);
    cambio(siguiente);
  }

  async function anular() {
    if (enviando || !e?.peticionId) return;
    setEnviando(true);
    setError('');
    const r = await anularPeticionPlazaFija(estudio.slug, estudio.id, e.peticionId);
    setEnviando(false);
    if (!r.ok) {
      if (r.sesionCaducada) { router.push(`${href('/acceso/login')}?next=${encodeURIComponent(ruta)}`); return; }
      setError(r.error);
      return;
    }
    setAnulando(false);
    toast('Petición anulada');
    cambio(trasAnularla(e));
  }

  // Encendido: dejarla pide su confirmación, con SU plaza. Recién dada en esta pantalla aún no está en los datos: se vuelve a
  // leer (la caché ya se invalidó al pedirla). Si aun así no aparece, a «Mis clases», donde también se deja.
  async function pedirDejar() {
    if (buscando || !e) return;
    let plaza = e.plaza;
    if (!plaza) {
      setBuscando(true);
      plaza = (await cargar().catch(() => null))?.plaza ?? null;
      setBuscando(false);
    }
    if (!plaza) { router.push(href('/mis-reservas?tab=fijas')); return; }
    setDejando({
      id: plaza.id, diaSemana: dia, hora: hora.slice(0, 5), deClaseFija: plaza.deClaseFija,
      tipo: e.tipo, sala: e.sala,
    });
  }

  function alTocar() {
    if (!e) return;
    setError('');
    if (e.visual === 'encendido') { void pedirDejar(); return; }
    if (e.visual === 'pendiente') { setAnulando(true); return; }
    if (e.accion?.tipo === 'PEDIR') { setMeses(null); setModo('SEMANAL'); setHoja(true); }
  }

  const enSeccion = !embebido && marco !== 'tarjeta';
  const fila = (
    <label
      data-testid="auto-reservable"
      className={embebido ? undefined : marco === 'ficha' ? 'ficha__fila ficha__fila--interruptor' : marco === 'reserva' ? 'reserva__fila-gris reserva__fila-gris--interruptor' : 'card'}
      style={embebido
        ? { display: 'flex', alignItems: 'center', gap: 14, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)', cursor: 'pointer' }
        : enSeccion ? { cursor: 'pointer' } : { display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px', cursor: 'pointer' }}
    >
      <span style={{ minWidth: 0, flex: 1 }}>
        {!enSeccion && <span style={{ display: 'block', fontWeight: 800, fontSize: 'var(--t-body)' }}>{T.autoTitulo}</span>}
        <span id={idCuerpo} className={enSeccion ? undefined : 't-meta'} style={{ display: 'block', marginTop: enSeccion ? 0 : 1 }}>{cuerpo}</span>
      </span>
      <InterruptorAuto
        testId="auto-reservable-interruptor" estado={e.visual} label={T.autoTitulo} describedBy={idCuerpo}
        disabled={!online} cargando={buscando} onClick={alTocar}
      />
    </label>
  );

  return (
    <>
      {!enSeccion ? fila : marco === 'ficha'
        ? <section><h2>{T.autoTitulo}</h2>{fila}</section>
        : <section className="reserva__caja"><h3>{T.autoTitulo}</h3>{fila}</section>}

      {/* Activarla: cuánto tiempo, y qué pasa después. Hasta que el servidor contesta, el interruptor sigue apagado. */}
      <Sheet open={hoja} onClose={() => { if (!enviando) setHoja(false); }} label={T.autoTitulo}>
        <div data-testid="auto-reservable-hoja" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 className="t-h2" style={{ textAlign: 'center', margin: 0 }}>{T.autoTitulo}</h3>
          <p style={{ margin: 0, fontSize: 'var(--t-small)', fontWeight: 700, textAlign: 'center' }}>{T.ofrecer(dia, hora)}</p>
          <div role="group" aria-label="Qué quieres reservar" data-testid="auto-reservable-modo" style={{ display: 'flex', gap: 7 }}>
            <button type="button" className="pill" aria-pressed={modo === 'SOLO'} onClick={() => setModo('SOLO')}>{T.modoSoloEsta}</button>
            <button type="button" className="pill" aria-pressed={modo === 'SEMANAL'} onClick={() => setModo('SEMANAL')}>{T.modoCadaSemana}</button>
          </div>
          {modo === 'SOLO' ? (
            <>
              <p data-testid="auto-reservable-solo" style={{ margin: 0, fontSize: 'var(--t-small)', color: 'var(--muted-foreground)' }}>{T.soloEstaCuerpo}</p>
              <Button full variant="secondary" onClick={() => setHoja(false)} style={{ height: 50, fontSize: 'var(--t-body)' }}>{T.soloEstaCerrar}</Button>
            </>
          ) : (
            <>
              <SelectorDuracion meses={meses} onChange={setMeses} />
              {vista === null && <p className="t-meta" data-testid="plan-clase-fija-cargando" style={{ margin: 0 }}>{T.planCargando}</p>}
              {vista?.ok && <PlanClaseFijaVista plan={vista.plan} />}
              {vista && !vista.ok && <p role="status" data-testid="plan-clase-fija-error" style={{ margin: 0, fontSize: 'var(--t-small)', fontWeight: 700, color: 'var(--danger, #b00020)', textAlign: 'center' }}>{vista.error}</p>}
              {/* Sesión de verdad perdida: entrar y volver a ESTA clase. Cuenta de otro estudio: nada que reintentar. Lo demás, reintentar. */}
              {vista && !vista.ok && vista.sesionCaducada && <Button full variant="secondary" onClick={entrar}>{T.planEntrar}</Button>}
              {vista && !vista.ok && !vista.sesionCaducada && !vista.bloqueo && <Button full variant="ghost" onClick={() => setIntento((n) => n + 1)}>{T.planReintentar}</Button>}
              <p style={{ margin: 0, fontSize: 'var(--t-small)', color: 'var(--muted-foreground)' }}>
                {estudio.plazaFijaAutomatica ? T.quePasaAutomatica : T.quePasa}
              </p>
              {error && <p role="alert" style={{ margin: 0, fontSize: 'var(--t-small)', fontWeight: 700, color: 'var(--danger, #b00020)', textAlign: 'center' }}>{error}</p>}
              {sesionPerdida && <Button full variant="secondary" onClick={entrar}>{T.planEntrar}</Button>}
              <Button full loading={enviando} disabled={!online || !vista?.ok} onClick={() => void activar()} style={{ height: 50, fontSize: 'var(--t-body)' }}>
                {T.autoActivar}
              </Button>
            </>
          )}
        </div>
      </Sheet>

      {/* Pendiente: anularla. */}
      <ConfirmationDialog
        open={anulando} onClose={() => { if (!enviando) { setAnulando(false); setError(''); } }}
        titulo="¿Anular la petición?" cuerpo={T.autoPedida}
        confirmar={T.botonAnular} cancelar="Mantenerla" loading={enviando}
        onConfirm={() => void anular()}
      >
        {error && <p role="alert" style={{ margin: '10px 0 0', fontSize: 'var(--t-small)', fontWeight: 700, color: 'var(--danger, #b00020)', textAlign: 'center' }}>{error}</p>}
      </ConfirmationDialog>

      {/* Encendido: dejarla. Solo se apaga cuando el servidor dice que la ha dejado. */}
      <DialogoDejarClaseFija
        plaza={dejando} onClose={() => setDejando(null)}
        onDejada={() => { if (e) cambio(trasDejarla(e)); }}
      />
    </>
  );
}

/**
 * Sin cuota que cubra la clase. Con un bono que la cubra y al menos dos sesiones: reservar varias semanas de una vez (N reservas
 * normales, cada una descontando su sesión). Sin eso, solo una frase: qué haría falta para tenerla fija.
 * Con una cuota que la cubre (y sin clase fija que ofrecerle), nada: ni varias con bono ni «con una cuota podrías».
 */
function VariasSemanas({ claseId, tipoClaseId, ventanaCancelacionHoras, onReservadas, embebido, titulo }: {
  claseId: string; tipoClaseId: string; ventanaCancelacionHoras: number; onReservadas?: () => void; embebido: boolean; titulo: boolean;
}) {
  const { estudio } = useEstudio();
  const cargar = useCallback(() => getBonos(estudio.slug), [estudio.slug]);
  const { data } = useAsync(cargar, () => false);
  // El bono que de VERDAD cubre esta clase (la misma regla que el servidor), si le quedan al menos dos sesiones.
  const bono = data ? bonoParaVariasSemanas(data, tipoClaseId) : null;
  if (!data || bono === 'cuota') return null;
  // El saldo de `saldoBono` (el mismo de Mi plan), no una resta suelta.
  const saldo = bono ? saldoBono(bono).quedan : 0;
  if (!bono || saldo < 2) {
    const frase = <p data-testid="clase-fija-solo-cuota" className={titulo ? undefined : 't-meta'} style={titulo ? undefined : { margin: embebido ? '10px 0 0' : 0 }}>{T.autoSoloConCuota}</p>;
    return titulo && !embebido ? <section><h2>{T.autoTitulo}</h2>{frase}</section> : frase;
  }
  return <ReservarProximas sesionId={claseId} saldo={saldo} ventanaCancelacionHoras={ventanaCancelacionHoras} onReservadas={onReservadas} embebido={embebido} />;
}
