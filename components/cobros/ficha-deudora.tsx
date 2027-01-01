'use client';

// La ficha de quien debe (decisión 2 de las maquetas aprobadas el 2-oct-2026):
// con qué se le puede cobrar —lo que hoy solo se descubre cuando algo falla— y
// SOLO los botones que funcionan para ella. Al lado de la lista desde 1180 px; en
// un cajón o una hoja por debajo (lo decide quien la pinta).

import { fechaDelCiclo } from '@/lib/billing/fecha-del-ciclo';
import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, Banknote, Building2, CalendarClock, ChevronRight, CreditCard, Link2, Loader2, MessageCircle, MoreHorizontal, UserRound, X,
} from 'lucide-react';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { useCoincideMedio } from '@/lib/hooks/use-coincide-medio';
import { useStudio } from '@/lib/studio-context';
import type { MetodoCobro, Recibo } from '@/lib/types';
import { cn, formatEuro } from '@/lib/utils';
import { fechaCorta, colorDeAvatar } from '@/lib/clientas/textos';
import { estadoVisible, notaDeRecibo, TEXTO_ESTADO, type GrupoDeDeuda } from '@/lib/cobros/deudas';
import { TEXTO_PEDIR_TARJETA } from '@/lib/cobros/medio-de-cobro';
import { mensajeDeudaWhatsApp } from '@/lib/cobros/mensaje-deuda';
import { resumenDeLote, textoLoteCobrado } from '@/lib/cobros/marcar-cobrado';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { MenuAcciones, type AccionMenu } from '@/components/ui/menu-acciones';
import { ProfileAvatar } from '@/components/ui/profile-avatar';
import { CifraPrivada } from '@/components/ui/cifra-privada';
import { Boton, Renglon, Seccion, Tarjeta } from '@/components/movil/piezas';
import { DialogoMetodoCobro } from './dialogo-metodo-cobro';
import { MenuRecibo } from './menu-recibo';
import { PastillaEstado } from './piezas';
import type { AccionesRecibo, AvisosCobros } from './use-acciones-recibo';
import type { DatosCobros } from './use-datos-cobros';

