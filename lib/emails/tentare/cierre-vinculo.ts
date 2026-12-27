// El aviso previo al cierre de una cuenta vinculada (lib/billing/aviso-cierre-vinculo.ts).
// ⚠️ TEXTO PENDIENTE de visto bueno del fundador antes de publicarse.
// Sin fechas a propósito: un reintento manda exactamente el mismo correo (idempotencia de Resend).

import { PLAN_INFO } from '../../billing/entitlements.ts';
import { LIMITE_RESERVAS_MES } from '../../billing/plan-gratis.ts';
import { correoTentare } from './plantilla.ts';

export function correoCierreVinculo(p: { estudioNombre: string; urlPlan: string; horas: number }): { asunto: string; html: string } {
  const plazo = p.horas <= 48 ? `${p.horas} horas` : `${p.horas / 24} días`;
  const estudio = p.estudioNombre.trim() || 'Tu estudio';
  const parrafos = [
    `${estudio} ha pasado el límite de Founding Studio gratis: ${LIMITE_RESERVAS_MES} reservas en 30 días. En la cuenta pueden contar también las de otra cuenta del mismo negocio.`,
    `El plazo para elegir plan está acabando. El panel no se cerrará antes de ${plazo} desde este correo; a partir de entonces puede cerrarse hasta que te pases a Founding Studio de pago (${PLAN_INFO.BASE.precioMes} €/mes).`,
    'No se borra nada y la app de tus clientes sigue funcionando. Si crees que hay un error, responde a este correo y lo revisamos.',
  ];
  return {
    asunto: `${estudio}: tu panel puede cerrarse en ${plazo}`,
    html: correoTentare({
      preheader: parrafos[0], titular: 'Antes de cerrar el panel', parrafos,
      boton: { href: p.urlPlan, texto: 'Ver mi plan' },
      motivo: `Te escribimos porque eres el propietario de ${estudio} en Tentare.`,
    }),
  };
}
