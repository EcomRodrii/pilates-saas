// Reintento de UNA supresión cuyo borrado en Stripe quedó pendiente. Solo mira y borra el cliente anotado: no
// reaplica la supresión, no toca facturas, recibos ni cobros, y nunca da la supresión por verificada (eso lo hace la
// pasada completa de `/api/socios/eliminar`). Ante cualquier duda, no borra. Repetirlo no hace nada nuevo.
import {
  MOTIVO_COMPRA_SIN_PAGO, MOTIVO_EN_OTRA_FICHA, MOTIVO_NO_CONSTA_SUYO, stripeYaNoExiste, type TerceroPendiente,
} from './terceros-supresion.ts';

/** APAGADO: se enciende en código, con autorización, para pasar los casos de uno en uno. */
export const REINTENTO_SUPRESION_ACTIVO = false;

export type ResultadoReintento =
  | 'borrado' | 'borraria' | 'ya_borrado'
  | 'cobro_vivo' | 'revision_manual' | 'sin_acceso' | 'sin_confirmar' | 'error';

export interface ClienteLeido { borrado: boolean; socioId: string | null; studioId: string | null }

export interface DepsReintento {
  /** La fila y su ficha, del estudio de la fila. `null` si no existe. */
  leer(): Promise<{
    studioId: string; socioId: string; ejecutadaEn: string | null; fichaBorrada: boolean;
    pendientes: TerceroPendiente[]; cuentas: string[];
  } | null>;
  /** Un cobro suyo en la base que aún puede moverse. */
  tieneCobrosVivos(studioId: string, socioId: string): Promise<boolean>;
  enOtraFicha(cliente: string, socioId: string): Promise<boolean>;
  cliente(id: string, cuenta: string): Promise<ClienteLeido>;
  /** Suscripciones, pagos, facturas o checkouts de Stripe de ese cliente que aún pueden cobrar. Con más de una página, `true`. */
  clienteConCobrosVivos(id: string, cuenta: string): Promise<boolean>;
  borrar(id: string, cuenta: string): Promise<void>;
  /** Escribe la lista nueva SOLO si la fila sigue como se leyó. */
  guardar(antes: TerceroPendiente[], despues: TerceroPendiente[]): Promise<boolean>;
}

export interface LineaReintento { ref: string; cuenta: string | null; resultado: ResultadoReintento }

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

async function tratar(deps: DepsReintento, p: TerceroPendiente, studioId: string, socioId: string, cuentas: string[], ejecutar: boolean): Promise<LineaReintento> {
  const linea = (resultado: ResultadoReintento, cuenta: string | null = p.cuenta ?? null): LineaReintento => ({ ref: p.ref, cuenta, resultado });
  if (POR_PERSONA.has(p.motivo)) return linea('revision_manual');
  // Solo cuentas del propio estudio; una anotada que ya no lo es no se usa.
  const donde = p.cuenta ? cuentas.filter((c) => c === p.cuenta) : cuentas;
  if (!donde.length) return linea('sin_acceso');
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
      await deps.borrar(p.ref, cuenta);
      // Solo cuenta como borrado si Stripe lo afirma al volver a preguntar.
      return linea((await deps.cliente(p.ref, cuenta)).borrado ? 'borrado' : 'sin_confirmar', cuenta);
    }
    return linea(inaccesible ? 'sin_acceso' : 'sin_confirmar');
  } catch {
    return linea('error');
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
  for (const p of candidatos) {
    lineas.push(vivos ? { ref: p.ref, cuenta: p.cuenta ?? null, resultado: 'cobro_vivo' }
      : await tratar(deps, p, s.studioId, s.socioId, s.cuentas, ejecutar));
  }

  const hechos = new Set(lineas.filter((l) => l.resultado === 'borrado' || l.resultado === 'ya_borrado').map((l) => l.ref));
  if (!ejecutar || !hechos.size) return { valida: true, ejecutado: ejecutar, guardado: false, lineas };
  const despues = s.pendientes.filter((p) => !(reintentable(p) && hechos.has(p.ref)));
  return { valida: true, ejecutado: true, guardado: await deps.guardar(s.pendientes, despues), lineas };
}
