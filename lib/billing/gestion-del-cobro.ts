// Qué puede ver y hacer con el cobro la propietaria que mira la pantalla Plan.
//   · `propia`: paga (o puede gestionar) lo que ve.
//   · `concedido`: el plan está activo sin ninguna suscripción de Stripe: no hay cobro.
//   · `de-otra`: es la suscripción de una cadena que contrató otra persona.

import { clienteDelPortal } from './sede-incluida-en-cadena.ts';
import { suscripcionQueManda } from './suscripcion-que-manda.ts';

export type GestionDelCobro = 'propia' | 'concedido' | 'de-otra';

export interface CadenaParaElCobro {
  subscriptionId: string | null;
  customerId: string | null;
  estado: string | null;
  titular: string | null;
}

export function gestionDelCobro(p: {
  estado: string | null;
  userId: string;
  sede: { subscriptionId: string | null; customerId: string | null };
  cadena: CadenaParaElCobro | null;
}): GestionDelCobro {
  const manda = suscripcionQueManda(p.sede, p.cadena);
  const { cadena } = p;
  if (cadena?.titular && cadena.titular !== p.userId) {
    // La misma condición con la que el portal responde 403, o que los datos salgan de la cadena.
    const portal = clienteDelPortal(p.sede.customerId, { estado: cadena.estado, clienteStripe: cadena.customerId });
    if (manda.esCadena || (cadena.customerId && portal === cadena.customerId)) return 'de-otra';
  }
  return p.estado === 'active' && !manda.subscriptionId ? 'concedido' : 'propia';
}
