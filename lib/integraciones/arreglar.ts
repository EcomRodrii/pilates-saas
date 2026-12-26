// Una integración caída, dicha igual en el Inicio del panel (`components/dashboard/aviso-integraciones-caidas.tsx`) y en
// «Hoy» de Tentare Manager (`lib/gestion/avisos-estudio.ts`): cómo se llama y dónde se arregla.

import type { TipoIntegracion } from '@/lib/types';
import { hrefDeSeccion } from '@/lib/configuracion/destino';
import { TARJETA_DE_INTEGRACION } from '@/lib/configuracion/resumenes';
import { seccionDeTarjeta } from '@/lib/configuracion/secciones';

const NOMBRE: Partial<Record<TipoIntegracion, string>> = {
  WHATSAPP: 'WhatsApp Business',
  KISI: 'Kisi',
  RESEND: 'Email (Resend)',
};

// Dónde se arregla cada una: WhatsApp y el remitente de los correos están en
// «Cómo me comunico», Kisi y Mailchimp en «Conexiones». Mandar siempre a
// Conexiones llevaba a una sección sin la tarjeta que había que tocar. Cada una
// tiene su fila desde el 15-sep (v2): la misma tabla que «Revisa esto».
export function hrefArreglar(tipo: TipoIntegracion): string {
  const tarjeta = TARJETA_DE_INTEGRACION[tipo];
  // Un tipo que esta versión no conoce: a Conexiones, que es donde se buscaría.
  if (!tarjeta) return hrefDeSeccion('conexiones');
  return hrefDeSeccion(seccionDeTarjeta(tarjeta), tarjeta);
}

export const nombreDeIntegracion = (tipo: TipoIntegracion): string => NOMBRE[tipo] ?? tipo;

export const textoCaidas = (tipos: readonly TipoIntegracion[]): string =>
  tipos.length === 1 ? `${nombreDeIntegracion(tipos[0])} ha dejado de funcionar` : `${tipos.length} integraciones han dejado de funcionar`;
