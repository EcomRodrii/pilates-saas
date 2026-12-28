import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Reservar y aceptar plaza desde la web y el widget: sin estado devuelto por la base no se da la plaza por confirmada.
const admin = readFileSync(join(import.meta.dirname, '..', 'db', 'supabase-data-admin.ts'), 'utf8');

for (const nombre of ['crearReservaPublica', 'aceptarOfertaListaEspera']) {
  test(`${nombre} no inventa CONFIRMADA`, () => {
    const desde = admin.indexOf(`export async function ${nombre}(`);
    assert.ok(desde >= 0, `no encuentro ${nombre}`);
    const hasta = admin.indexOf('\nexport ', desde + 10);
    const cuerpo = admin.slice(desde, hasta < 0 ? undefined : hasta);
    assert.doesNotMatch(cuerpo, /\?\?\s*'CONFIRMADA'/);
    assert.match(cuerpo, /SIN_COMPROBAR/);
  });
}
