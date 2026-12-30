'use client';

import { VistaDeLaUrl, useUrlSigueALaVista } from '@/components/layout/vista-de-la-url';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CirclePlus, CreditCard, Ellipsis, FileText, Landmark, Plus, Store } from 'lucide-react';
import { cn, formatEuro } from '@/lib/utils';
import { useStudio } from '@/lib/studio-context';
import { useRol, puedeVer, puedeVerAuditoriaFinanciera, puedeVerFinanzas } from '@/lib/permisos';
import { agruparDeudas } from '@/lib/cobros/deudas';
import { ResumenCobrosMovil, useResumenCobros } from '@/components/cobros/resumen-cobros';
import { useCoincideMedio } from '@/lib/hooks/use-coincide-medio';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { DecisionesPendientes } from '@/components/dashboard/decisiones-pendientes';
import { PageHeader } from '@/components/ui/page-header';
import { MenuAcciones } from '@/components/ui/menu-acciones';
import { CifraPrivada } from '@/components/ui/cifra-privada';
import { QuienMeDebe, type FiltroDeudas } from '@/components/cobros/quien-me-debe';
import { LoQueHeCobrado } from '@/components/cobros/lo-que-he-cobrado';
import { ParaTuGestoria } from '@/components/cobros/para-tu-gestoria';
import { PanelFacturas } from '@/components/cobros/panel-facturas';
import { BotonRemesaSepa, DialogoRemesaSepa } from '@/components/cobros/boton-remesa-sepa';
import { DialogoRemesasBanco } from '@/components/cobros/remesas-banco';
import { DialogoNuevoCobro } from '@/components/cobros/dialogo-nuevo-cobro';
import { useAccionesRecibo, type AvisosCobros } from '@/components/cobros/use-acciones-recibo';
import { useDatosCobros, type DatosCobros } from '@/components/cobros/use-datos-cobros';
import { CuotasDelMes } from '@/components/cobros/cuotas-del-mes';
import { HistorialDinero } from '@/components/auditoria/historial-dinero';
import { Toast, useToast } from '@/components/ui/toast';
import { CifrasCobros, GraficaCobros, type DestinoCifra } from '@/components/cobros/cifras-cobros';
import { ProximasCuotasNueva, type PlazoProximas } from '@/components/cobros/proximas-cuotas';
import { BotonVivo, PantallaVacia } from '@/components/dashboard/vivo';
import { Aviso, BotonCabecera, Cabecera, HojaAcciones, Pantalla } from '@/components/movil/piezas';
import { usePanelNuevo } from '@/lib/estudio/panel-nuevo-cliente';

// "Cobrar" existe como un solo sitio. La caja (TPV) se queda fuera a propósito:
// es otro modo de uso —pantalla completa, táctil, de pie en el mostrador—.
//
// Rediseño del 2-oct-2026 (maquetas aprobadas): una dueña de estudio lo resumió
// en «yo necesito dos cosas, quién me debe y cuánto he cobrado», y eso es la
// línea de arriba y las dos primeras pestañas. La tercera depende de si factura
// con Tentare: «Facturas» si sí, «Para tu gestoría» si no.
const TABS = ['deudas', 'mes', 'cobrado', 'facturas', 'historial'] as const;
type TabId = (typeof TABS)[number];

function tabDeLaUrl(v: string | null): TabId | null {
  // `pendientes` era el nombre antiguo de «Quién me debe»: hay enlaces vivos.
  if (v === 'pendientes') return 'deudas';
  return TABS.includes(v as TabId) ? (v as TabId) : null;
}

