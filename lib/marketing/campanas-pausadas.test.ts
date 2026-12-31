// Pausa del envío de campañas por estudio. La parte de la ruta se comprueba sobre
// el fuente: importa `@/…` y aquí no se puede cargar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { envioDeCampanasEnPausa } from './campanas-pausadas.ts';

const env = (valor?: string) => ({ CAMPANAS_PAUSADAS_ESTUDIOS: valor }) as unknown as NodeJS.ProcessEnv;

test('sin la variable, o vacía, ningún estudio está en pausa', () => {
  assert.equal(envioDeCampanasEnPausa('studio-a', env()), false);
  assert.equal(envioDeCampanasEnPausa('studio-a', env(' , ')), false);
});

test('solo están en pausa los estudios de la lista', () => {
  assert.equal(envioDeCampanasEnPausa('studio-a', env('studio-b, studio-a')), true);
  assert.equal(envioDeCampanasEnPausa('studio-c', env('studio-b,studio-a')), false);
  assert.equal(envioDeCampanasEnPausa('studio', env('studio-a')), false);
});

test('no hay comodín: * no pausa a nadie', () => {
  assert.equal(envioDeCampanasEnPausa('studio-c', env('*')), false);
  assert.equal(envioDeCampanasEnPausa('studio-a', env('*,studio-a')), true);
});

test('la ruta de envío mira la pausa antes de tocar la campaña y antes de encolar', () => {
  const ruta = readFileSync(
    join(import.meta.dirname, '../../app/api/marketing/campanas/[id]/enviar/route.ts'),
    'utf8',
  );
  const pausa = ruta.indexOf('if (envioDeCampanasEnPausa(sesion.studioId))');
  const marcada = ruta.indexOf(".update({ estado: 'ENVIANDO' })");
  const encolada = ruta.indexOf('await inngest.send(');
  assert.ok(pausa > 0 && marcada > 0 && encolada > 0);
  assert.ok(pausa < marcada && pausa < encolada);
});