export function FichaDeudora({ grupo, datos, acciones, avisos, onCerrar, movil = false }: {
  /** Con la forma nueva del teléfono: va dentro de su hoja, que ya trae el nombre y el botón de cerrar. */
  movil?: boolean;
  grupo: GrupoDeDeuda<Recibo>;
  datos: DatosCobros;
  acciones: AccionesRecibo;
  avisos: AvisosCobros;
  onCerrar: () => void;
}) {
  const { studio, cobrarRecibosDeUnaClienta } = useStudio();
  const [eligiendo, setEligiendo] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  const estrecho = useCoincideMedio('(max-width: 767.98px)');
  const enMovil = usePanelMovil() || estrecho;
  const socio = datos.socioDe(grupo.socioId);
  const nombre = datos.nombreDe(grupo.socioId);
  const esClienta = grupo.tipo === 'CLIENTA' && !!socio;
  const medio = esClienta ? datos.medioDe(socio.id) : null;

  // «Cobrar con su tarjeta»: solo lo que el servidor cobra así y nadie más va a cobrar.
  const cobrablesSinElla = grupo.recibos.filter(r =>
    (r.estado === 'PENDIENTE' || r.estado === 'FALLIDO')
    && !datos.seCobraSoloEl(r)
    && datos.cuotaDe(r.suscripcionId)?.estado !== 'PAUSADA');
  const totalSinElla = cobrablesSinElla.reduce((t, r) => t + r.importe, 0);
  // Todo entra en «Cobrar X €»: el servidor mira cada recibo justo antes. Un enlace de
  // pago abierto lo cierra en Stripe, y un cobro del datáfono abandonado lo cancela; si
  // ya se pagó o sigue en curso, ese recibo no se cobra y se dice.
  const conPagoAbierto = grupo.recibos.some(r => !!r.checkoutSessionId || !!r.cobroMostradorPi);
  const aCobrar = grupo.recibos;
  const totalACobrar = aCobrar.reduce((t, r) => t + r.importe, 0);

  // Lo que el cobro automático ya va a hacer (o no) con sus recibos.
  const reintentos = grupo.recibos.map(r => ({ r, x: datos.reintentoDe(r) })).filter(({ x }) => x !== null);
  const seCobraSolo = reintentos.find(({ x }) => x?.tipo === 'SE_COBRA_SOLO');
  const noSeCobraSolo = reintentos.find(({ x }) => x?.tipo === 'NO_SE_COBRA_SOLO');

  const mensaje = esClienta ? mensajeDeudaWhatsApp({ nombre, estudio: studio?.nombre ?? 'el estudio', recibos: grupo.recibos }) : null;
  const whatsapp = esClienta && mensaje ? enlaceWhatsApp(socio.telefono, mensaje) : null;

  const cobroSinElla = medio?.estado === 'LISTO' && medio.online && cobrablesSinElla.length > 0 ? medio.online.boton : null;
  const pedirTarjeta = medio?.estado === 'LISTO' && medio.pedirTarjeta && socio ? TEXTO_PEDIR_TARJETA[medio.pedirTarjeta] : null;
  const cobrarSinElla = () => acciones.cobrarSinEllaTodo(cobrablesSinElla, `Cobrar ${formatEuro(totalSinElla)}`);
  // En el teléfono solo «Cobrar» queda a la vista: lo demás, en una hoja, con las mismas acciones.
  const secundarias: AccionMenu[] = [
    ...(cobroSinElla ? [{ texto: cobroSinElla, icono: CreditCard, onClick: cobrarSinElla }] : []),
    ...(pedirTarjeta && socio ? [{ texto: pedirTarjeta, icono: Link2, onClick: () => acciones.pedirTarjeta(socio.id) }] : []),
    ...(whatsapp ? [{ texto: 'Escribirle por WhatsApp', icono: MessageCircle, nota: `«${mensaje}»`, onClick: () => { window.open(whatsapp, '_blank', 'noopener,noreferrer'); } }] : []),
  ];

  async function cobrarTodo(metodo: MetodoCobro, ids: string[], fecha?: string) {
    if (cobrando) return;
    setCobrando(true);
    // Solo lo que se ha dejado marcado en el diálogo.
    const elegidos = aCobrar.filter(r => ids.includes(r.id));
    const desenlaces = await cobrarRecibosDeUnaClienta(elegidos.map(r => r.id), metodo, fecha);
    setCobrando(false);
    const resumen = resumenDeLote(desenlaces);
    // Nunca «todo cobrado» si fue parcial.
    if (!resumen.ok) { avisos.error(resumen.error); return; }
    // Las penalizaciones anuladas no se cobran: se dice cuáles y cuánto.
    const anulados = new Set(desenlaces.filter(d => d.resultado === 'penalizacion_anulada').map(d => d.reciboId));
    const saltados = elegidos.filter(r => anulados.has(r.id));
    if (resumen.cobrados === 0 && resumen.yaEstaban > 0 && saltados.length === 0) { avisos.ok('Ya estaba cobrado.'); return; }
    // El texto corto solo si no quedó nada por decir: la factura sin sellar, el plan
    // sin entregar («renuévalo a mano») o la renovación completándose sola («no la
    // renueves a mano») se dicen también con un único recibo.
    const algoQueDecir = resumen.sinFactura > 0 || resumen.sinRenovar > 0 || resumen.renovacionEnCurso > 0;
    const texto = elegidos.length === 1 && resumen.cobrados === 1 && !algoQueDecir
      ? `Cobro registrado: ${formatEuro(elegidos[0].importe)} de ${nombre}.`
      : `${textoLoteCobrado(resumen, saltados)} · ${nombre}.`;
    // Un plan sin entregar pide actuar: en rojo. La renovación en curso es un aviso: en verde.
    if (resumen.cobrados === 0 || resumen.sinRenovar > 0) avisos.error(texto); else avisos.ok(texto);
  }

  const pregunta = (
    <DialogoMetodoCobro
      abierto={eligiendo}
      titulo="¿Cómo te ha pagado?"
      sinEspecificar={false}
      detalle={nombre}
      recibos={aCobrar}
      onCerrar={() => setEligiendo(false)}
      onElegir={(m, ids, fecha) => { setEligiendo(false); if (m) void cobrarTodo(m, ids, fecha); }}
    />
  );

  if (movil) {
    return (
      <div data-testid="ficha-deudora">
        <p className="mv-grande"><strong><CifraPrivada inline>{formatEuro(grupo.total)}</CifraPrivada></strong><span>Lo debe desde el {fechaCorta(grupo.desde, datos.hoy)}</span></p>
        <div className="mv-botones">
          <Boton tono="negro" onClick={() => setEligiendo(true)} disabled={cobrando || aCobrar.length === 0}>
            {cobrando && <Loader2 size={18} className="animate-spin" aria-hidden />}Cobrar <CifraPrivada inline>{formatEuro(totalACobrar)}</CifraPrivada>
          </Boton>
        </div>
        {conPagoAbierto && <p className="mv-nota mv-hueco">Si tiene abierto un enlace de pago o un cobro en el datáfono, al cobrarlo aquí se cierra. Si ya lo había pagado, no se cobra otra vez.</p>}
        <div className="mv-hueco" />
        <Tarjeta rayas>
          {cobroSinElla && <Renglon Icono={CreditCard} texto={cobroSinElla} alPulsar={cobrarSinElla} />}
          {pedirTarjeta && socio && <Renglon Icono={Link2} texto={pedirTarjeta} alPulsar={() => acciones.pedirTarjeta(socio.id)} />}
          {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="mv-renglon"><MessageCircle size={21} aria-hidden /><span data-centro><b>Escribirle por WhatsApp</b><small>«{mensaje}»</small></span></a>}
          {esClienta && <Renglon Icono={UserRound} texto="Ver su ficha completa" href={`/clientas/${socio.id}`} />}
        </Tarjeta>
        {medio && (
          <>
            <Seccion titulo="Cómo se le puede cobrar" />
            <Tarjeta>
              {medio.estado === 'COMPROBANDO' && <Renglon texto="Comprobando sus datos de pago…" />}
              {medio.estado === 'SIN_LEER' && <Renglon texto="No hemos podido leer sus datos de pago. Recarga la página para verlos." />}
              {medio.estado === 'LISTO' && medio.lineas.map(l => <Renglon key={l} Icono={l.startsWith('Domiciliación') ? Building2 : l.startsWith('Sin tarjeta') ? Banknote : CreditCard} texto={l} />)}
              {medio.estado === 'LISTO' && medio.aviso && <Renglon Icono={AlertTriangle} texto={medio.aviso} nota="Con la tarjeta caducada no se le puede cobrar sin ella. Pídele una nueva." />}
              {seCobraSolo?.x?.tipo === 'SE_COBRA_SOLO' && <Renglon Icono={CalendarClock} texto={`Se reintenta sola ${datos.seCobraSoloEl(seCobraSolo.r)} por la mañana`} />}
              {noSeCobraSolo?.x?.tipo === 'NO_SE_COBRA_SOLO' && <Renglon Icono={AlertTriangle} texto={noSeCobraSolo.x.motivo} />}
            </Tarjeta>
          </>
        )}
        <Seccion titulo={grupo.recibos.length === 1 ? 'Su recibo' : 'Sus recibos'} />
        <Tarjeta rayas>
          {grupo.recibos.map(r => {
            const nota = notaDeRecibo(r, datos.hoy);
            const estado = estadoVisible(r);
            const vence = `Vence el ${fechaCorta(fechaDelCiclo(r) ?? r.fechaVencimiento, datos.hoy)}`;
            return (
              <div key={r.id} data-recibo={r.id}>
                <MenuRecibo
                  recibo={r} datos={datos} acciones={acciones} titulo={r.concepto}
                  fila={{
                    lee: [formatEuro(r.importe), vence, estado && TEXTO_ESTADO[estado], nota].filter(Boolean).join(', '),
                    contenido: (
                      <>
                        <span data-centro><b>{r.concepto}</b><small>{vence}{estado && estado !== 'SIN_COBRAR' && <> · <span className="mv-mal">{TEXTO_ESTADO[estado]}</span></>}{nota ? ` · ${nota}` : ''}</small></span>
                        <span data-valor="fuerte"><CifraPrivada inline>{formatEuro(r.importe)}</CifraPrivada></span>
                        <MoreHorizontal size={20} data-flecha aria-hidden />
                      </>
                    ),
                  }}
                />
              </div>
            );
          })}
        </Tarjeta>
        {pregunta}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ficha-deudora">
      <div className="flex items-start gap-3 border-b border-border p-4">
        {socio
          ? <ProfileAvatar avatarId={socio.avatar} nombre={socio.nombre} apellidos={socio.apellidos} color={colorDeAvatar(`${socio.nombre}${socio.apellidos}`)} size="md" />
          : <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Banknote size={18} aria-hidden /></span>}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-semibold text-foreground">{nombre}</p>
          <p className="text-[13.5px] text-muted-foreground">
            Debe <b className="font-semibold tabular-nums text-foreground"><CifraPrivada inline>{formatEuro(grupo.total)}</CifraPrivada></b> · desde el {fechaCorta(grupo.desde, datos.hoy)}
          </p>
          {esClienta && (
            <Link href={`/clientas/${socio.id}`} className="mt-1 inline-flex items-center gap-0.5 text-[12.5px] font-medium text-brand-medio hover:underline">
              Ver su ficha completa <ChevronRight size={12} aria-hidden />
            </Link>
          )}
        </div>
        <button type="button" onClick={onCerrar} aria-label="Cerrar la ficha" className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X size={18} />
        </button>
      </div>

      {/* Margen abajo (y al desplazarse): el botón flotante del panel vive en esa esquina y
          tapaba el ⋯ del último recibo. */}
      <div className="min-h-0 flex-1 scroll-pb-24 space-y-3 overflow-y-auto overscroll-contain p-4 pb-24">
        {esClienta && medio && (
          <div className="rounded-lg border border-border px-3 py-2.5">
            <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">Cómo se le puede cobrar</p>
            {medio.estado === 'COMPROBANDO' && <p className="mt-1 text-[13px] text-muted-foreground">Comprobando sus datos de pago…</p>}
            {medio.estado === 'SIN_LEER' && <p className="mt-1 text-[13px] text-muted-foreground">No hemos podido leer sus datos de pago. Recarga la página para verlos.</p>}
            {medio.estado === 'LISTO' && (
              <ul className="mt-1 space-y-0.5">
                {medio.lineas.map(l => (
                  <li key={l} className="flex items-center gap-1.5 text-[13px] text-foreground">
                    {l.startsWith('Domiciliación') ? <Building2 size={15} className="text-muted-foreground" aria-hidden />
                      : l.startsWith('Sin tarjeta') ? <Banknote size={15} className="text-muted-foreground" aria-hidden />
                      : <CreditCard size={15} className="text-muted-foreground" aria-hidden />}
                    {l}
                  </li>
                ))}
              </ul>
            )}
            {medio.estado === 'LISTO' && medio.aviso && (
              <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px] text-foreground">
                <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warning" aria-hidden />
                {medio.aviso}: con la tarjeta caducada no se le puede cobrar sin ella. Pídele una nueva.
              </p>
            )}
            {seCobraSolo?.x?.tipo === 'SE_COBRA_SOLO' && (
              <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <CalendarClock size={13} aria-hidden />Se reintenta sola {datos.seCobraSoloEl(seCobraSolo.r)} por la mañana
              </p>
            )}
            {noSeCobraSolo?.x?.tipo === 'NO_SE_COBRA_SOLO' && (
              <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px] text-foreground">
                <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warning" aria-hidden />{noSeCobraSolo.x.motivo}
              </p>
            )}
          </div>
        )}

        <div className="grid gap-2">
          <button
            type="button"
            onClick={() => setEligiendo(true)}
            disabled={cobrando || aCobrar.length === 0}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-[14px] font-semibold text-brand-foreground transition-colors hover:brightness-95 disabled:opacity-60"
          >
            {cobrando && <Loader2 size={15} className="animate-spin" aria-hidden />}
            Cobrar <CifraPrivada inline>{formatEuro(totalACobrar)}</CifraPrivada>
          </button>
          <p className="-mt-1 text-[12px] text-muted-foreground">Eliges cómo te paga: efectivo, tarjeta del mostrador, Bizum o transferencia.</p>
          {conPagoAbierto && (
            <p className="-mt-1 flex items-start gap-1.5 text-[12px] text-muted-foreground">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warning" aria-hidden />
              Si tiene abierto un enlace de pago o un cobro en el datáfono, al cobrarlo aquí se cierra. Si ya lo había pagado, no se cobra otra vez.
            </p>
          )}
          {enMovil ? secundarias.length > 0 && (
            <MenuAcciones
              acciones={secundarias} titulo={nombre} etiqueta={`Más opciones de cobro de ${nombre}`} ancho="ancho"
              boton="Más opciones"
              claseBoton="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-border bg-card px-4 text-[14px] font-medium text-foreground"
            />
          ) : (
            <>
            {cobroSinElla && (
              <button
                type="button"
                onClick={cobrarSinElla}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-[14px] font-medium text-foreground transition-colors hover:bg-muted"
              >
                <CreditCard size={15} aria-hidden />{cobroSinElla}
              </button>
            )}
            {pedirTarjeta && socio && (
              <button
                type="button"
                onClick={() => acciones.pedirTarjeta(socio.id)}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-[14px] font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Link2 size={15} aria-hidden />{pedirTarjeta}
              </button>
            )}
            {whatsapp && (
              <>
                <a
                  href={whatsapp} target="_blank" rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-[14px] font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <MessageCircle size={15} aria-hidden />Escribirle por WhatsApp
                </a>
                <p className="-mt-1 rounded-lg bg-muted px-3 py-2 text-[12px] text-muted-foreground text-pretty">«{mensaje}»</p>
              </>
            )}
            </>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">{grupo.recibos.length === 1 ? 'Su recibo' : 'Sus recibos'}</p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {grupo.recibos.map(r => {
              const nota = notaDeRecibo(r, datos.hoy);
              const estado = estadoVisible(r);
              return (
                <li key={r.id} data-recibo={r.id} className="flex items-start gap-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-foreground">{r.concepto}</p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">Vence el {fechaCorta(fechaDelCiclo(r) ?? r.fechaVencimiento, datos.hoy)}{nota ? ` · ${nota}` : ''}</p>
                  </div>
                  <div className={cn('flex flex-col items-end gap-1')}>
                    <span className="text-[13px] font-semibold tabular-nums text-foreground"><CifraPrivada inline>{formatEuro(r.importe)}</CifraPrivada></span>
                    {estado && <PastillaEstado estado={estado} />}
                  </div>
                  <MenuRecibo recibo={r} datos={datos} acciones={acciones} titulo={r.concepto} />
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {pregunta}
    </div>
  );
}
