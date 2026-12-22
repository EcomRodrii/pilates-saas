import { GRATIS_RESERVAS_MES } from '../landing/founding-gratis.ts';

export type DisciplinaPrueba = 'reformer' | 'yoga' | 'barre';
export type ModeloPrueba = 'cuota' | 'bono';
export const RESULTADOS_PRUEBA = ['Sin probar', 'Cumple', 'No cumple', 'Pendiente de confirmar'] as const;
export type ResultadoPrueba = typeof RESULTADOS_PRUEBA[number];
export interface PerfilPrueba { disciplina: DisciplinaPrueba; modelo: ModeloPrueba; claseFija: boolean }
export interface CasoPrueba { id: string; titulo: string; preparar: string; comprobar: string; fuente: string }

/** Protocolo editorial con datos ficticios. No ejecuta el motor ni evalúa proveedores. */
export function casosPruebaSoftware(p: PerfilPrueba): CasoPrueba[] {
  const fija = p.modelo === 'cuota' && p.claseFija;
  return [
    { id: `aforo-${p.disciplina}`, titulo: p.disciplina === 'reformer' ? 'Una máquina, una plaza' : 'Aforo del grupo', preparar: p.disciplina === 'reformer' ? 'Crea una sala ficticia con 6 reformers y una clase completa.' : `Crea una sala ficticia de ${p.disciplina} con 6 plazas y una clase completa.`, comprobar: 'Intenta una reserva adicional. Comprueba el aforo y qué puede hacer el cliente cuando la clase está llena. En Reformer, pide que te enseñen la selección de puesto si la necesitas.', fuente: '/funcionalidades/calendario-y-salas' },
    fija
      ? { id: 'cuota-fija', titulo: 'Cinco martes y una clase fija', preparar: 'Usa una cuota que incluya la clase y un mes con cinco martes. Asigna una clase fija los martes.', comprobar: 'Revisa las cinco fechas, el precio y los límites por separado. En Tentare la clase fija exige cuota y, de serie, queda fuera del máximo mensual; si la cuota elige «Se para en su máximo», se reserva solo hasta llegar a él. Comprueba qué sucede al cancelar a tiempo y al pausar la plaza.', fuente: '/ayuda/bonos/plazas-fijas' }
      : p.modelo === 'bono'
        ? { id: 'bono', titulo: 'Reserva, cancelación y saldo del bono', preparar: 'Usa un bono ficticio de 10 sesiones. Reserva una clase y cancélala dentro del plazo permitido.', comprobar: 'Compara el saldo antes y después y la caducidad. En Tentare cancelar a tiempo una reserva normal devuelve la sesión al bono; no crea una recuperación de clase fija.', fuente: '/ayuda/bonos/recuperaciones' }
        : { id: 'cuota-limites', titulo: 'Una cuota con límite semanal y mensual', preparar: 'Configura una cuota ficticia con límites semanal y mensual. No asignes clase fija.', comprobar: 'Intenta reservar por encima de cada límite. En Tentare deben cumplirse ambos; una recuperación no permite superar el máximo mensual. Revisa qué mes cuenta cada clase.', fuente: '/ayuda/bonos/limite-mensual-de-clases' },
    { id: 'espera', titulo: 'Una oferta de lista de espera', preparar: 'Añade dos clientes ficticios a la espera y libera una plaza. Configura un plazo para aceptarla.', comprobar: 'Observa quién recibe la oferta, cuándo vence y cuándo se descuenta el bono. En Tentare se descuenta al confirmar, no al recibir la oferta. Pide ver qué pasa si nadie acepta.', fuente: '/funcionalidades/lista-de-espera' },
    { id: 'cobro', titulo: 'Pago aprobado, fallido y manual', preparar: 'Pide una demostración con pagos simulados, separada de cobros reales.', comprobar: 'Localiza el recibo, el estado del pago y el siguiente paso ante un fallo. Revisa requisitos de Stripe y comisiones. Comprueba cómo se distingue un pago manual de uno procesado online.', fuente: '/funcionalidades/cobros-recurrentes' },
    { id: 'app', titulo: 'La experiencia de tu cliente', preparar: 'Abre la reserva y el plan de un cliente ficticio desde un móvil.', comprobar: 'Prueba reserva, cancelación y consulta del bono. Verifica qué personalización incluye el plan y si la app se instala desde el navegador o desde una tienda.', fuente: '/funcionalidades/app-para-alumnas' },
  ];
}

/** Solo orientación con el dato declarado; no consulta ni decide el estado real de una cuenta. */
export function compararUmbralGratis(valor: string): { reservas: number; supera: boolean; diferencia: number } | null {
  if (!/^\d+$/.test(valor.trim())) return null;
  const reservas = Number(valor);
  if (!Number.isSafeInteger(reservas)) return null;
  return { reservas, supera: reservas > GRATIS_RESERVAS_MES, diferencia: Math.abs(reservas - GRATIS_RESERVAS_MES) };
}

export function guionPruebaMarkdown(p: PerfilPrueba, resultados: Record<string, ResultadoPrueba>, origen = ''): string {
  const casos = casosPruebaSoftware(p);
  return ['# Guión para probar software de gestión', '', `Disciplina: ${p.disciplina}. Modelo: ${p.modelo}. Clase fija: ${p.modelo === 'cuota' && p.claseFija ? 'sí' : 'no'}.`, '', 'Preparado por Tentare. Usa los mismos casos en cada programa. Los resultados los anota quien hace la prueba; no son una evaluación independiente ni resultados de clientes.', '', ...casos.flatMap(c => [`## ${c.titulo}`, `Preparar: ${c.preparar}`, `Comprobar: ${c.comprobar}`, `Resultado: ${resultados[c.id] ?? 'Sin probar'}`, `Reglas de Tentare: ${origen.replace(/\/$/, '')}${c.fuente}`, ''])].join('\n');
}
