// Datos con los que Stripe emite la factura de la suscripción de Tentare.
//
// Antes el cliente de Stripe se creaba solo con el nombre comercial del estudio
// (p. ej. «CORE»), así que la factura salía a ese nombre y sin NIF aunque la
// propietaria tuviera razón social y NIF en Configuración → Datos fiscales.
// Aquí se decide qué mandar a Stripe; la llamada a Stripe va aparte y nunca
// bloquea el pago.

export interface DatosFiscalesEstudio {
  nombre: string | null;
  razon_social?: string | null;
  nif?: string | null;
}

/** Nombre que debe llevar la factura: la razón social si existe, si no el nombre comercial. */
export function nombreFacturacion(e: DatosFiscalesEstudio): string | undefined {
  const razon = e.razon_social?.trim();
  if (razon) return razon;
  return e.nombre?.trim() || undefined;
}

/**
 * NIF/CIF/NIE normalizado para Stripe (`es_cif`), o null si no tiene forma de
 * identificador español (9 caracteres alfanuméricos). No valida la letra de
 * control: eso lo hace Stripe y, si lo rechaza, el pago sigue adelante.
 */
export function nifParaStripe(nif: string | null | undefined): string | null {
  const limpio = (nif ?? '').toUpperCase().replace(/[\s.\-/]/g, '');
  return /^[A-Z0-9]{9}$/.test(limpio) && /\d/.test(limpio) ? limpio : null;
}

interface StripeClienteMinimo {
  customers: {
    update(id: string, params: { name?: string }): Promise<unknown>;
    listTaxIds(id: string, params?: { limit?: number }): Promise<{ data: Array<{ id: string; type: string; value: string }> }>;
    deleteTaxId(id: string, taxId: string): Promise<unknown>;
    createTaxId(id: string, params: { type: 'es_cif'; value: string }): Promise<unknown>;
  };
}

/**
 * Pone en el cliente de Stripe el nombre fiscal y, si falta, el NIF. Mejor
 * esfuerzo: cualquier fallo se devuelve en `errores` y NO impide contratar.
 * Solo afecta a facturas futuras; una ya emitida no cambia.
 */
export async function sincronizarClienteFacturacion(
  stripe: StripeClienteMinimo,
  customerId: string,
  estudio: DatosFiscalesEstudio,
): Promise<{ errores: string[] }> {
  const errores: string[] = [];
  const name = nombreFacturacion(estudio);
  if (name) {
    try { await stripe.customers.update(customerId, { name }); }
    catch (e) { errores.push(`nombre: ${e instanceof Error ? e.message : String(e)}`); }
  }
  const nif = nifParaStripe(estudio.nif);
  if (nif) {
    try {
      const existentes = await stripe.customers.listTaxIds(customerId, { limit: 100 });
      const propios = existentes.data.filter(t => t.type === 'es_cif');
      const yaEsta = propios.some(t => t.value.toUpperCase() === nif);
      // Un NIF sustituido no se acumula: la factura lleva el vigente, no dos.
      // Se crea el nuevo ANTES de quitar los viejos para no dejar al cliente sin NIF si falla.
      if (!yaEsta) await stripe.customers.createTaxId(customerId, { type: 'es_cif', value: nif });
      for (const t of propios) {
        if (t.value.toUpperCase() !== nif) await stripe.customers.deleteTaxId(customerId, t.id);
      }
    } catch (e) { errores.push(`nif: ${e instanceof Error ? e.message : String(e)}`); }
  }
  return { errores };
}

/**
 * Parámetros extra del Checkout alojado en Stripe para que quien paga pueda
 * indicar nombre de empresa y NIF y se guarden en el cliente. No se usan en el
 * pago incrustado (`ui_mode: 'elements'`), que no los admite aquí.
 */
export const RECOGIDA_DATOS_FACTURA_CHECKOUT = {
  billing_address_collection: 'required',
  tax_id_collection: { enabled: true },
  customer_update: { name: 'auto', address: 'auto' },
} as const;
