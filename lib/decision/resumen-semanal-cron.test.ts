import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const fuente = readFileSync(join(import.meta.dirname, 'resumen-semanal-cron.ts'), 'utf8');
const email = readFileSync(join(import.meta.dirname, '../emails/tentare/cuenta.ts'), 'utf8');
const migracion = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261206100000_informe_mensual_estudio.sql'), 'utf8');

test('el informe mensual reclama deduplicación por estudio y mes antes de enviar', () => {
  const idxInsert = fuente.indexOf(".from('resumen_mensual_envios')");
  const idxEnviar = fuente.indexOf('enviarEmailInformeMensual({');
  assert.ok(idxInsert > 0);
  assert.ok(idxEnviar > idxInsert);
  assert.match(fuente, /claimError\.code === '23505'[\s\S]{0,80}ya enviado este mes/);
});

test('el informe agrega clases, ingresos netos y ocupación por día', () => {
  assert.match(fuente, /from\('sesiones'\)/);
  assert.match(fuente, /from\('reservas'\)/);
  assert.match(fuente, /from\('recibos'\)/);
  assert.match(fuente, /importeIngresado/);
  assert.match(fuente, /ingresos: euros\(ingresos\)/);
  assert.match(fuente, /ocupacion: ocupacionPct/);
  assert.match(fuente, /dias: informe\.dias/);
  assert.match(email, /Ocupación global/);
  assert.match(email, /Clases y ocupación por día de la semana/);
});

test('el cron mensual conserva la autenticación y programa solo el día 1 de cada mes', () => {
  const endpoint = readFileSync(join(import.meta.dirname, '../../app/api/cron/resumen-semanal/route.ts'), 'utf8');
  assert.match(endpoint, /SUPABASE_CRON_SECRET/);
  assert.match(endpoint, /secretoValido/);
  assert.match(migracion, /'15 9 1 \* \*'/);
  assert.match(migracion, /cron\.unschedule/);
  assert.match(migracion, /resumen_semanal_envios/);
  assert.match(migracion, /resumen_mensual_envios/);
});
