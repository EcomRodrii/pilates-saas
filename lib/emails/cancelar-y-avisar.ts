// El orden entre cancelar las reservas de una clase y mandar los correos (lo usa el panel).
//
// Cancelar (y devolver los bonos) y los correos no se esperan entre sí: a quien trae comprobante de plaza se le
// envía a la vez. Sin comprobante el servidor exige la plaza viva, así que ese correo tiene que salir antes.
import { enTandas } from '../en-tandas.ts';
import { AVISOS_A_LA_VEZ } from './ritmo.ts';

export async function cancelarYAvisar<R, C>(destinatarias: readonly R[], pasos: {
  comprobante: (destinataria: R) => string | undefined;
  enviar: (destinataria: R, comprobante?: string) => Promise<boolean | null>;
  cancelar: () => Promise<C>;
}): Promise<{ cancelacion: C; avisadas: number; sinAvisar: number }> {
  const conPrueba = destinatarias.map((d) => ({ d, comprobante: pasos.comprobante(d) }));
  const enviar = (lista: typeof conPrueba) =>
    enTandas(lista, AVISOS_A_LA_VEZ, (x) => pasos.enviar(x.d, x.comprobante));
  const antes = await enviar(conPrueba.filter((x) => !x.comprobante));
  const [cancelacion, resto] = await Promise.all([pasos.cancelar(), enviar(conPrueba.filter((x) => x.comprobante))]);
  const envios = [...antes, ...resto];
  // `null` = sin email: no cuenta ni como avisada ni como fallo.
  return { cancelacion, avisadas: envios.filter((ok) => ok === true).length, sinAvisar: envios.filter((ok) => ok === false).length };
}
