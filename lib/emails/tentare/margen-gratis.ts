// Los dos correos del margen del plan gratis (lib/billing/aviso-margen-gratis.ts). Aquí solo se decide qué
// dicen; cómo se ven lo pone `correoTentare`.
//
// ⚠️ TEXTO APROBADO por el fundador (30-nov-2026). Cambiar una frase es pedirle visto bueno otra vez.
// Las frases de `variosEstudios` (24-dic-2026) están SIN aprobar.
// Las cifras (límite y precio) salen del catálogo, nunca a mano.
//
// «Entra en el panel para que lo contemos de nuevo» es literal a propósito: la medición solo la dispara abrir
// el panel, y quien no entra sigue con la fecha puesta aunque ya haya bajado.

import { TZ_ESTUDIO } from '../../utils.ts';
import { PLAN_INFO } from '../../billing/entitlements.ts';
import { LIMITE_RESERVAS_MES } from '../../billing/plan-gratis.ts';
import type { TipoAvisoMargen } from '../../billing/aviso-margen-gratis-reglas.ts';
import { correoTentare } from './plantilla.ts';

const fechaDeCierre = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: TZ_ESTUDIO });

export function correoMargenGratis(p: {
  tipo: TipoAvisoMargen;
  estudioNombre: string;
  /** El límite lo suman varios estudios del mismo negocio. */
  variosEstudios?: boolean;
  /** 'YYYY-MM-DD' en que se cierra el panel. */
  cierraEl: string;
  diasRestantes: number;
  /** Suscripción, en el despliegue desde el que se manda. */
  urlPlan: string;
}): { asunto: string; preheader: string; html: string } {
  const estudio = p.estudioNombre.trim() || 'Tu estudio';
  const fecha = fechaDeCierre(p.cierraEl);
  const planDePago = `Founding Studio de pago: ${PLAN_INFO.BASE.precioMes} €/mes, sin tope de reservas. Con ese plan, las oportunidades y el Autopilot de Rendimiento, las sustituciones automáticas y la redacción con IA van aparte, como complementos.`;

  const c = p.tipo === 'inicio'
    ? {
        asunto: `${estudio}: tienes hasta el ${fecha} para elegir plan`,
        titular: 'Tu estudio está creciendo',
        parrafos: [
          p.variosEstudios
            ? `Entre ${estudio} y los demás estudios de tu negocio en Tentare habéis pasado de ${LIMITE_RESERVAS_MES} reservas en los últimos 30 días, el límite de Founding Studio gratis, que es para todos juntos.`
            : `${estudio} ha pasado de ${LIMITE_RESERVAS_MES} reservas en los últimos 30 días, el límite de Founding Studio gratis.`,
          p.variosEstudios
            ? `Hasta el ${fecha} todo sigue igual. Ese día se cierra el panel de tus estudios gratis, y cada estudio se reabre cuando tiene su plan: ${planDePago}`
            : `Hasta el ${fecha} todo sigue igual. Ese día el panel se cierra hasta que te pases a ${planDePago}`,
          `La app de tus clientes sigue funcionando. ${p.variosEstudios ? 'Si entre todos volvéis' : 'Si vuelves'} a ${LIMITE_RESERVAS_MES} o menos, entra en el panel antes de ese día para que lo contemos de nuevo y el plazo se quite.`,
        ],
      }
    : {
        asunto: `${estudio}: tu panel se cierra el ${fecha}`,
        titular: p.diasRestantes === 1 ? 'Queda 1 día' : `Quedan ${p.diasRestantes} días`,
        parrafos: [
          p.variosEstudios
            ? `En la última cuenta, ${estudio} y los demás estudios de tu negocio seguían sumando más de ${LIMITE_RESERVAS_MES} reservas en 30 días.`
            : `En la última cuenta, ${estudio} seguía por encima de ${LIMITE_RESERVAS_MES} reservas en 30 días.`,
          p.variosEstudios
            ? `El ${fecha} se cierra el panel de los estudios gratis que no se hayan pasado a ${planDePago}`
            : `El ${fecha} se cierra el panel si no te has pasado a ${planDePago}`,
          `No se borra nada y la app de tus clientes sigue funcionando. ${p.variosEstudios ? 'Si entre todos ya habéis bajado' : 'Si ya has bajado'} a ${LIMITE_RESERVAS_MES} o menos, entra en el panel antes de ese día para que lo contemos de nuevo.`,
        ],
      };

  const preheader = c.parrafos[0];
  const html = correoTentare({
    preheader,
    titular: c.titular,
    parrafos: c.parrafos,
    boton: { href: p.urlPlan, texto: 'Ver mi plan' },
    motivo: `Te escribimos porque eres el propietario de ${estudio} en Tentare.`,
  });
  return { asunto: c.asunto, preheader, html };
}
