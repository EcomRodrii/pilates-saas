'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Lo que todas las piezas de Cobros necesitan saber de un recibo y de una
// clienta, calculado una vez por render y no por fila: mapas por id (no `.find`
// en cada fila, que con cientos de recibos se nota) y las reglas puras de
// `lib/cobros/` ya alimentadas con los datos del contexto.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useMemo, useState } from 'react';
import { authHeader } from '@/lib/api-client';
import { useStudio } from '@/lib/studio-context';
import type { Factura, Recibo, Socio, Suscripcion } from '@/lib/types';
import { accionesDeRecibo, type AccionDeRecibo } from '@/lib/cobros/acciones-de-recibo';
import { comoSeLePuedeCobrar, type MedioDeCobro } from '@/lib/cobros/medio-de-cobro';
import { estudioNoPuedeCobrar, reintentoAutomatico, type CobroDelEstudio, type ReintentoAutomatico } from '@/lib/cobros/reintento-automatico';
import { cuandoSera } from '@/lib/clientas/textos';
import { hoyEnEstudio } from '@/lib/utils';
import { emiteFacturas } from '@/lib/factura-automatica';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export interface DatosCobros {
  hoy: string;
  ahora: Date;
  socioDe: (id: string | null) => Socio | undefined;
  nombreDe: (id: string | null) => string;
  facturaDe: (reciboId: string) => Factura | undefined;
  cuotaDe: (suscripcionId: string | null) => Suscripcion | undefined;
  estudioConStripe: boolean;
  /** Si el cobro diario puede cobrar hoy en este estudio. `null`: aún no se sabe, y no se afirma que no. */
  cobroDelEstudio: CobroDelEstudio | null;
  estudioHaceRemesas: boolean;
  estudioFactura: boolean;
  /** ¿Se han leído sus datos de pago? (la RPC privada puede fallar) */
  datosDePagoLeidos: boolean;
  mandatosCargados: boolean;
  mandatoVigente: (socioId: string | null) => boolean;
  algunMandato: (socioId: string | null) => boolean;
  medioDe: (socioId: string) => MedioDeCobro;
  reintentoDe: (r: Recibo) => ReintentoAutomatico | null;
  /** «el martes 6 oct», o `null` si no se cobra solo. */
  seCobraSoloEl: (r: Recibo) => string | null;
  accionesDe: (r: Recibo) => AccionDeRecibo[];
}

/** «el martes 6 oct» / «mañana» / «hoy», en día del estudio. */
export function cuandoEnPalabras(instante: Date, hoy: string): string {
  const dia = hoyEnEstudio(instante);
  const dow = new Date(`${dia}T12:00:00Z`).getUTCDay();
  return cuandoSera(dia, hoy, DIAS[dow]);
}

/**
 * Que la cuenta esté conectada no quiere decir que Stripe la deje cobrar. Se pregunta al abrir Cobros y, mientras la
 * respuesta no sea que sí, al volver a la pestaña: lo normal es irse a Stripe a arreglarlo.
 */
function useCobroDelEstudio(cuenta: string | null): CobroDelEstudio | null {
  const [leido, setLeido] = useState<{ cuenta: string; estado: CobroDelEstudio } | null>(null);
  useEffect(() => {
    if (!cuenta) return;
    let vivo = true;
    let ultimo: CobroDelEstudio | null = null;
    const preguntar = async () => {
      const r = await fetch('/api/cobros/cobro-automatico', { headers: await authHeader() }).catch(() => null);
      const c = r?.ok ? await r.json().catch(() => null) as { estado?: CobroDelEstudio } | null : null;
      if (vivo && c?.estado) { ultimo = c.estado; setLeido({ cuenta, estado: c.estado }); }
    };
    const alVolver = () => { if (document.visibilityState === 'visible' && ultimo && ultimo !== 'PUEDE') void preguntar(); };
    void preguntar();
    document.addEventListener('visibilitychange', alVolver);
    return () => { vivo = false; document.removeEventListener('visibilitychange', alVolver); };
  }, [cuenta]);
  return leido && leido.cuenta === cuenta ? leido.estado : null;
}

