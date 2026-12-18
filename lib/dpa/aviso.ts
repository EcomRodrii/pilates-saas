import { pagaPlan } from '../billing/plan-gratis.ts';
import { acuerdoPendiente } from './reglas.ts';

// ¿Se le enseña a esta persona, en el inicio del panel, el aviso «tienes un acuerdo de encargo pendiente»?
//
// Solo es un AVISO. NO decide quién puede ver ni aceptar el acuerdo: eso lo sigue decidiendo `/api/estudio/dpa`
// (solo la propietaria, con segundo paso si lo tiene exigido) y lo puede abrir cualquier titular, pague o no, desde
// Configuración. Aquí se limita únicamente cuándo se le insiste:
//   · solo la titular del estudio (rol PROPIETARIO),
//   · solo si el estudio PAGA un plan (`pagaPlan`: suscripción viva; la prueba local y el plan gratis no cuentan),
//   · solo si hay una versión vigente publicada que ese estudio aún no ha aceptado.
// Las lecturas se piden por orden y solo si hacen falta: quien no es titular no provoca ninguna.
export interface LecturasAviso {
  estudio: () => Promise<{ subscription_status: string | null; subscription_id: string | null } | null>;
  versionVigente: () => Promise<{ hash: string } | null>;
  aceptadas: (hashVigente: string) => Promise<{ version_hash: string }[]>;
}

export async function avisoAcuerdoPendiente(rol: string, leer: LecturasAviso): Promise<boolean> {
  if (rol !== 'PROPIETARIO') return false;
  const estudio = await leer.estudio();
  if (!estudio || !pagaPlan({ subscriptionStatus: estudio.subscription_status, subscriptionId: estudio.subscription_id })) return false;
  const vigente = await leer.versionVigente();
  if (!vigente) return false;
  return acuerdoPendiente(vigente, await leer.aceptadas(vigente.hash));
}
