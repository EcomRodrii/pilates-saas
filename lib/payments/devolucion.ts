/** Coordinador sin SDK ni BD: la intención y su autor se guardan antes del dinero. */
export interface PeticionDevolucion {
  operacionId: string;
  reciboId: string;
  importeCentimos: number;
}
export interface SolicitudDevolucion extends PeticionDevolucion {
  studioId: string;
  cuenta: string;
  pagoId: string;
  moneda: string;
  actorId: string;
  actorNombre: string;
  estado:
    | "preparando"
    | "enviando"
    | "pendiente"
    | "incierto"
    | "confirmada"
    | "fallida"
    | "cancelada";
  refundId: string | null;
  creadaEn: string;
}
export function leerPeticionDevolucion(
  body: unknown,
): PeticionDevolucion | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (
    typeof b.operacionId !== "string" ||
    !/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(b.operacionId) ||
    typeof b.reciboId !== "string" ||
    !/^[-_a-zA-Z0-9]{1,120}$/.test(b.reciboId) ||
    !Number.isSafeInteger(b.importeCentimos) ||
    (b.importeCentimos as number) <= 0
  )
    return null;
  return {
    operacionId: b.operacionId,
    reciboId: b.reciboId,
    importeCentimos: b.importeCentimos as number,
  };
}
export class DevolucionBloqueada extends Error {
  status: number;
  constructor(status: number, mensaje: string) {
    super(mensaje);
    this.status = status;
  }
}
export interface AlmacenDevoluciones {
  buscar(id: string, studioId: string): Promise<SolicitudDevolucion | null>;
  activa(
    reciboId: string,
    studioId: string,
  ): Promise<SolicitudDevolucion | null>;
  insertar(s: SolicitudDevolucion): Promise<boolean>;
  actualizar(
    id: string,
    studioId: string,
    cambios: Pick<SolicitudDevolucion, "estado" | "refundId">,
  ): Promise<void>;
}
export interface ProveedorDevoluciones {
  disponible(s: SolicitudDevolucion): Promise<number>;
  crear(
    s: SolicitudDevolucion,
  ): Promise<{
    id: string;
    estado: "confirmada" | "pendiente" | "fallida" | "cancelada";
  }>;
  consultar(
    id: string,
    cuenta: string,
  ): Promise<{
    id: string;
    estado: "confirmada" | "pendiente" | "fallida" | "cancelada";
  }>;
}
const activas = new Set(["preparando", "enviando", "pendiente", "incierto"]);
export async function solicitarDevolucion(
  almacen: AlmacenDevoluciones,
  proveedor: ProveedorDevoluciones,
  nueva: SolicitudDevolucion,
  ahora = Date.now(),
) {
  let s = await almacen.buscar(nueva.operacionId, nueva.studioId);
  if (
    s &&
    (s.reciboId !== nueva.reciboId ||
      s.importeCentimos !== nueva.importeCentimos ||
      s.pagoId !== nueva.pagoId ||
      s.cuenta !== nueva.cuenta)
  )
    throw new DevolucionBloqueada(
      409,
      "Esta operación ya corresponde a otra devolución.",
    );
  if (s && !activas.has(s.estado)) return s;
  if (!s) {
    const anterior = await almacen.activa(nueva.reciboId, nueva.studioId);
    if (anterior?.refundId) {
      const real = await proveedor.consultar(
        anterior.refundId,
        anterior.cuenta,
      );
      await almacen.actualizar(anterior.operacionId, anterior.studioId, {
        estado: real.estado,
        refundId: real.id,
      });
      if (activas.has(real.estado))
        throw new DevolucionBloqueada(
          409,
          "Ya hay una devolución pendiente de confirmación de Stripe.",
        );
    } else if (anterior)
      throw new DevolucionBloqueada(
        409,
        "Ya hay una devolución en verificación. Comprueba su resultado antes de repetirla.",
      );
    // La restricción parcial de la BD cierra la carrera entre dos operaciones distintas.
    if (!(await almacen.insertar(nueva)))
      throw new DevolucionBloqueada(
        409,
        "Ya existe una devolución en curso. Actualiza las transacciones.",
      );
    s = nueva;
  }
  if (s.refundId) {
    const real = await proveedor.consultar(s.refundId, s.cuenta);
    await almacen.actualizar(s.operacionId, s.studioId, {
      estado: real.estado,
      refundId: real.id,
    });
    return { ...s, estado: real.estado, refundId: real.id };
  }
  // Stripe conserva claves de idempotencia al menos 24h. Nunca recrear una
  // solicitud incierta fuera de esa ventana: necesita reconciliación, no otro cargo.
  if (ahora - Date.parse(s.creadaEn) > 23 * 3600000)
    throw new DevolucionBloqueada(
      409,
      "Esta solicitud necesita revisión de Stripe; no se repetirá automáticamente.",
    );
  if (s.estado === "preparando") {
    const disponible = await proveedor.disponible(s);
    if (s.importeCentimos > disponible) {
      await almacen.actualizar(s.operacionId, s.studioId, {
        estado: "fallida",
        refundId: null,
      });
      throw new DevolucionBloqueada(
        409,
        "El importe supera lo que Stripe permite devolver. Actualiza el cobro.",
      );
    }
  }
  await almacen.actualizar(s.operacionId, s.studioId, {
    estado: "enviando",
    refundId: null,
  });
  try {
    const real = await proveedor.crear(s);
    // Si este guardado falla, el siguiente intento usa la MISMA clave de Stripe.
    await almacen.actualizar(s.operacionId, s.studioId, {
      estado: real.estado,
      refundId: real.id,
    });
    return { ...s, estado: real.estado, refundId: real.id };
  } catch (e) {
    // Una respuesta de red incierta no autoriza a empezar otra operación.
    await almacen
      .actualizar(s.operacionId, s.studioId, {
        estado: "incierto",
        refundId: null,
      })
      .catch(() => {});
    throw e;
  }
}
