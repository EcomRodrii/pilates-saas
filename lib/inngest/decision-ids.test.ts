import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Resend } from 'resend';
import {
  cierreSeguro, conReintento, controlEjecucionDe, controlMedicionDe, correoPudoSalir, detalleDeEnvio, envioIncierto, intentoDeCobro,
  mensajeDePasoFallido,
  type CodigoEnvio, type ResultadoEnvio,
} from './decision-ids.ts';
import type { Recomendacion } from '../decision/tipos.ts';

const base = {
  id: 'rec-1', studioId: 'st-1', decisionSessionId: 'ses-1', algorithmVersion: 'v', especialista: 'RETENCION', tipo: 'RECUPERAR_SOCIA',
  dedupeKey: 'RETENCION:RECUPERAR_SOCIA:so-1', titulo: 'Marta Pérez lleva 30 días sin venir', motivo: 'Marta no viene desde marzo',
  datosUsados: { nombre: 'Marta Pérez', email: 'marta@ejemplo.com' }, riesgo: 'BAJO', impacto: null, confianza: 'ALTA', score: 1,
  prioridad: 1, nivelAutonomia: 1, accion: { tipo: 'CONTACTO_MANUAL', canal: 'WHATSAPP', textoSugerido: 'Hola Marta' }, socioId: 'so-1',
  sesionId: null, reciboId: null, tiempoEstimadoMin: 1, estado: 'APROBADA', vistaEn: null, expiraEn: '2026-12-30T00:00:00.000Z',
  creadoEn: '2026-12-20T00:00:00.000Z', resueltoEn: null, resueltoPor: 'AUTONOMIA',
} as unknown as Recomendacion;

test('controlEjecucionDe: solo ids y enums, sin título, motivo ni datos de la clienta', () => {
  const c = controlEjecucionDe(base);
  assert.deepEqual(c, {
    estado: 'APROBADA', studioId: 'st-1', tipo: 'RECUPERAR_SOCIA', accionTipo: 'CONTACTO_MANUAL', reciboIds: [], socioId: 'so-1', resueltoPor: 'AUTONOMIA',
  });
  assert.doesNotMatch(JSON.stringify(c), /Marta|ejemplo|Hola/);
});

test('controlEjecucionDe: los recibos solo salen en un cobro', () => {
  const cobro = { ...base, accion: { tipo: 'COBRAR_RECIBOS', reciboIds: ['r1', 'r2'] } } as unknown as Recomendacion;
  assert.deepEqual(controlEjecucionDe(cobro).reciboIds, ['r1', 'r2']);
  assert.deepEqual(controlEjecucionDe(base).reciboIds, []);
});

test('controlMedicionDe: solo una EJECUTADA con fecha se puede medir', () => {
  assert.equal(controlMedicionDe(base), null);
  assert.equal(controlMedicionDe({ ...base, estado: 'EJECUTADA' } as Recomendacion), null);
  assert.deepEqual(controlMedicionDe({ ...base, estado: 'EJECUTADA', resueltoEn: '2026-12-21T10:00:00.000Z' } as Recomendacion),
    { tipo: 'RECUPERAR_SOCIA', resueltoEn: '2026-12-21T10:00:00.000Z' });
});

test('cierreSeguro: se queda sin el motivo (mensaje de la base de datos)', () => {
  assert.deepEqual(cierreSeguro({ ok: false, noEstaba: true, ...{ motivo: 'duplicate key (email)=(a@b.c)' } } as never), { ok: false, noEstaba: true });
  assert.deepEqual(cierreSeguro({ ok: true }), { ok: true, noEstaba: false });
});

test('intentoDeCobro: solo los campos que lee resumirCobro, y la frase pasa por limpiarTexto', () => {
  const i = intentoDeCobro({ ok: false, errorCode: 'FALLO_COBRO', error: 'No se pudo completar para ana@ejemplo.com', paymentIntentId: 'pi_1', socioId: 'x' } as never);
  assert.deepEqual(Object.keys(i).sort(), ['error', 'errorCode', 'ok']);
  assert.doesNotMatch(i.error ?? '', /ana@ejemplo\.com/);
  assert.deepEqual(intentoDeCobro({ ok: true, status: 'processing', importe: 30, aviso: 'COBRADO_SIN_PERSISTIR' }),
    { ok: true, status: 'processing', importe: 30, aviso: 'COBRADO_SIN_PERSISTIR' });
});

