// Reactivar una suscripción CANCELADA desde el panel, por el servidor.
//
// Lo que se cobra lo decide la base (`reactivar_suscripcion`, migr 20261220203152) con
// los candados cogidos: periodo pagado y vigente → sin cobro; recibo pendiente del
// periodo → ese mismo recibo; vencido o sin pagar → ciclo nuevo con su recibo;
// cortesía → sin cobro y solo con permiso de cortesías; Stripe → no se toca. Aquí se
// calcula SOLO el ciclo nuevo (las mismas funciones que un alta) y quién puede.
//
// Dos pasos: `consultar` (lo que ve recepción antes de confirmar) y `confirmar` con el
// importe que vio. Si entre medias cambia, no se guarda nada (409).
//
// Sin alias `@/` en imports de valor: se prueba con `node --test`.
import { puedeMoverDinero } from '../permisos-reglas.ts';
import { cicloYCobroDeAlta, normalizarDiasMinimos } from './prorrateo.ts';
import { autorizarCortesia, type DepsCortesia, type Respuesta, type SesionCortesia } from './cortesia-servidor.ts';
import type { EntradaServidor } from '../auditoria/entrada-servidor.ts';
import type { Rol } from '../types';

export type CasoReactivacion = 'PERIODO_PAGADO' | 'RECIBO_PENDIENTE' | 'NUEVO_CICLO' | 'CORTESIA';

export interface PeticionReactivarTx {
  studioId: string;
  suscripcionId: string;
  hoy: string;
  ciclo: { fecha_fin: string | null; sesiones_restantes: number | null; importe: number; concepto: string; caso_esperado?: CasoReactivacion };
  reciboId: string;
  cortesiaAutorizada: boolean;
  confirmar: boolean;
  importeEsperado: number | null;
  auditoria: EntradaServidor;
}

export type ResultadoReactivarTx =
  | { ok: true; caso: CasoReactivacion; importe: number; reciboId: string | null; fechaFin: string | null; sesionesRestantes: number | null; cicloNuevo: boolean }
  | { ok: false; codigo: CodigoReactivar; mensaje: string };

export type CodigoReactivar =
  | 'SUSCRIPCION_NO_ENCONTRADA' | 'NO_CANCELADA' | 'CUOTA_PAUSADA' | 'CUOTA_STRIPE' | 'CUOTA_DUPLICADA' | 'PLAN_NO_VALIDO'
  | 'SIN_PERMISO_CORTESIA' | 'REACTIVACION_CAMBIADA' | 'CUPO_ALTAS_LLENO' | 'REVISAR_PAGO' | 'RECIBO_IMPAGADO'
  | 'BONO_COMBINADO_SALDO_PARCIAL' | 'ERROR';

export interface DepsReactivar extends Pick<DepsCortesia, 'ajusteRecepcion' | 'cobroProporcional' | 'leerPlan' | 'ahoraISO' | 'hoy'> {
  /** La suscripción (de este estudio) que se quiere reactivar; `'ERROR'` si no se pudo leer. */
  leerParaReactivar(studioId: string, id: string): Promise<{ socio_id: string; plan_id: string; es_cortesia: boolean } | null | 'ERROR'>;
  reactivarTx(p: PeticionReactivarTx): Promise<ResultadoReactivarTx>;
  /** Un id de recibo nuevo (aleatorio). */
  nuevoId(): string;
}

const ID_EXISTENTE = /^[A-Za-z0-9_.:-]{1,200}$/;
const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const MENSAJES: Record<Exclude<CodigoReactivar, 'ERROR'>, [number, string]> = {
  SUSCRIPCION_NO_ENCONTRADA: [404, 'Esa suscripción no existe en tu estudio.'],
  NO_CANCELADA: [409, 'Esta suscripción ya no está cancelada. Recarga la ficha.'],
  CUOTA_PAUSADA: [409, 'Está pausada: usa «Reanudar», que respeta las condiciones de la pausa.'],
  CUOTA_STRIPE: [409, 'Esta cuota se cobra con Stripe: reactívala desde su suscripción de Stripe. Aquí no se crea ningún recibo.'],
  CUOTA_DUPLICADA: [409, 'Ya tiene otra cuota mensual activa o pausada: no se reactiva una segunda.'],
  PLAN_NO_VALIDO: [409, 'El plan de esta suscripción ya no existe o su venta está cerrada.'],
  SIN_PERMISO_CORTESIA: [403, 'Es una cortesía: reactivarla necesita el permiso de dar cortesías.'],
  REACTIVACION_CAMBIADA: [409, 'El importe ha cambiado mientras tanto. Revísalo y confirma otra vez.'],
  CUPO_ALTAS_LLENO: [409, 'Ese plan está completo de momento: no queda plaza para reactivarla.'],
  BONO_COMBINADO_SALDO_PARCIAL: [409, 'No consta de qué actividad son las sesiones que le quedan, así que no se puede reactivar con ellas. Asígnale un bono nuevo.'],
  RECIBO_IMPAGADO: [409, 'Tiene un recibo impagado de esta suscripción (fallaron los reintentos de cobro). Cóbralo o anúlalo en Pagos antes de reactivarla.'],
  REVISAR_PAGO: [409, 'No consta cómo se pagó su periodo actual (no tiene recibo propio ni venta cobrada). Revisa sus recibos antes: no se le cobra otra vez ni se reactiva gratis.'],
};