export default function Cobros() {
  const [tab, setTab] = useState<TabId>('deudas');
  useUrlSigueALaVista('tab', tab, 'deudas');
  const [nuevoCobro, setNuevoCobro] = useState(false);
  const [mas, setMas] = useState(false);
  const [remesa, setRemesa] = useState(false);
  const [remesasBanco, setRemesasBanco] = useState(false);
  const toast = useToast();
  const { studio, recibos, suscripciones, dataLoaded, resetDatosPilates } = useStudio();
  const rol = useRol();
  const verHistorial = puedeVerAuditoriaFinanciera(rol);
  // Las cifras del negocio, en el teléfono, solo a quien las ve en Manager (`lib/gestion/actor-reglas.ts`): recepción cobra sin ellas.
  const sinCifras = !(puedeVerFinanzas(rol) && puedeVer(rol, '/informes'));
  const datos = useDatosCobros();
  // Un solo canal de avisos para toda la pantalla, con el error en su color.
  const avisos: AvisosCobros = useMemo(() => ({ ok: toast.show, error: toast.showError }), [toast.show, toast.showError]);
  const acciones = useAccionesRecibo(avisos);
  // Panel nuevo (interruptor `panelNuevo`): cifras de colores arriba, la lista en su
  // tarjeta y, debajo, la gráfica y «Próximas cuotas». Apagado, todo como siempre.
  const panelNuevo = usePanelNuevo();
  // En el teléfono: pendiente y cobrado como dos cifras que se tocan, en vez de la línea o las tarjetas del ordenador.
  const estrecho = useCoincideMedio('(max-width: 767.98px)');
  const enMovil = usePanelMovil() || estrecho;
  const formaMovil = usePanelMovil() && panelNuevo;
  // Lo que pide una cifra al pulsarla: abrir «Quién me debe» ya filtrada o
  // «Próximas cuotas» a 7 días. `n` vuelve a montar las dos con lo pedido.
  const [pedido, setPedido] = useState<{ n: number; filtro: FiltroDeudas | null; dias: PlazoProximas }>({ n: 0, filtro: null, dias: 30 });

  // En el teléfono, `?tab=cobrado` no abre los totales a quien no los ve.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- el rol llega después que la URL
    if (formaMovil && sinCifras && tab === 'cobrado') setTab('deudas');
  }, [formaMovil, sinCifras, tab]);

  const secciones = useRef<HTMLElement>(null);
  useEffect(() => {
    secciones.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }, [tab]);

  // Se lee de window.location y no con useSearchParams para no suspender el
  // árbol (mismo motivo que en el resto de pantallas del panel).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = tabDeLaUrl(params.get('tab'));
    // `?tab=historial` no abre la pestaña a quien no puede verla.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lee la URL al entrar
    if (t && (t !== 'historial' || verHistorial)) setTab(t);
    // Tentare Payments se mudó a Configuración: los enlaces de antes le siguen.
    if (params.get('tab') === 'payments') window.location.replace('/configuracion/payments');
    // «Emitir una factura» / «Cobrar una mensualidad» del buscador: abre «Nuevo cobro».
    if (params.get('nuevo') === 'cobro') setNuevoCobro(true);
  }, [verHistorial]);

  // Vuelta de un pago de Stripe. SEGURIDAD: aquí no se escribe nada —el webhook
  // marca el recibo con el importe verificado contra Stripe—; solo se relee el
  // estado real. Antes bastaba el parámetro en la URL para dar un recibo por pagado.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('stripe_success') && params.get('recibo')) {
      toast.show('Pago completado. Actualizando…');
      window.history.replaceState({}, '', '/cobros?tab=deudas');
      resetDatosPilates();
      // El webhook casi siempre llega antes que este redirect; por si hay carrera,
      // se relee una vez más tras un margen breve.
      const t = setTimeout(() => resetDatosPilates(), 2500);
      return () => clearTimeout(t);
    }
    if (params.get('stripe_cancel')) {
      toast.showError('Pago cancelado.');
      window.history.replaceState({}, '', '/cobros?tab=deudas');
    }
    // Solo al entrar: la URL de vuelta se limpia en el acto.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function irA(id: TabId) {
    setTab(id);
    // La pestaña queda en la URL para poder enlazarla y para que recargar no
    // devuelva a la primera.
    window.history.replaceState({}, '', `/cobros?tab=${id}`);
  }

  function irDesdeCifra(d: DestinoCifra) {
    if (d === 'cobrado') { irA('cobrado'); return; }
    setPedido(p => ({ n: p.n + 1, filtro: d === 'atencion' ? 'ATENCION' : null, dias: d === 'proximas' ? 7 : 30 }));
    irA('deudas');
    if (d === 'proximas') {
      // Tras pintarse con los 7 días: está debajo de la lista.
      setTimeout(() => document.getElementById('proximas-cuotas')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    }
  }

  // Mientras carga el estudio, «Facturas»: la de siempre, sin parpadeo.
  const sinFacturacion = studio?.modoFacturacion === 'sin_facturas';
  const nDeudas = useMemo(() => agruparDeudas(recibos, id => !!datos.socioDe(id)).length, [recibos, datos]);
  const etiquetas: Record<TabId, string> = {
    deudas: 'Quién me debe',
    mes: 'Mes a mes',
    cobrado: 'Lo que he cobrado',
    facturas: sinFacturacion ? 'Para tu gestoría' : 'Facturas',
    historial: 'Cambios del equipo',
  };
  const tabs = TABS.filter(t => t !== 'historial' || verHistorial);
  // Un estudio que aún no ha cobrado nada ni vendido ninguna cuota o bono: en el
  // panel nuevo, el vacío que enseña en vez de una lista, una gráfica y unas
  // próximas cuotas vacías. Solo con los datos ya cargados (si no, parpadea).
  const estrenando = dataLoaded && recibos.length === 0 && suscripciones.length === 0;

  const escuchaUrl = <Suspense fallback={null}><VistaDeLaUrl nombre="tab" onValor={v => { const t = tabDeLaUrl(v) ?? 'deudas'; if (t !== 'historial' || verHistorial) setTab(t); }} /></Suspense>;
  const vacia = (
    <PantallaVacia
      imagen="cobros"
      tono="verde"
      Icono={CreditCard}
      titulo="Cobra tu primera cuota"
      texto="Aquí verás quién te debe, lo que has cobrado y lo que viene. Cada cuota o bono que vendas deja aquí su recibo, y lo que te paguen en mano lo apuntas tú."
      ejemplos={[
        { accion: 'Vende una cuota o un bono', cuando: 'y su recibo aparece aquí' },
        { accion: 'Apunta un pago en mano', cuando: 'en efectivo, Bizum o transferencia' },
        { accion: 'Cada renovación de una cuota', cuando: 'sale aquí sola el día que toca' },
      ]}
      accion={{ label: 'Nuevo cobro', onClick: () => setNuevoCobro(true), Icono: Plus }}
      secundaria={{ label: 'Crear una cuota o un bono', href: '/productos' }}
    />
  );
  const flotante = (
    <>
      {acciones.dialogos}
      <DialogoNuevoCobro abierto={nuevoCobro} onCerrar={() => setNuevoCobro(false)} avisos={avisos} />
      {datos.estudioHaceRemesas && <DialogoRemesaSepa abierto={remesa} onCerrar={() => setRemesa(false)} />}
      {datos.estudioHaceRemesas && <DialogoRemesasBanco abierto={remesasBanco} onCerrar={() => setRemesasBanco(false)} />}
      {toast.message && (
        <Toast key={toast.message} message={toast.message} variant={toast.variant} action={toast.action} onDismiss={toast.dismiss} />
      )}
    </>
  );

  if (formaMovil) {
    return (
      <Pantalla data-tour="cobros-vista">
        {escuchaUrl}
        <Cabecera titulo={tab === 'deudas' ? 'Cobros' : etiquetas[tab]} vista={tab} vistas={tabs.filter(t => !(sinCifras && t === 'cobrado')).map(t => ({ id: t, texto: etiquetas[t], n: t === 'deudas' ? nDeudas : undefined, alElegir: () => irA(t) }))}>
          <BotonCabecera etiqueta="Nuevo cobro" Icono={CirclePlus} data-tour="cobros-nuevo" onClick={() => setNuevoCobro(true)} />
          <BotonCabecera etiqueta="Más acciones de Cobros" Icono={Ellipsis} aria-haspopup="menu" onClick={() => setMas(true)} />
        </Cabecera>
        {tab === 'deudas' && !sinCifras && <CifrasCobros datos={datos} onIr={irDesdeCifra} movil />}
        {datos.cobroDelEstudio === 'NO_PUEDE' && (
          <Aviso tono="amarillo" accion={rol === 'PROPIETARIO' ? { texto: 'Ver qué pasa', href: '/configuracion/payments' } : undefined}>
            <b>Stripe no deja cobrar a la cuenta del estudio.</b> Nada se cobrará solo hasta que se resuelva; lo que te paguen en mano sí puedes apuntarlo.
          </Aviso>
        )}
        {datos.cobroDelEstudio === 'SIN_ACCESO' && (
          <Aviso tono="amarillo" accion={rol === 'PROPIETARIO' ? { texto: 'Revisar la conexión', href: '/configuracion/payments' } : undefined}>
            <b>Ahora no podemos acceder a la cuenta de Stripe del estudio.</b> Los cobros automáticos no se pueden hacer. Si te pagan en mano, apúntalo para que no se cobre otra vez después.{' '}
            {rol === 'PROPIETARIO' ? 'Si la conexión sale bien, o algún pago no te deja apuntarlo, escríbenos.' : 'La conexión la revisa el propietario; si algún pago no te deja apuntarlo, escríbenos.'}
          </Aviso>
        )}
        <DecisionesPendientes en="/cobros" />
        {tab === 'deudas' && (estrenando ? vacia : (
          <>
            <QuienMeDebe key={pedido.n} datos={datos} acciones={acciones} avisos={avisos} nueva filtroInicial={pedido.filtro} />
            {!sinCifras && <ProximasCuotasNueva key={`p${pedido.n}`} datos={datos} diasIniciales={pedido.dias} movil />}
          </>
        ))}
        {tab === 'mes' && <CuotasDelMes hoy={datos.hoy} onError={toast.showError} />}
        {tab === 'cobrado' && !sinCifras && <LoQueHeCobrado datos={datos} acciones={acciones} avisos={avisos} nueva arriba={<GraficaCobros datos={datos} />} />}
        {tab === 'facturas' && (sinFacturacion ? <ParaTuGestoria hoy={datos.hoy} avisos={avisos} /> : <PanelFacturas />)}
        {tab === 'historial' && verHistorial && studio && <HistorialDinero studioId={studio.id} />}
        <HojaAcciones
          abierta={mas} titulo="Cobros" alCerrar={() => setMas(false)}
          acciones={[
            { texto: 'Abrir la caja', icono: Store, href: '/pos' },
            ...(datos.estudioHaceRemesas ? [{ texto: 'Preparar recibos para el banco', icono: Landmark, alElegir: () => setRemesa(true) }, { texto: 'Remesas y banco', icono: Landmark, alElegir: () => setRemesasBanco(true) }] : []),
            { texto: 'Cierre del año', icono: FileText, href: '/cierre' },
          ]}
        />
        {flotante}
      </Pantalla>
    );
  }

  return (
    // `pb-24`: lo último de la pantalla (el ⋯ de «En el banco») puede subir por encima de
    // la burbuja de ayuda del panel, que vive en la esquina de abajo.
    <div data-tour="cobros-vista" className="space-y-5 pb-24">
      {escuchaUrl}
      <PageHeader
        title="Cobros"
        cuentas={{ '/cobros?tab=deudas': nDeudas }}
        description={enMovil ? undefined : panelNuevo ? 'Quién te debe, lo que has cobrado y lo que viene' : <LineaResumen datos={datos} />}
        actions={panelNuevo ? (
          <div className="flex items-center gap-2">
            {datos.estudioHaceRemesas && (
              <>
                <span className="hidden md:inline-flex"><BotonRemesaSepa /></span>
                <button type="button" onClick={() => setRemesasBanco(true)} className="hidden min-h-9 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-muted md:inline-flex">Remesas y banco</button>
                <span className="md:hidden">
                  <MenuAcciones
                    etiqueta="Más acciones de Cobros"
                    acciones={[{ texto: 'Preparar recibos para el banco', icono: Landmark, onClick: () => setRemesa(true) }, { texto: 'Remesas y banco', icono: Landmark, onClick: () => setRemesasBanco(true) }]}
                  />
                </span>
              </>
            )}
            {/* La acción principal, con el degradado del logo; el resto, con borde. */}
            <span data-tour="cobros-nuevo" className="inline-flex">
              <BotonVivo label="Nuevo cobro" Icono={Plus} onClick={() => setNuevoCobro(true)} />
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {datos.estudioHaceRemesas && (
              <>
                <span className="hidden md:inline-flex"><BotonRemesaSepa /></span>
                <button type="button" onClick={() => setRemesasBanco(true)} className="hidden min-h-9 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-muted md:inline-flex">Remesas y banco</button>
                <span className="md:hidden">
                  <MenuAcciones
                    etiqueta="Más acciones de Cobros"
                    acciones={[{ texto: 'Preparar recibos para el banco', icono: Landmark, onClick: () => setRemesa(true) }, { texto: 'Remesas y banco', icono: Landmark, onClick: () => setRemesasBanco(true) }]}
                  />
                </span>
              </>
            )}
            <button
              type="button" onClick={() => setNuevoCobro(true)} data-tour="cobros-nuevo"
              className="max-md:min-h-11 inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground transition-colors hover:brightness-95"
            >
              <Plus size={15} aria-hidden />Nuevo cobro
            </button>
          </div>
        )}
      />

      {/* Sin esto, los «Se reintenta sola» desaparecen de la lista sin que nadie diga por qué. */}
      {datos.cobroDelEstudio === 'NO_PUEDE' && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-[13px] text-foreground">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <p>
            <b className="font-semibold">Stripe no deja cobrar a la cuenta del estudio.</b> Nada se cobrará solo hasta que se resuelva; lo que te paguen en mano sí puedes apuntarlo.
            {rol === 'PROPIETARIO' && <>{' '}<Link href="/configuracion/payments" className="font-medium underline underline-offset-2">Ver qué pasa</Link></>}
          </p>
        </div>
      )}
      {/* Stripe contesta que no tenemos acceso a la cuenta. No se sabe por qué: ni se culpa al estudio ni se habla de impago.
          El enlace va a Payments, que le pregunta a Stripe: la tarjeta de Conexiones dice «Conectado» con solo tener cuenta. */}
      {datos.cobroDelEstudio === 'SIN_ACCESO' && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-[13px] text-foreground">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <p>
            <b className="font-semibold">Ahora no podemos acceder a la cuenta de Stripe del estudio.</b> Mientras siga así, los cobros automáticos no se pueden hacer. Si te pagan en mano, apúntalo para que no se cobre otra vez después.{' '}
            {rol === 'PROPIETARIO'
              ? <><Link href="/configuracion/payments" className="font-medium underline underline-offset-2">Revisa la conexión</Link>: si sale conectada, o si algún pago no te deja apuntarlo, escríbenos.</>
              : 'La conexión la revisa el propietario; si algún pago no te deja apuntarlo, escríbenos.'}
          </p>
        </div>
      )}

      <DecisionesPendientes en="/cobros" />

      {enMovil ? <ResumenCobrosMovil datos={datos} activa={tab} onVer={irA} />
        : panelNuevo && <CifrasCobros datos={datos} onIr={irDesdeCifra} />}

      {/* `max-w-full` + scroll: en un móvil de 375 px las cuatro no caben. */}
      <nav ref={secciones} data-tour="cobros-secciones" data-vistas-en-menu aria-label="Secciones de Cobros" className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl bg-muted p-1">
        {tabs.map(t => (
          <button
            key={t} type="button" aria-current={tab === t ? 'page' : undefined}
            onClick={() => irA(t)}
            className={cn(
              // Con el dedo, 36 de alto + los 4 de relleno de la barra = los 44 de su
              // zona táctil; más no cabe, que la barra recorta (`overflow-x-auto`).
              'zona-tactil whitespace-nowrap rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-colors tactil:min-h-9',
              tab === t ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {etiquetas[t]}
            {t === 'deudas' && nDeudas > 0 && <span className="ml-1.5 tabular-nums text-muted-foreground">{nDeudas}</span>}
          </button>
        ))}
      </nav>

      {tab === 'deudas' && (panelNuevo ? (estrenando ? (
        vacia
      ) : (
        <>
          <QuienMeDebe key={pedido.n} datos={datos} acciones={acciones} avisos={avisos} nueva filtroInicial={pedido.filtro} />
          {/* Como «Cuentas» de Bonsai: lo cobrado mes a mes y lo que viene, debajo de lo que se debe. */}
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <GraficaCobros datos={datos} onVerCobrado={() => irA('cobrado')} />
            <ProximasCuotasNueva key={pedido.n} datos={datos} diasIniciales={pedido.dias} />
          </div>
        </>
      )) : <QuienMeDebe datos={datos} acciones={acciones} avisos={avisos} />)}
      {tab === 'mes' && <CuotasDelMes hoy={datos.hoy} onError={toast.showError} />}
      {tab === 'cobrado' && <LoQueHeCobrado datos={datos} acciones={acciones} avisos={avisos} nueva={panelNuevo} />}
      {tab === 'facturas' && (sinFacturacion ? <ParaTuGestoria hoy={datos.hoy} avisos={avisos} /> : <PanelFacturas />)}
      {tab === 'historial' && verHistorial && studio && <HistorialDinero studioId={studio.id} />}
      {flotante}
    </div>
  );
}