test('detalleDeEnvio: reproduce las frases de antes a partir del código', () => {
  const d = (r: ResultadoEnvio, c: string | null = null) => detalleDeEnvio(r, c);
  assert.equal(d({ ok: true, codigo: 'EMAIL_ENVIADO' }), 'Email enviado');
  assert.equal(d({ ok: true, codigo: 'EMAIL_ENVIADO', conCodigoDescuento: true }, 'REACT-AB12'), 'Email enviado · código REACT-AB12');
  assert.equal(d({ ok: false, codigo: 'EMAIL_SIN_DIRECCION' }), 'El cliente no tiene email registrado');
  assert.equal(d({ ok: false, codigo: 'NO_LLEGA', noLlega: { sinPermisoOfertas: true, tieneEmail: true, porWhatsapp: false, correoRoto: false } }),
    'No se le ha enviado nada: no ha aceptado recibir ofertas del estudio.');
  assert.equal(d({ ok: false, codigo: 'NO_LLEGA', noLlega: { sinPermisoOfertas: false, tieneEmail: false, porWhatsapp: true, correoRoto: false } }),
    'No se le ha enviado nada: no tiene email y el WhatsApp del estudio no está conectado.');
  assert.equal(d({ ok: false, codigo: 'NO_LLEGA', noLlega: { sinPermisoOfertas: false, tieneEmail: true, porWhatsapp: false, correoRoto: true } }),
    'No se le ha enviado nada: su correo está marcado como roto.');
  assert.equal(d({ ok: true, codigo: 'CONTACTO_WHATSAPP_ENVIADO' }), 'WhatsApp enviado');
  assert.equal(d({ ok: true, codigo: 'CONTACTO_EMAIL_ENVIADO' }), 'Mensaje enviado por email');
});

