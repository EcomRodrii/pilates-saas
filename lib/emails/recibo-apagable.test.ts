import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('el justificante de cobro respeta el apagado del estudio por sus dos puertas', () => {
  assert.match(leer('./plantillas-server.ts'), /esTipoEditable\(tipo\) \|\| tipo === 'recibo'/);
  assert.match(leer('./enviar-recibo-webhook.ts'), /envioDesactivado\(p\.studioId, 'recibo'\)/);
  assert.match(leer('../../app/api/emails/send/route.ts'), /envioDesactivado\(sesion\.studioId, tipo\)/);
});