/** La línea que responde a las dos preguntas: quién me debe y cuánto he cobrado. */
function LineaResumen({ datos }: { datos: DatosCobros }) {
  const r = useResumenCobros(datos);

  return (
    <span data-tour="cobros-resumen" className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[15px] text-foreground" data-testid="linea-resumen-cobros">
      <span>Te deben <b className="font-semibold tabular-nums"><CifraPrivada inline>{formatEuro(r.deben)}</CifraPrivada></b></span>
      {r.clientas > 0 && <span className="text-muted-foreground">· {r.clientas} {r.clientas === 1 ? 'cliente' : 'clientes'}</span>}
      {r.enElBanco > 0 && <span className="text-muted-foreground">· <CifraPrivada inline>{formatEuro(r.enElBanco)}</CifraPrivada> en el banco</span>}
      <span className="mx-1 hidden text-border sm:inline" aria-hidden>|</span>
      <span className="basis-full sm:basis-auto">Cobrado en {r.nombreMes} <b className="font-semibold tabular-nums"><CifraPrivada inline>{formatEuro(r.cobrado)}</CifraPrivada></b></span>
      {r.diferencia != null && r.comparacion && (
        <span className="text-muted-foreground">
          · <CifraPrivada inline>{`${r.diferencia >= 0 ? '+' : '−'}${formatEuro(Math.abs(r.diferencia))}`}</CifraPrivada> que {r.comparacion}
        </span>
      )}
    </span>
  );
}