export const FRASE_CASO: Record<CasoReactivacion, string> = {
  PERIODO_PAGADO: 'Tiene el periodo pagado y vigente: se reactiva sin cobrar.',
  RECIBO_PENDIENTE: 'Tiene un recibo de este periodo sin cobrar: se reactiva con ese recibo (no se crea otro), que sigue pendiente de cobro en Pagos.',
  NUEVO_CICLO: 'Su periodo ha vencido o no está pagado: empieza un ciclo nuevo hoy.',
  CORTESIA: 'Es una cortesía: se reactiva sin cobrar y queda registrada.',
};

export async function reactivarSuscripcionServidor(deps: DepsReactivar, sesion: SesionCortesia, cuerpo: unknown): Promise<Respuesta> {
  if (!puedeMoverDinero(sesion.rol as Rol)) {
    return { status: 403, body: { error: 'Tu rol no puede reactivar suscripciones', codigo: 'SIN_PERMISO' } };
  }
  const c = (cuerpo ?? {}) as Record<string, unknown>;
  const suscripcionId = texto(c.suscripcionId);
  const confirmar = c.confirmar === true;
  const importeEsperado = c.importeEsperado;
  const casoEsperado = c.casoEsperado;
  // Al confirmar se exige lo que recepción vio: el importe y el caso.
  if (!ID_EXISTENTE.test(suscripcionId) || (c.confirmar !== undefined && typeof c.confirmar !== 'boolean')
      || (confirmar && (typeof importeEsperado !== 'number' || !Number.isFinite(importeEsperado) || importeEsperado < 0))
      || (confirmar && (typeof casoEsperado !== 'string' || !(casoEsperado in FRASE_CASO)))) {
    return { status: 400, body: { error: 'Petición no válida' } };
  }
  const studioId = sesion.studioId;
  const sus = await deps.leerParaReactivar(studioId, suscripcionId);
  if (sus === 'ERROR') return { status: 500, body: { error: 'No se ha podido leer la suscripción. Inténtalo otra vez.' } };
  if (!sus) return { status: 404, body: { error: MENSAJES.SUSCRIPCION_NO_ENCONTRADA[1], codigo: 'SUSCRIPCION_NO_ENCONTRADA' } };
  const plan = await deps.leerPlan(studioId, sus.plan_id);
  if (plan === 'ERROR') return { status: 500, body: { error: 'No se ha podido leer el plan. Inténtalo otra vez.' } };
  if (!plan) return { status: 409, body: { error: MENSAJES.PLAN_NO_VALIDO[1], codigo: 'PLAN_NO_VALIDO' } };
  // El permiso de cortesías solo cuenta si es una cortesía (y lo vuelve a mirar la base).
  const cortesiaAutorizada = sus.es_cortesia ? (await autorizarCortesia(deps, sesion)) === null : false;

  const ahora = deps.ahoraISO();
  const hoy = deps.hoy(ahora);
  const ajuste = await deps.cobroProporcional(studioId);
  if (ajuste === null) return { status: 500, body: { error: 'No se ha podido comprobar el plan. Inténtalo otra vez.' } };
  // Un ciclo nuevo es como un alta del mismo plan (no un cambio de cuota ni hereda periodo).
  const ciclo = cicloYCobroDeAlta(
    { tipo: plan.tipo, sesiones: plan.sesiones ?? null, validezDias: plan.validezDias ?? null, precio: Number(plan.precio), periodicidadMeses: plan.periodicidadMeses ?? undefined },
    ahora, hoy, ajuste.activo, normalizarDiasMinimos(ajuste.diasMinimos), null,
  );

  const auditoria: EntradaServidor = {
    sesion, tabla: 'suscripciones', filaId: suscripcionId, operacion: 'UPDATE', socioId: sus.socio_id,
    antes: { estado: 'CANCELADA' }, despues: { estado: 'ACTIVA' },
    contexto: { accion: 'SUSCRIPCION_REACTIVADA', suscripcion_id: suscripcionId, plan_id: plan.id, plan: plan.nombre },
  };
  const r = await deps.reactivarTx({
    studioId, suscripcionId, hoy,
    ciclo: { fecha_fin: ciclo.fechaFin, sesiones_restantes: ciclo.sesionesRestantes, importe: Math.round(ciclo.importe * 100) / 100, concepto: plan.nombre,
      ...(confirmar ? { caso_esperado: casoEsperado as CasoReactivacion } : {}) },
    reciboId: `${ciclo.prefijoRecibo}react-${deps.nuevoId()}`,
    cortesiaAutorizada, confirmar, importeEsperado: confirmar ? (importeEsperado as number) : null, auditoria,
  });
  if (!r.ok) {
    if (r.codigo === 'ERROR') return { status: 500, body: { error: 'No se ha podido reactivar. Inténtalo otra vez.' } };
    const [status, error] = MENSAJES[r.codigo];
    return { status, body: { error, codigo: r.codigo } };
  }
  return {
    status: 200,
    body: {
      ok: true, confirmado: confirmar, caso: r.caso, importe: r.importe,
      frase: r.caso === 'NUEVO_CICLO' ? `${FRASE_CASO.NUEVO_CICLO} ${r.importe > 0 ? 'Se crea su recibo.' : 'Este primer tramo no se cobra (lo dice el ajuste de cobro proporcional del estudio).'}` : FRASE_CASO[r.caso],
      reciboId: r.reciboId, fechaFin: r.fechaFin, sesionesRestantes: r.sesionesRestantes, cicloNuevo: r.cicloNuevo,
      ...(confirmar && r.caso === 'NUEVO_CICLO' && r.reciboId
        ? { recibo: { id: r.reciboId, suscripcionId, concepto: plan.nombre, importe: r.importe, fechaVencimiento: hoy } }
        : {}),
    },
  };
}
