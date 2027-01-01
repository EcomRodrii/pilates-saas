// Reintento de UNA supresión cuyo borrado en Stripe quedó pendiente. Solo mira y borra el cliente anotado: no
// reaplica la supresión, no toca facturas, recibos ni cobros, y nunca da la supresión por verificada (eso lo hace la
// pasada completa de `/api/socios/eliminar`). Ante cualquier duda, no borra. Repetirlo no hace nada nuevo.
import {
  MOTIVO_COMPRA_SIN_PAGO, MOTIVO_EN_OTRA_FICHA, MOTIVO_NO_CONSTA_SUYO, stripeYaNoExiste, type TerceroPendiente,
} from './terceros-supresion.ts';

/** BORRADO APAGADO: se enciende en código, con autorización, para pasar los casos de uno en uno. */
export const REINTENTO_SUPRESION_ACTIVO = false;

/** Ensayo: mira en Stripe y dice qué haría. No borra en Stripe ni cambia la supresión; queda anotado en la auditoría. */
export const REINTENTO_SUPRESION_ENSAYO = true;

/** Qué admite la ruta para una petición. Con el borrado apagado, `ejecutar` se rechaza: no se degrada a ensayo. */
export function puertaReintento(
  ejecutar: boolean, activo: boolean = REINTENTO_SUPRESION_ACTIVO, ensayo: boolean = REINTENTO_SUPRESION_ENSAYO,
): 'ensayo' | 'borrado' | 'apagada' | 'borrado_apagado' {
  if (!activo && !ensayo) return 'apagada';
  if (!ejecutar) return 'ensayo';
  return activo ? 'borrado' : 'borrado_apagado';
}

export type ResultadoReintento =
  | 'borrado' | 'borraria' | 'ya_borrado'
  | 'cobro_vivo' | 'revision_manual' | 'sin_acceso' | 'sin_confirmar' | 'error'
  /** No se pudo dejar constancia guardada: no se ha pedido el borrado. */
  | 'sin_auditoria'
  /** Se pidió el borrado y no se sabe cómo acabó: puede estar borrado. */
  | 'incierto';

export interface ClienteLeido { borrado: boolean; socioId: string | null; studioId: string | null }

export interface DepsReintento {
  /** La fila y su ficha, del estudio de la fila. `null` si no existe. */
  leer(): Promise<{
    studioId: string; socioId: string; ejecutadaEn: string | null; fichaBorrada: boolean;
    pendientes: TerceroPendiente[]; cuentas: string[];
    /** Versión de la fila leída: cambia con cualquier escritura en ella. */
    version: string;
  } | null>;
  /** Un cobro suyo en la base que aún puede moverse. */
  tieneCobrosVivos(studioId: string, socioId: string): Promise<boolean>;
  enOtraFicha(cliente: string, socioId: string): Promise<boolean>;
  cliente(id: string, cuenta: string): Promise<ClienteLeido>;
  /** Suscripciones, pagos, facturas o checkouts de Stripe de ese cliente que aún pueden cobrar. Con más de una página, `true`. */
  clienteConCobrosVivos(id: string, cuenta: string): Promise<boolean>;
  /** Deja constancia del intento. `true` solo si ha quedado guardada; sin eso no se borra. */
  anotarIntento(intento: string): Promise<boolean>;
  /** Constancia de que Stripe lo da por borrado. Sin ella el pendiente no se retira. */
  anotarConfirmacion(intento: string, resultado: 'borrado' | 'ya_borrado'): Promise<boolean>;
  borrar(id: string, cuenta: string): Promise<void>;
  /** Escribe la lista nueva SOLO si la fila sigue como se leyó. */
  guardar(version: string, despues: TerceroPendiente[]): Promise<boolean>;
}

/** `intento` es un identificador al azar de esta pasada: liga sus filas de auditoría sin decir de qué cliente son. */
export interface LineaReintento { intento: string; ref: string; cuenta: string | null; resultado: ResultadoReintento; registrado?: boolean }

export type Reintento =
  | { valida: false; motivo: 'no_existe' | 'no_ejecutada' | 'ficha_no_borrada' | 'sin_pendientes' }
  | { valida: true; ejecutado: boolean; guardado: boolean; lineas: LineaReintento[] };

const POR_PERSONA = new Set([MOTIVO_NO_CONSTA_SUYO, MOTIVO_EN_OTRA_FICHA, MOTIVO_COMPRA_SIN_PAGO]);
const reintentable = (p: TerceroPendiente) => p.tercero === 'stripe_customer' && /^cus_\w+$/.test(p.ref);

/** La plataforma ya no puede mirar esa cuenta. No es lo mismo que «borrado». */
const sinAcceso = (e: unknown) => {
  const x = e as { code?: string; type?: string } | null;
  return x?.code === 'account_invalid' || x?.type === 'StripePermissionError';
};

