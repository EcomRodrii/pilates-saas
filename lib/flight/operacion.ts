import { createHmac, randomUUID } from 'node:crypto';

const OPERACIONES = ['room58.read', 'manager.read'] as const;
const HITOS = ['accepted', 'authorized', 'loaded', 'completed'] as const;
const CODIGOS = ['REJECTED', 'DEPENDENCY', 'UNEXPECTED'] as const;
export type Operacion = typeof OPERACIONES[number];
export type Hito = typeof HITOS[number];
export type Codigo = typeof CODIGOS[number];
export interface RegistroFlight {
  readonly id: string;
  readonly estudio: string;
  readonly operacion: Operacion;
  readonly resultado: 'success' | 'failure' | 'exception';
  readonly codigo: Codigo | 'NONE';
  readonly duracionMs: number;
  readonly intentos: number;
  readonly hitos: readonly { readonly nombre: Hito; readonly ms: number }[];
}
export interface DestinoFlight {
  /** Solo operaciones síncronas de instrumentación; no I/O ni captura de excepciones crudas. */
  abrir(): (registro: RegistroFlight) => void;
}
export interface Flight {
  hito(nombre: Hito): void;
  cerrar(resultado: RegistroFlight['resultado'], codigo?: Codigo): RegistroFlight;
  ejecutar<T>(accion: () => Promise<T>): Promise<T>;
  estado(): { registro?: RegistroFlight; entrega: 'off' | 'pending' | 'recorded' | 'failed' };
}

/** Una instancia por proceso. Sin exportación por defecto, sin registro global de tenants. */
export function crearFlight(opciones: {
  clave: string;
  muestreo?: number;
  destino?: DestinoFlight;
  reloj?: () => number;
}) {
  const { clave, destino } = opciones;
  if (typeof clave !== 'string' || clave.length < 32) throw new Error('FLIGHT_KEY_INVALID');
  const tasa = opciones.muestreo ?? 0;
  if (!Number.isFinite(tasa) || tasa < 0 || tasa > 0.01) throw new Error('FLIGHT_SAMPLE_INVALID');
  const reloj = opciones.reloj ?? (() => performance.now());
  const registros = new Map<string, { expira: number; flight: Flight }>();
  const aperturas: number[] = [];
  const hash = (partes: string[]) => createHmac('sha256', clave).update(JSON.stringify(partes)).digest('hex');
  return {
    iniciar({ estudioId, operacionId = randomUUID(), operacion }: {
      estudioId: string; operacionId?: string; operacion: Operacion;
    }): Flight {
      if (!OPERACIONES.includes(operacion) || typeof estudioId !== 'string' || !estudioId || estudioId.length > 256 || typeof operacionId !== 'string' || !operacionId || operacionId.length > 256) {
        throw new Error('FLIGHT_INPUT_INVALID');
      }
      const inicio = reloj();
      const id = hash([estudioId, operacion, operacionId]);
      const estudio = hash(['studio', estudioId]);
      for (const [k, v] of registros) if (v.expira <= inicio) registros.delete(k);
      const anterior = registros.get(id);
      if (anterior) return anterior.flight;
      while (aperturas.length && inicio - aperturas[0] >= 60_000) aperturas.shift();
      // Tasa máxima 1%; diez aperturas/60s móviles por instancia, 1024 identidades/5min.
      const elegido = registros.size < 1024 && aperturas.length < 10 && parseInt(id.slice(0, 8), 16) / 2 ** 32 < tasa;
      let entrega: ReturnType<Flight['estado']>['entrega'] = 'off';
      let enviar: ((registro: RegistroFlight) => void) | undefined;
      if (elegido && destino) {
        aperturas.push(inicio);
        try { enviar = destino.abrir(); entrega = 'pending'; } catch { entrega = 'failed'; }
      }
      let registro: RegistroFlight | undefined;
      let intentos = 0;
      const hitos: { nombre: Hito; ms: number }[] = [];
      const transcurrido = () => Math.min(3_600_000, Math.max(0, Math.round(reloj() - inicio)));
      const flight: Flight = {
        hito(nombre) {
          if (!HITOS.includes(nombre)) throw new Error('FLIGHT_MILESTONE_INVALID');
          if (!registro && !hitos.some(h => h.nombre === nombre)) hitos.push({ nombre, ms: transcurrido() });
        },
        cerrar(resultado, codigo) {
          if (registro) return registro;
          if (!['success', 'failure', 'exception'].includes(resultado) || (codigo && !CODIGOS.includes(codigo))) throw new Error('FLIGHT_RESULT_INVALID');
          registro = Object.freeze({ id, estudio, operacion,
            resultado, codigo: resultado === 'success' ? 'NONE' : codigo ?? 'UNEXPECTED',
            duracionMs: transcurrido(), intentos, hitos: Object.freeze(hitos.map(h => Object.freeze({ ...h }))) });
          if (enviar) {
            try { enviar(registro); entrega = 'recorded'; } catch { entrega = 'failed'; }
          }
          return registro;
        },
        async ejecutar(accion) {
          if (!registro) intentos = Math.min(1000, intentos + 1);
          try { const valor = await accion(); flight.cerrar('success'); return valor; }
          catch (error) { flight.cerrar('exception', 'UNEXPECTED'); throw error; }
          // Un resultado de negocio rechazado debe declararse dentro de accion, antes de retornar.
        },
        estado: () => ({ registro, entrega }),
      };
      if (registros.size < 1024) registros.set(id, { expira: inicio + 300_000, flight });
      return flight;
    },
  };
}
