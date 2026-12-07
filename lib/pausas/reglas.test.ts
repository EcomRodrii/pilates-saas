import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { enPausaElDia, errorDePausa, leerDatosPausa, resumenPausa, textoPausaAlumna } from './reglas.ts';

test('una pausa gratuita y una con cuota se leen; el cobro automático solo existe con cuota', () => {
  const libre = leerDatosPausa({ desde: '2027-01-10', cobroAutomatico: true });
  assert.deepEqual(libre, { ok: true, datos: { desde: '2027-01-10', vuelveEl: null, cuotaMensual: null, cobroAutomatico: false } });
  const conCuota = leerDatosPausa({ desde: '2027-01-10', vuelveEl: '2027-03-10', cuotaMensual: 20, cobroAutomatico: true });
  assert.deepEqual(conCuota, { ok: true, datos: { desde: '2027-01-10', vuelveEl: '2027-03-10', cuotaMensual: 20, cobroAutomatico: true } });
});

test('un importe o una fecha rara se rechaza, no se convierte en otra cosa', () => {
  for (const cuotaMensual of [0, -5, 0.5, 1001, 20.005, '20', NaN, Infinity]) {
    assert.equal(leerDatosPausa({ desde: '2027-01-10', cuotaMensual }).ok, false, `cuota ${String(cuotaMensual)}`);
  }
  for (const desde of [undefined, '', '2027-02-31', '10/01/2027', 20270110]) {
    assert.equal(leerDatosPausa({ desde }).ok, false, `desde ${String(desde)}`);
  }
  assert.equal(leerDatosPausa({ desde: '2027-01-10', vuelveEl: 'mañana' }).ok, false);
});

test('los errores de la base de datos salen en castellano y los desconocidos no se enseñan', () => {
  assert.equal(errorDePausa('YA_EN_PAUSA')?.status, 409);
  assert.equal(errorDePausa('duplicate key value violates unique constraint "uq_pausas_membresia_abierta"')?.status, 409);
  assert.equal(errorDePausa('permission denied for table recibos'), null);
});

test('la vuelta es el primer día fuera de la pausa', () => {
  const p = { desde: '2027-01-10', vuelveEl: '2027-02-10' };
  assert.equal(enPausaElDia(p, '2027-01-09'), false);
  assert.equal(enPausaElDia(p, '2027-01-10'), true);
  assert.equal(enPausaElDia(p, '2027-02-09'), true);
  assert.equal(enPausaElDia(p, '2027-02-10'), false);
  assert.equal(enPausaElDia({ desde: '2027-01-10', vuelveEl: null }, '2030-01-01'), true);
});

test('el resumen dice cuándo y cuánto', () => {
  assert.equal(
    resumenPausa({ desde: '2027-01-10', vuelveEl: null, cuotaMensual: 20, estado: 'ACTIVA' }),
    'Desde el 10/01/2027 · sin fecha de vuelta · 20 € al mes de mantenimiento',
  );
  assert.match(resumenPausa({ desde: '2027-01-10', vuelveEl: '2027-02-10', cuotaMensual: null, estado: 'PROGRAMADA' }), /^Empieza el 10\/01\/2027 · vuelve el 10\/02\/2027 · sin cobro$/);
});

test('a la alumna se le dice cuándo vuelve y cuánto paga, sin inventar', () => {
  const activa = textoPausaAlumna({ desde: '2027-01-10', vuelveEl: '2027-02-10', cuotaMensual: 20, estado: 'ACTIVA' });
  assert.equal(activa.titulo, 'Tu membresía está en pausa');
  assert.match(activa.cuerpo, /Vuelves el 10\/02\/2027\. Pagas 20 € al mes/);
  const libre = textoPausaAlumna({ desde: '2027-01-10', vuelveEl: null, cuotaMensual: null, estado: 'PROGRAMADA' });
  assert.doesNotMatch(libre.cuerpo, /Pagas|€/);
});

// El dinero de la pausa: lo que NO puede cambiar sin que alguien lo decida. El comportamiento se prueba contra Postgres
// en supabase/tests/pausas-membresia.test.ts.
const migraciones = new URL('../../supabase/migrations/', import.meta.url);
const sql = readFileSync(new URL(readdirSync(migraciones).find(f => f.endsWith('_pausas_membresia.sql'))!, migraciones), 'utf8');

test('la cuota de mantenimiento no cuelga de ninguna suscripción ni renueva nada', () => {
  const insert = sql.slice(sql.indexOf('insert into public.recibos'), sql.indexOf('on conflict (id) do nothing'));
  // Con suscripción, un impago definitivo la cancelaría y «CUOTA_PAUSADA» impediría cobrarla.
  assert.match(insert, /v_p\.socio_id, null,/, 'suscripcion_id va a NULL');
  assert.match(insert, /'PENDIENTE', false,/, 'es_renovacion va a false: cobrarlo no extiende ningún plan');
  assert.match(insert, /'rec-mant-' \|\| v_p\.id \|\| '-' \|\| to_char\(v_inicio/, 'id determinista por pausa y periodo');
});

test('las funciones de la pausa son solo del servidor', () => {
  for (const f of ['crear_pausa_membresia', 'modificar_pausa_membresia', 'finalizar_pausa_membresia', 'procesar_pausas_membresia', 'cobrar_pausa_interno']) {
    assert.match(sql, new RegExp(`'public\\.${f}\\(`), `${f} está en la lista de permisos revocados`);
  }
});
