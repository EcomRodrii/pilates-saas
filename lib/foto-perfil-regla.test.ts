import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { motivoFotoInvalida, TIPOS_FOTO_PERFIL, FOTO_PERFIL_MAX_BYTES } from './foto-perfil-regla.ts';

test('acepta los formatos que el bucket declara, y solo esos', () => {
  for (const t of TIPOS_FOTO_PERFIL) assert.equal(motivoFotoInvalida(t, 1000), null, t);
  // Un formato que el bucket rechaza tiene que caer AQUÍ, con un mensaje que
  // se entienda: si llega, el rechazo viene de Storage y no dice nada útil.
  for (const t of ['image/heic', 'image/gif', 'application/pdf', 'text/html', '']) {
    assert.ok(motivoFotoInvalida(t, 1000), t);
  }
});

test('el tope de tamaño es el del bucket, ni uno más', () => {
  assert.equal(motivoFotoInvalida('image/jpeg', FOTO_PERFIL_MAX_BYTES), null);
  assert.ok(motivoFotoInvalida('image/jpeg', FOTO_PERFIL_MAX_BYTES + 1));
});

test('la regla vive en UN sitio: cliente y servidor no pueden divergir', () => {
  // Este módulo no importa nada y lo usan los dos lados a propósito. Dos
  // listas serían dos criterios, y el que mandara sería el del bucket, con un
  // mensaje que la alumna no puede interpretar.
  assert.deepEqual(TIPOS_FOTO_PERFIL, ['image/jpeg', 'image/png', 'image/webp']);
  assert.equal(FOTO_PERFIL_MAX_BYTES, 5 * 1024 * 1024);
});

test('las dos rutas de foto propia miran los bytes antes de subir, no solo el tipo declarado', () => {
  for (const ruta of ['app/api/portal/instructora/foto/route.ts', 'app/api/public/foto-perfil/route.ts']) {
    const codigo = readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');
    const comprueba = codigo.indexOf('if (!tipoRealDeBytes(');
    assert.ok(comprueba > 0 && comprueba < codigo.indexOf('.upload('), ruta);
  }
});

test('quien sube la foto de una persona pregunta antes si la imagen se puede abrir', () => {
  const sube = {
    'components/manager/Perfil.tsx': 1,
    'lib/student/ficha-instructora.ts': 1,
    'lib/student/foto-perfil.ts': 1,
    'lib/portal-storage.ts': 2, // en el panel: la de la propietaria y la del instructor
  };
  for (const [ruta, veces] of Object.entries(sube)) {
    const codigo = readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');
    assert.equal(codigo.split('await imagenLegible(').length - 1, veces, ruta);
  }
});