test('detalleDeEnvio: las 16 frases son, letra por letra, las que escribía el código anterior', () => {
  // Cada literal es el `detalle` que devolvían ejecutarEnvioEmail / ejecutarContactoSocia antes de pasar a códigos.
  const noLlega = { sinPermisoOfertas: false, tieneEmail: true, porWhatsapp: false, correoRoto: false };
  const esperadas: Array<[ResultadoEnvio, string | null, string]> = [
    [{ ok: true, codigo: 'EMAIL_ENVIADO' }, null, 'Email enviado'],
    [{ ok: true, codigo: 'EMAIL_ENVIADO', conCodigoDescuento: true }, 'REACT-AB12', 'Email enviado · código REACT-AB12'],
    [{ ok: false, codigo: 'EMAIL_SIN_CLIENTE' }, null, 'Sin cliente asociado'],
    [{ ok: false, codigo: 'EMAIL_SIN_FICHA' }, null, 'No se ha encontrado su ficha: no se le ha enviado nada'],
    [{ ok: false, codigo: 'EMAIL_SIN_DIRECCION' }, null, 'El cliente no tiene email registrado'],
    [{ ok: false, codigo: 'EMAIL_SIN_MENSAJE' }, null, 'Sin mensaje para el cliente para este tipo de recomendación'],
    [{ ok: false, codigo: 'EMAIL_NO_CONFIGURADO' }, null, 'Resend no configurado (RESEND_API_KEY)'],
    [{ ok: false, codigo: 'EMAIL_RECHAZADO' }, null, 'El proveedor de correo no ha aceptado el mensaje: no se le ha enviado nada.'],
    [{ ok: false, codigo: 'EMAIL_INCIERTO' }, null, 'El proveedor de correo no ha confirmado el envío: no se sabe si le ha llegado, y no se ha vuelto a enviar para no duplicarlo.'],
    [{ ok: false, codigo: 'NO_LLEGA', noLlega: { ...noLlega, sinPermisoOfertas: true } }, null, 'No se le ha enviado nada: no ha aceptado recibir ofertas del estudio.'],
    [{ ok: false, codigo: 'NO_LLEGA', noLlega: { ...noLlega, tieneEmail: false } }, null, 'No se le ha enviado nada: no tiene email.'],
    [{ ok: false, codigo: 'NO_LLEGA', noLlega: { ...noLlega, correoRoto: true, porWhatsapp: true } }, null, 'No se le ha enviado nada: su correo está marcado como roto y el WhatsApp del estudio no está conectado.'],
    [{ ok: false, codigo: 'NO_LLEGA', noLlega }, null, 'No se le ha enviado nada: el envío de emails no está configurado.'],
    [{ ok: true, codigo: 'CONTACTO_SIN_CLIENTE' }, null, 'Recomendación sin cliente — marcada como gestionada.'],
    [{ ok: true, codigo: 'CONTACTO_SIN_MENSAJE' }, null, 'Sin mensaje automático para este tipo — marcada como gestionada.'],
    [{ ok: false, codigo: 'INVITACION_NO_SALE', motivoInvitacion: 'clase-llena' }, null, 'No se le ha enviado la invitación. La clase ya está llena.'],
    [{ ok: false, codigo: 'CONTACTO_SIN_FICHA' }, null, 'No se ha encontrado su ficha: no se le ha enviado nada.'],
    [{ ok: false, codigo: 'CONTACTO_DEUDA_SIN_COMPROBAR' }, null, 'No se ha podido comprobar si sigue debiendo: no se le ha enviado nada.'],
    [{ ok: false, codigo: 'CONTACTO_DEUDA_SALDADA' }, null, 'Ya no tiene pagos pendientes: no se le ha enviado nada.'],
    [{ ok: true, codigo: 'CONTACTO_WHATSAPP_ENVIADO' }, null, 'WhatsApp enviado'],
    [{ ok: false, codigo: 'CONTACTO_WHATSAPP_RECHAZADO' }, null, 'No se le ha enviado nada: WhatsApp no ha aceptado el mensaje y no hay email por el que mandárselo.'],
    [{ ok: true, codigo: 'CONTACTO_EMAIL_ENVIADO' }, null, 'Mensaje enviado por email'],
  ];
  // Los 18 códigos; `CONTACTO_WHATSAPP_INCIERTO` tiene su prueba en reserva-contacto.
  const codigos: CodigoEnvio[] = [
    'EMAIL_ENVIADO', 'EMAIL_SIN_CLIENTE', 'EMAIL_SIN_FICHA', 'EMAIL_SIN_DIRECCION', 'EMAIL_SIN_MENSAJE', 'EMAIL_NO_CONFIGURADO', 'EMAIL_RECHAZADO', 'EMAIL_INCIERTO',
    'NO_LLEGA', 'INVITACION_NO_SALE', 'CONTACTO_SIN_CLIENTE', 'CONTACTO_SIN_MENSAJE', 'CONTACTO_SIN_FICHA', 'CONTACTO_DEUDA_SIN_COMPROBAR', 'CONTACTO_DEUDA_SALDADA',
    'CONTACTO_WHATSAPP_ENVIADO', 'CONTACTO_WHATSAPP_RECHAZADO', 'CONTACTO_EMAIL_ENVIADO',
  ];
  assert.equal(codigos.length, 18);
  assert.deepEqual(new Set(esperadas.map(([r]) => r.codigo)), new Set(codigos));
  for (const [r, codigo, frase] of esperadas) assert.equal(detalleDeEnvio(r, codigo), frase, r.codigo);
  // Sin el código de descuento disponible, no se inventa uno.
  assert.equal(detalleDeEnvio({ ok: true, codigo: 'EMAIL_ENVIADO', conCodigoDescuento: true }, null), 'Email enviado');
  for (const [, , frase] of esperadas) assert.doesNotMatch(frase, /@|\d{6,}/);
});

