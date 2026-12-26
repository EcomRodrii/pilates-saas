// El aviso previo al cierre de una cuenta vinculada (lib/billing/aviso-cierre-vinculo.ts).
// ⚠️ TEXTO PENDIENTE de visto bueno del fundador antes de publicarse.
// Sin fechas a propósito: un reintento manda exactamente el mismo correo (idempotencia de Resend).

import { PLAN_INFO } from '../../billing/entitlements.ts';
import { LIMITE_RESERVAS_MES } from '../../billing/plan-gratis.ts';
import { correoTentare } from './plantilla.ts';

export function correoCierreVinculo(p: { estudioNombre: string; urlPlan: string }): { asunto: string; html: string } {
  const estudio = p.estudioNombre.trim() || 'Tu estudio';
  const parrafos = [
    `${estudio} suma las reservas de otra cuenta que parece del mismo negocio, y juntas pasan de ${LIMITE_RESERVAS_MES} en 30 días, el límite de Founding Studio gratis.`,
    `El plazo para elegir plan está acabando. El panel no se cerrará antes de 48 horas desde este correo; después se cierra hasta que te pases a Founding Studio de pago (${PLAN_INFO.BASE.precioMes} €/mes).`,
    'No se borra nada y la app de tus clientes sigue funcionando. Si crees que no es el mismo negocio, responde a este correo y lo revisamos.',
  ];
  return {
    asunto: `${estudio}: tu panel puede cerrarse en 48 horas`,
    html: correoTentare({
      preheader: parrafos[0], titular: 'Antes de cerrar el panel', parrafos,
      boton: { href: p.urlPlan, texto: 'Ver mi plan' },
      motivo: `Te escribimos porque eres el propietario de ${estudio} en Tentare.`,
    }),
  };
}
