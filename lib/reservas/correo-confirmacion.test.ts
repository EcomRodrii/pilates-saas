import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// El correo «Reserva confirmada» estuvo meses con plantilla e interruptor y sin nadie que lo mandara. Guardia estática de
// quién lo pide: la web, el widget y el pago en línea. El envío y sus reintentos, en `cola-confirmacion.test.ts`.

const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8').replace(/^\s*\/\/.*$/gm, '');

test('lo piden la web, el widget y el pago en línea, y nadie espera al proveedor de correo', () => {
  const admin = leer('lib/db/supabase-data-admin.ts');
  // Se anota ANTES de reservar, en los dos caminos que pueden pedirlo.
  assert.ok(admin.indexOf('if (params.correo) await anotarConfirmacion(') < admin.indexOf("admin.rpc('reservar_plaza_con_max_diario'"));
  assert.equal(admin.split('await anotarConfirmacion(').length - 1, 3);
  assert.ok(!admin.includes('await mandarCorreoReservaConfirmada'));
  assert.match(admin, /if \(p\.estado === 'CONFIRMADA' && \(p\.canal === 'pago' \|\| p\.correo\)\) \{\s*mandarCorreoReservaConfirmada\(admin, p, true\);/);
  // Aprobar u ofrecer no amplía canales: solo sale lo que ya estaba anotado.
  assert.ok(admin.includes('mandarCorreoReservaConfirmada(admin, p, false);'));
  // Subida automática de la lista de espera: o lo manda la cola o el envío de siempre, nunca los dos.
  assert.match(admin, /await anunciarPlazaLiberada\(admin, \{ studioId: p\.studioId, reservaId, bonoConsumido \}\)\) \{\s*mandarCorreoReservaConfirmada\([^)]*\{ studioId: p\.studioId, reservaId \}, false\);\s*\} else \{\s*await notificarPromocionEspera\(/);
});

test('la web y el widget lo piden; la app de la alumna se identifica y no', () => {
  assert.ok(leer('app/api/public/reserva/route.ts').includes("correo: body.origen !== 'app',"));
  assert.ok(leer('lib/student/reservar.ts').includes("origen: 'app',"));
  assert.ok(leer('lib/student/pagar-clase.ts').includes("origen: 'app',"));
});