async function tratar(deps: DepsReintento, p: TerceroPendiente, intento: string, studioId: string, socioId: string, cuentas: string[], ejecutar: boolean): Promise<LineaReintento> {
  const linea = (resultado: ResultadoReintento, cuenta: string | null = p.cuenta ?? null): LineaReintento => ({ intento, ref: p.ref, cuenta, resultado });
  if (POR_PERSONA.has(p.motivo)) return linea('revision_manual');
  // Solo cuentas del propio estudio; una anotada que ya no lo es no se usa.
  const donde = p.cuenta ? cuentas.filter((c) => c === p.cuenta) : cuentas;
  if (!donde.length) return linea('sin_acceso');
  let pedido = false;
  try {
    if (await deps.enOtraFicha(p.ref, socioId)) return linea('revision_manual');
    let inaccesible = false;
    for (const cuenta of donde) {
      let c: ClienteLeido;
      try { c = await deps.cliente(p.ref, cuenta); } catch (e) {
        if (stripeYaNoExiste(e)) continue;
        if (sinAcceso(e)) { inaccesible = true; continue; }
        return linea('error', cuenta);
      }
      if (c.borrado) return linea('ya_borrado', cuenta);
      if (c.socioId !== socioId || c.studioId !== studioId) return linea('revision_manual', cuenta);
      if (await deps.clienteConCobrosVivos(p.ref, cuenta)) return linea('cobro_vivo', cuenta);
      if (!ejecutar) return linea('borraria', cuenta);
      if (!await deps.anotarIntento(intento).catch(() => false)) return linea('sin_auditoria', cuenta);
      // Justo antes de borrar se vuelve a mirar todo: la ficha, la cuenta, la identidad y los cobros.
      const s = await deps.leer();
      if (!s?.fichaBorrada || !s.cuentas.includes(cuenta)) return linea('revision_manual', cuenta);
      if (await deps.enOtraFicha(p.ref, socioId)) return linea('revision_manual', cuenta);
      const ahora = await deps.cliente(p.ref, cuenta);
      if (ahora.borrado) return linea('ya_borrado', cuenta);
      if (ahora.socioId !== socioId || ahora.studioId !== studioId) return linea('revision_manual', cuenta);
      if (await deps.tieneCobrosVivos(studioId, socioId) || await deps.clienteConCobrosVivos(p.ref, cuenta)) return linea('cobro_vivo', cuenta);
      pedido = true;
      await deps.borrar(p.ref, cuenta);
      // Solo cuenta como borrado si Stripe lo afirma al volver a preguntar.
      return linea((await deps.cliente(p.ref, cuenta)).borrado ? 'borrado' : 'sin_confirmar', cuenta);
    }
    return linea(inaccesible ? 'sin_acceso' : 'sin_confirmar');
  } catch {
    return linea(pedido ? 'incierto' : 'error');
  }
}

export async function reintentarSupresionStripe(deps: DepsReintento, ejecutar: boolean): Promise<Reintento> {
  const s = await deps.leer();
  if (!s) return { valida: false, motivo: 'no_existe' };
  if (!s.ejecutadaEn) return { valida: false, motivo: 'no_ejecutada' };
  if (!s.fichaBorrada) return { valida: false, motivo: 'ficha_no_borrada' };
  const candidatos = s.pendientes.filter(reintentable);
  if (!candidatos.length) return { valida: false, motivo: 'sin_pendientes' };

  const vivos = await deps.tieneCobrosVivos(s.studioId, s.socioId);
  const lineas: LineaReintento[] = [];
  // Cuenta anotada + cliente: el mismo identificador en otra cuenta es otro pendiente.
  const clave = (p: TerceroPendiente) => `${p.cuenta ?? ''}|${p.ref}`;
  const hechos = new Set<string>();
  for (const p of candidatos) {
    const intento = crypto.randomUUID();
    const l: LineaReintento = vivos ? { intento, ref: p.ref, cuenta: p.cuenta ?? null, resultado: 'cobro_vivo' }
      : await tratar(deps, p, intento, s.studioId, s.socioId, s.cuentas, ejecutar);
    lineas.push(l);
    if (ejecutar && (l.resultado === 'borrado' || l.resultado === 'ya_borrado')) {
      // Primero la constancia guardada; el pendiente solo se retira si la tiene.
      l.registrado = await deps.anotarConfirmacion(intento, l.resultado).catch(() => false);
      if (l.registrado) hechos.add(clave(p));
    }
  }

  if (!ejecutar || !hechos.size) return { valida: true, ejecutado: ejecutar, guardado: false, lineas };
  const despues = s.pendientes.filter((p) => !(reintentable(p) && hechos.has(clave(p))));
  // Si guardar falla, lo hecho en Stripe no se pierde de vista: las líneas salen igual, con `guardado: false`.
  const guardado = await deps.guardar(s.version, despues).catch(() => false);
  return { valida: true, ejecutado: true, guardado, lineas };
}
