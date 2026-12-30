import type { DestinoFlight } from './operacion.ts';

/** Subconjunto de primitivas ya presentes en Sentry 10/11. No importa ni inicia SDK. */
interface Span {
  setAttributes(attributes: Record<string, string | number>): unknown;
  setStatus(status: { code: 1 | 2; message?: string }): unknown;
  end(): void;
}
export interface SentryFlight {
  startInactiveSpan(options: { name: string; op: string; onlyIfParent: boolean }): Span;
}

/** Solo conectar tras aprobación. No cambia DSN, sampler, scope, user ni transport. */
export function destinoSentryFlight(sentry: SentryFlight): DestinoFlight {
  return {
    abrir() {
      // Se abre al iniciar la operación, dentro del contexto de request del SDK.
      // onlyIfParent evita crear una transacción independiente si no hay traza activa.
      const span = sentry.startInactiveSpan({ name: 'tentare.flight', op: 'tentare.operation', onlyIfParent: true });
      let terminado = false;
      return registro => {
        if (terminado) return;
        terminado = true;
        try {
          span.setAttributes({
            'flight.id': registro.id, 'flight.studio': registro.estudio,
            'flight.operation': registro.operacion, 'flight.result': registro.resultado,
            'flight.code': registro.codigo, 'flight.duration_ms': registro.duracionMs,
            'flight.attempts': registro.intentos,
            ...Object.fromEntries(registro.hitos.map(h => [`flight.milestone.${h.nombre}_ms`, h.ms])),
          });
          span.setStatus({ code: registro.resultado === 'success' ? 1 : 2 });
        } finally { span.end(); }
      };
    },
  };
}
