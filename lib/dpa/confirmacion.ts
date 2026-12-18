import { Resend } from 'resend';
import { correoTentare } from '../emails/tentare/plantilla.ts';
import { esDominioReservado } from '../emails/dominios-reservados.ts';
import { remitentePorMarca } from '../emails/remitente.ts';
import type { IdentidadEstudio } from './reglas.ts';

// Confirmación por correo de la aceptación del acuerdo de encargo. ENSAYO TÉCNICO: el envío real está APAGADO por
// defecto (DPA_CONFIRMACION_CORREO=activa lo enciende) y no existe ninguna versión del acuerdo publicada. Aquí no hay
// ningún texto jurídico: el correo solo recoge hechos del registro (versión, fecha, estudio, referencia, huella) y
// remite al justificante descargable del panel. NO adjunta nada, ni mandatos SEPA, ni datos de clientas.

export interface DatosConfirmacion {
  aceptacionId: string;
  version: string;
  versionHash: string;
  aceptadaEn: string;
  estudio: Pick<IdentidadEstudio, 'razonSocial' | 'nif'>;
  urlPanel: string;
}
export interface MensajeCorreo { to: string; subject: string; html: string; text: string; idempotencyKey: string }
export interface ResultadoEnvio { ok: boolean; id?: string; error?: string }
export interface ProveedorCorreo { nombre: string; enviar(m: MensajeCorreo): Promise<ResultadoEnvio> }

/** Clave de idempotencia ante el proveedor: una por aceptación, siempre la misma. */
export const claveIdempotenciaConfirmacion = (aceptacionId: string) => `dpa-confirmacion/${aceptacionId}`;

/** El envío real solo se enciende expresamente. */
export const confirmacionActiva = (env: Record<string, string | undefined>) => env.DPA_CONFIRMACION_CORREO === 'activa';

const fechaMadrid = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Madrid' }).format(new Date(iso));

export function construirConfirmacion(d: DatosConfirmacion): { subject: string; html: string; text: string } {
  const fecha = fechaMadrid(d.aceptadaEn);
  const filas = [
    ['Estudio', `${d.estudio.razonSocial} · NIF ${d.estudio.nif}`],
    ['Versión del acuerdo', d.version],
    ['Fecha y hora (Madrid)', fecha],
    ['Referencia del registro', d.aceptacionId],
    ['Huella SHA-256 del texto', d.versionHash],
  ];
  const text = [
    'Hemos registrado la aceptación del acuerdo de encargo de tratamiento.',
    ...filas.map(([k, v]) => `${k}: ${v}`),
    `Puedes descargar el justificante en: ${d.urlPanel}`,
    'Este correo confirma el registro; no incluye el acuerdo ni adjuntos.',
  ].join('\n');
  const html = correoTentare({
    preheader: `Aceptación registrada · versión ${d.version}`,
    antetitulo: 'Protección de datos',
    titular: 'Hemos registrado la aceptación del acuerdo',
    parrafos: ['Esto es lo que consta en el registro:'],
    agenda: { titulo: null, filas: filas.map(([cuando, que]) => ({ cuando: cuando!, que: que! })) },
    boton: { href: d.urlPanel, texto: 'Descargar el justificante' },
    nota: 'Este correo confirma el registro de la aceptación; no incluye el acuerdo ni adjuntos. El justificante se descarga desde tu panel.',
    motivo: `Te escribimos porque has aceptado el acuerdo en nombre de ${d.estudio.razonSocial} en Tentare.`,
  });
  return { subject: `Aceptación del acuerdo de encargo registrada — versión ${d.version}`, html, text };
}

/**
 * Proveedor SIMULADO para pruebas y CI: no sale nada de la máquina. Imita la idempotencia de Resend (misma clave →
 * mismo id y sin segundo mensaje) pero cuenta cada llamada, para poder probar que NUESTRA capa no vuelve a llamar.
 */
export function proveedorSimulado(opts: { fallarLasPrimeras?: number } = {}) {
  const enviados: MensajeCorreo[] = [];
  const porClave = new Map<string, string>();
  let llamadas = 0, fallosRestantes = opts.fallarLasPrimeras ?? 0;
  return {
    nombre: 'simulado', enviados,
    get llamadas() { return llamadas; },
    async enviar(m: MensajeCorreo): Promise<ResultadoEnvio> {
      llamadas++;
      if (fallosRestantes > 0) { fallosRestantes--; return { ok: false, error: 'fallo simulado del proveedor' }; }
      const previo = porClave.get(m.idempotencyKey);
      if (previo) return { ok: true, id: previo };
      const id = `sim-${porClave.size + 1}`;
      porClave.set(m.idempotencyKey, id); enviados.push(m);
      return { ok: true, id };
    },
  } satisfies ProveedorCorreo & { enviados: MensajeCorreo[]; llamadas: number };
}

/**
 * Proveedor de la confirmación. SOLO en un proceso que NO es de producción (NODE_ENV distinto de «production» y sin
 * VERCEL_ENV) y con DPA_CONFIRMACION_PROVEEDOR=simulado se usa el simulado (en memoria, no envía nada); en producción
 * y en previews de Vercel esa variable se IGNORA y siempre es Resend. DPA_CONFIRMACION_SIMULADO_FALLOS=n hace fallar
 * las n primeras llamadas (para ensayar el reintento). No hay ruta, cabecera ni parámetro que lo active.
 */
let simuladoDeProceso: ReturnType<typeof proveedorSimulado> | null = null;
export function proveedorDeConfirmacion(env: Record<string, string | undefined>): ProveedorCorreo {
  const entornoDeEnsayo = env.NODE_ENV !== 'production' && !env.VERCEL_ENV;
  if (entornoDeEnsayo && env.DPA_CONFIRMACION_PROVEEDOR === 'simulado') {
    const n = Number.parseInt(env.DPA_CONFIRMACION_SIMULADO_FALLOS ?? '0', 10);
    simuladoDeProceso ??= proveedorSimulado({ fallarLasPrimeras: Number.isFinite(n) && n > 0 ? Math.min(n, 5) : 0 });
    return simuladoDeProceso;
  }
  return proveedorResend(env);
}

/** Resend de verdad. Solo se construye si el envío está activado; sin clave o a un dominio reservado, no envía. */
export function proveedorResend(env: Record<string, string | undefined>): ProveedorCorreo {
  return {
    nombre: 'resend',
    async enviar(m) {
      const apiKey = env.RESEND_API_KEY;
      if (!apiKey || apiKey.startsWith('re_XXXX')) return { ok: false, error: 'sin proveedor de correo configurado' };
      if (esDominioReservado(m.to)) return { ok: false, error: 'dirección de ejemplo, no real' };
      try {
        const { data, error } = await new Resend(apiKey).emails.send(
          { from: remitentePorMarca('Tentare'), to: [m.to], subject: m.subject, html: m.html, text: m.text },
          { idempotencyKey: m.idempotencyKey });
        if (error) return { ok: false, error: error.message };
        return { ok: true, id: data?.id };
      } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'error al enviar' }; }
    },
  };
}
