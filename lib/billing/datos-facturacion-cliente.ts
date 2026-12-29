// Datos con los que Stripe emite la factura de la suscripción de Tentare.
//
// Antes el cliente de Stripe se creaba solo con el nombre comercial del estudio
// (p. ej. «CORE»), así que la factura salía a ese nombre y sin NIF aunque la
// propietaria tuviera razón social y NIF en Configuración → Datos fiscales.
// Aquí se decide qué mandar a Stripe; la llamada a Stripe va aparte y nunca
// bloquea el pago.

import { nifValido } from '../nif.ts';

/** Lo que la pantalla de pago manda cuando faltaban datos. */
export interface DatosFacturaNuevos { razonSocial: string; nif: string; noResidente?: boolean }

/** Antes de abrir un pago NUEVO. El control del NIF español no se aplica a quien está fuera de España. */
export function faltaParaFacturar(e: DatosFiscalesEstudio, noResidente = false): boolean {
  const nif = e.nif?.trim();
  return !e.razon_social?.trim() || !nif || (!noResidente && !nifValido(nif));
}

export interface DatosFiscalesEstudio {
  nombre: string | null;
  razon_social?: string | null;
  nif?: string | null;
  /** Si la factura de la suscripción enseña además el nombre comercial. Sin definir: no se toca. */
  factura_muestra_nombre_comercial?: boolean | null;
  /** Identificación de un negocio de fuera de España: va escrita en la factura tal cual (no es un NIF español). */
  identificacion_extranjera?: string | null;
}

export const CAMPO_NOMBRE_COMERCIAL = 'Nombre comercial';
export const CAMPO_IDENTIFICACION = 'Identificación fiscal';

type CampoFactura = { name: string; value: string };

/** El nombre comercial que acompaña (nunca sustituye) a la razón social, o null si no procede. */
export function nombreComercialEnFactura(e: DatosFiscalesEstudio): string | null {
  const razon = e.razon_social?.trim();
  const comercial = e.nombre?.trim();
  if (!e.factura_muestra_nombre_comercial || !razon || !comercial || razon === comercial) return null;
  return comercial.slice(0, 140);
}

/**
 * Lo que «Datos fiscales» manda de la preferencia: solo si la propietaria la ha
 * cambiado. Mandarla siempre pisaba lo guardado desde otra pestaña o por otra persona.
 */
export function preferenciaFacturaSiCambia(actual: boolean, base: boolean): { facturaMuestraNombreComercial?: boolean } {
  return actual === base ? {} : { facturaMuestraNombreComercial: actual };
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
    update(id: string, params: { name?: string; invoice_settings?: { custom_fields: CampoFactura[] | '' } }): Promise<unknown>;
    retrieve(id: string): Promise<unknown>;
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
  const tocaComercial = typeof estudio.factura_muestra_nombre_comercial === 'boolean';
  const extranjera = estudio.identificacion_extranjera?.trim().slice(0, 140);
  if (tocaComercial || extranjera) {
    try {
      const cliente = await stripe.customers.retrieve(customerId) as { invoice_settings?: { custom_fields?: CampoFactura[] | null } };
      const antes = (cliente.invoice_settings?.custom_fields ?? []).map(c => ({ name: c.name, value: c.value }));
      const comercial = tocaComercial ? nombreComercialEnFactura(estudio) : null;
      const nuestros = [
        ...(extranjera ? [{ name: CAMPO_IDENTIFICACION, value: extranjera }] : []),
        ...(comercial ? [{ name: CAMPO_NOMBRE_COMERCIAL, value: comercial }] : []),
      ];
      // Solo se sustituye lo que esta llamada decide; lo demás se conserva. Stripe admite cuatro.
      const ajenos = antes.filter(c => !(tocaComercial && c.name === CAMPO_NOMBRE_COMERCIAL) && !(extranjera && c.name === CAMPO_IDENTIFICACION));
      const despues = [...ajenos.slice(0, 4 - nuestros.length), ...nuestros];
      if (JSON.stringify(despues) !== JSON.stringify(antes)) {
        await stripe.customers.update(customerId, { invoice_settings: { custom_fields: despues.length ? despues : '' } });
      }
    } catch (e) { errores.push(`${extranjera ? 'identificación' : 'nombre comercial'}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  return { errores };
}

/** ¿Saldría la factura con otro titular o sin su NIF español? Entonces no se abre el pago. */
export function impideAbrirPago(errores: string[], e: DatosFiscalesEstudio): boolean {
  return errores.some(x => x.startsWith('nombre:') || x.startsWith('identificación:') || (x.startsWith('nif:') && nifValido(e.nif ?? '')));
}

/** El nombre del cliente en Stripe ya es el fiscal y la página de pago no debe poder cambiarlo. */
export function protegeNombreFiscal(e: DatosFiscalesEstudio): boolean {
  return Boolean(e.razon_social?.trim());
}

/**
 * Parámetros extra del Checkout alojado en Stripe. No se usan en el pago
 * incrustado (`ui_mode: 'elements'`), que no los admite aquí.
 *
 * Con razón social en Tentare no se vuelve a pedir nombre ni NIF: Stripe solo
 * deja pedir el NIF con `customer_update.name: 'auto'`, y lo tecleado en la
 * página de pago SUSTITUYE el nombre fiscal en la factura. El NIF que haya en
 * Tentare ya lo pone la sincronización.
 */
export function recogidaDatosFacturaCheckout(e: DatosFiscalesEstudio) {
  if (protegeNombreFiscal(e)) {
    return { billing_address_collection: 'required', customer_update: { address: 'auto' } } as const;
  }
  return {
    billing_address_collection: 'required',
    tax_id_collection: { enabled: true },
    customer_update: { name: 'auto', address: 'auto' },
  } as const;
}
