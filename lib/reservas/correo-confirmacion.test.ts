import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// El correo «Reserva confirmada» estuvo meses con plantilla e interruptor y sin nadie que lo mandara. Guardia estática de
// quién lo manda: la reserva confirmada de la web/widget o pagada en línea, y la que se confirma más tarde. Nadie más.

const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8').replace(/^\s*\/\/.*$/gm, '');

test('solo sale con la reserva CONFIRMADA: de la web o el widget, pagada en línea, o confirmada más tarde', () => {
  const admin = leer('lib/db/supabase-data-admin.ts');
  // Dos llamadas y la definición; y ninguna esperando al proveedor de correo.
  assert.equal(admin.split('mandarCorreoReservaConfirmada(').length - 1, 3);
  assert.ok(!admin.includes('await mandarCorreoReservaConfirmada') && !admin.includes('await enviarCorreoReservaConfirmada'));
  assert.ok(admin.includes('if (!p.reintento) mandarCorreoReservaConfirmada(admin, p);'));
  assert.match(admin, /if \(p\.estado === 'CONFIRMADA' && \(p\.canal === 'pago' \|\| p\.correo\)\) \{\s*mandarCorreoReservaConfirmada\(admin, p\);/);
  // Un correo por reserva aunque el camino se repita.
  assert.ok(admin.includes('idempotencyKey: `reserva-${p.reservaId}`'));
});

test('la web y el widget lo piden; la app de la alumna se identifica y no', () => {
  assert.ok(leer('app/api/public/reserva/route.ts').includes("correo: body.origen !== 'app',"));
  assert.ok(leer('lib/student/reservar.ts').includes("origen: 'app',"));
  assert.ok(leer('lib/student/pagar-clase.ts').includes("origen: 'app',"));
});
