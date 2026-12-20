import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cierreSeguro, controlEjecucionDe, controlMedicionDe, detalleDeEnvio, intentoDeCobro, mensajeDePasoFallido,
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

test('detalleDeEnvio: todos los códigos tienen frase, y ninguna lleva datos de la clienta', () => {
  const codigos: CodigoEnvio[] = [
    'EMAIL_ENVIADO', 'EMAIL_SIN_CLIENTE', 'EMAIL_SIN_FICHA', 'EMAIL_SIN_DIRECCION', 'EMAIL_SIN_MENSAJE', 'EMAIL_NO_CONFIGURADO', 'EMAIL_RECHAZADO',
    'NO_LLEGA', 'CONTACTO_SIN_CLIENTE', 'CONTACTO_SIN_MENSAJE', 'CONTACTO_SIN_FICHA', 'CONTACTO_DEUDA_SIN_COMPROBAR', 'CONTACTO_DEUDA_SALDADA',
    'CONTACTO_WHATSAPP_ENVIADO', 'CONTACTO_WHATSAPP_RECHAZADO', 'CONTACTO_EMAIL_ENVIADO',
  ];
  for (const codigo of codigos) {
    const frase = detalleDeEnvio({ ok: false, codigo }, null);
    assert.ok(frase.length > 0, codigo);
    assert.doesNotMatch(frase, /@|\d{6,}/, codigo);
  }
});

test('mensajeDePasoFallido: mensaje fijo con el nombre del paso y ids', () => {
  assert.equal(mensajeDePasoFallido('cobrar', { recomendacionId: 'r1', reciboId: 'rc1' }),
    '[decision] el paso cobrar ha fallado (recomendacionId=r1 reciboId=rc1): el detalle está en Sentry');
  assert.equal(mensajeDePasoFallido('x', {}), '[decision] el paso x ha fallado: el detalle está en Sentry');
});