export function useDatosCobros(): DatosCobros {
  const { studio, socios, facturas, suscripciones, mandatosSepa, estadoMandatosSepa, datosIncompletos } = useStudio();
  const cobroDelEstudio = useCobroDelEstudio(studio?.stripeAccountId ?? null);

  return useMemo(() => {
    const ahora = new Date();
    const hoy = hoyEnEstudio(ahora);
    const sociosPorId = new Map(socios.map(s => [s.id, s]));
    const facturaPorRecibo = new Map<string, Factura>();
    for (const f of facturas) if (f.reciboId) facturaPorRecibo.set(f.reciboId, f);
    const cuotaPorId = new Map(suscripciones.map(s => [s.id, s]));
    const vigentes = new Set<string>(), alguno = new Set<string>();
    for (const m of mandatosSepa) {
      alguno.add(m.socioId);
      if (m.estado === 'VIGENTE') vigentes.add(m.socioId);
    }
    const estudioConStripe = !!studio?.stripeAccountId;
    const estudioHaceRemesas = !!(studio?.sepaAcreedorId && studio?.sepaIban && studio?.sepaTitular);
    const estudioFactura = emiteFacturas(studio?.modoFacturacion);
    const datosDePagoLeidos = !datosIncompletos.includes('socios');
    const mandatosCargados = estadoMandatosSepa === 'listo';

    const socioDe = (id: string | null) => (id ? sociosPorId.get(id) : undefined);
    const pagoDe = (socioId: string | null) => {
      const s = socioDe(socioId);
      return s && datosDePagoLeidos ? s : null;
    };
    const medios = new Map<string, MedioDeCobro>();
    const medioDe = (socioId: string): MedioDeCobro => {
      let m = medios.get(socioId);
      if (!m) {
        m = comoSeLePuedeCobrar({
          clienta: pagoDe(socioId), estudioConStripe, estudioNoCobra: estudioNoPuedeCobrar(cobroDelEstudio), estudioHaceRemesas, mandatosCargados,
          tieneMandatoVigente: vigentes.has(socioId), ahora,
        });
        medios.set(socioId, m);
      }
      return m;
    };
    const reintentoDe = (r: Recibo) => reintentoAutomatico({
      recibo: { estado: r.estado, proximoReintento: r.proximoReintento ?? null, trasCancelarCuota: r.trasCancelarCuota ?? null, confirmacionPendienteDesde: r.confirmacionPendienteDesde ?? null },
      cuota: r.suscripcionId ? (cuotaPorId.get(r.suscripcionId) ?? null) : null,
      estudioConStripe, cobroDelEstudio, clienta: pagoDe(r.socioId), ahora,
    });
    const seCobraSoloEl = (r: Recibo) => {
      const x = reintentoDe(r);
      return x?.tipo === 'SE_COBRA_SOLO' ? cuandoEnPalabras(x.cuando, hoy) : null;
    };
    const accionesDe = (r: Recibo) => {
      const medio = r.socioId ? medioDe(r.socioId) : null;
      const f = facturaPorRecibo.get(r.id);
      return accionesDeRecibo(r, {
        factura: f ? { numero: f.numeroCompleto } : null,
        estudioFactura, estudioHaceRemesas,
        mandatoVigente: !!r.socioId && vigentes.has(r.socioId),
        algunMandato: !r.socioId ? false : mandatosCargados ? alguno.has(r.socioId) : null,
        cobroSinElla: medio?.estado === 'LISTO' && medio.online ? { boton: medio.online.boton } : null,
        cuota: r.suscripcionId ? (cuotaPorId.get(r.suscripcionId) ?? null) : null,
        seCobraSoloEl: seCobraSoloEl(r),
      });
    };
    return {
      hoy, ahora, socioDe,
      nombreDe: (id: string | null) => {
        if (!id) return 'Venta de mostrador';
        const s = sociosPorId.get(id);
        return s ? `${s.nombre} ${s.apellidos ?? ''}`.trim() : 'Cliente eliminado';
      },
      facturaDe: (reciboId: string) => facturaPorRecibo.get(reciboId),
      cuotaDe: (id: string | null) => (id ? cuotaPorId.get(id) : undefined),
      estudioConStripe, cobroDelEstudio, estudioHaceRemesas, estudioFactura, datosDePagoLeidos, mandatosCargados,
      mandatoVigente: (id: string | null) => !!id && vigentes.has(id),
      algunMandato: (id: string | null) => !!id && alguno.has(id),
      medioDe, reintentoDe, seCobraSoloEl, accionesDe,
    };
  }, [studio, socios, facturas, suscripciones, mandatosSepa, estadoMandatosSepa, datosIncompletos, cobroDelEstudio]);
}