test('mensajeDePasoFallido: mensaje fijo con el nombre del paso y ids', () => {
  assert.equal(mensajeDePasoFallido('cobrar', { recomendacionId: 'r1', reciboId: 'rc1' }),
    '[decision] el paso cobrar ha fallado (recomendacionId=r1 reciboId=rc1): el detalle está en Sentry');
  assert.equal(mensajeDePasoFallido('x', {}), '[decision] el paso x ha fallado: el detalle está en Sentry');
});

test('correoPudoSalir: respuesta perdida, 5xx y 409 no son un «no»; validación, cuota y límite de ritmo, sí', () => {
  for (const statusCode of [null, undefined, 500, 502, 503, 409]) assert.equal(correoPudoSalir({ statusCode }), true, String(statusCode));
  for (const statusCode of [400, 401, 403, 404, 422, 429]) assert.equal(correoPudoSalir({ statusCode }), false, String(statusCode));
});

test('lo que devuelve de verdad el SDK de Resend: no lanza, y cada caso cae donde toca', async () => {
  const real = globalThis.fetch;
  const enviar = async (f: () => Promise<Response>) => {
    globalThis.fetch = f as typeof fetch;
    try {
      const { error } = await new Resend('re_ficticia').emails.send({ from: 'a@ejemplo.test', to: ['b@ejemplo.test'], subject: 's', html: 'h' }, { idempotencyKey: 'rec-1' });
      assert.ok(error);
      return correoPudoSalir(error);
    } finally { globalThis.fetch = real; }
  };
  const json = (statusCode: number, name: string) => async () => new Response(JSON.stringify({ statusCode, name, message: 'x' }), { status: statusCode });
  assert.equal(await enviar(async () => { throw new TypeError('fetch failed'); }), true, 'se perdió la respuesta');
  assert.equal(await enviar(async () => new Response('<html>', { status: 502 })), true, '5xx sin JSON');
  assert.equal(await enviar(json(409, 'invalid_idempotent_request')), true, 'el primer intento ya entró');
  assert.equal(await enviar(json(422, 'validation_error')), false);
  assert.equal(await enviar(json(429, 'rate_limit_exceeded')), false);
});

test('un envío sin confirmar, o que no sale en un reintento, se cierra como incierto; un rechazo de verdad, no', () => {
  const rechazado: ResultadoEnvio = { ok: false, codigo: 'EMAIL_RECHAZADO' };
  assert.equal(envioIncierto(rechazado), false);
  assert.equal(envioIncierto({ ok: false, codigo: 'EMAIL_INCIERTO' }), true);
  assert.equal(envioIncierto({ ok: false, codigo: 'CONTACTO_WHATSAPP_INCIERTO' }), true);
  assert.equal(envioIncierto(conReintento(rechazado, 1)), true);
  // Entre un intento y otro retiró el permiso o pagó: el primero pudo salir igual.
  for (const codigo of ['NO_LLEGA', 'CONTACTO_DEUDA_SALDADA'] as const) assert.equal(envioIncierto(conReintento({ ok: false, codigo }, 1)), true, codigo);
  assert.equal(envioIncierto(conReintento({ ok: true, codigo: 'EMAIL_ENVIADO' }, 2)), false);
  assert.equal(envioIncierto(conReintento({ ok: false, codigo: 'CONTACTO_WHATSAPP_RECHAZADO' }, 1)), true, 'el intento anterior pudo salir por el email de respaldo');
  assert.match(detalleDeEnvio({ ok: false, codigo: 'EMAIL_INCIERTO' }, null), /no se sabe si le ha llegado/);
  assert.doesNotMatch(detalleDeEnvio(conReintento(rechazado, 1), null), /no se le ha enviado nada/);
  // Y el ejecutor lo usa en los dos envíos y al cerrar.
  const src = readFileSync(new URL('./decision.ts', import.meta.url), 'utf8');
  assert.equal(src.match(/\.then\(e => conReintento\(e, attempt\)\)/g)?.length, 2);
  assert.equal(src.match(/if \(error\) return rechazoDelProveedor\(r, error\);/g)?.length, 2);
  assert.match(src, /envioIncierto\(e\) \? \{ incierto: true as const \}/);
  assert.match(src, /if \(incierto\) return \{ ok: false, codigo: 'EMAIL_INCIERTO' \};/);
});
