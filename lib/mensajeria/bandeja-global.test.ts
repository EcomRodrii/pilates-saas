import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandejaDeLaCuenta, mensajesPorEstudio } from './bandeja-global.ts';
import { TEXTO_RETIRADO } from '../moderacion/reglas.ts';

const socias = [{ id: 'soc-alba', studio_id: 'alba' }, { id: 'soc-nucleo', studio_id: 'nucleo' }];
const slugs = new Map([['alba', 'alba-pilates'], ['nucleo', 'nucleo-reformer'], ['ajeno', 'ajeno']]);
const conv = (id: string, studio_id: string, en: string) =>
  ({ id, studio_id, tipo: 'ALUMNA_MOSTRADOR', creado_en: '2026-09-01T10:00:00Z', ultimo_mensaje_en: en });
const part = (id: string, socio_id: string, leido_hasta = '-infinity') => ({ conversacion_id: id, socio_id, leido_hasta });
const msg = (id: string, creado_en: string, cuerpo: string, de = 'recepcion', oculto_en: string | null = null) =>
  ({ conversacion_id: id, creado_en, cuerpo, remitente_auth_user_id: de, oculto_en });
const T1 = '2026-09-14T10:00:00Z', T2 = '2026-09-15T10:00:00Z';

test('por estudio: el mensaje más reciente, y sin leer si lo está cualquiera de sus hilos', () => {
  const r = mensajesPorEstudio(socias, slugs,
    [part('a', 'soc-alba'), part('b', 'soc-alba', T2)],
    [conv('b', 'alba', T2), conv('a', 'alba', T1)],
    [msg('a', T1, 'Te guardo el sitio'), msg('b', T2, 'Nos vemos')], 'yo');
  assert.deepEqual(r, [{ slug: 'alba-pilates', texto: 'Nos vemos', en: T2, sinLeer: true }]);
});

test('lo propio va con «Tú:» y no enciende el punto', () => {
  const r = mensajesPorEstudio(socias, slugs, [part('a', 'soc-alba')], [conv('a', 'alba', T1)], [msg('a', T1, '¿Mañana hay clase?', 'yo')], 'yo');
  assert.deepEqual(r, [{ slug: 'alba-pilates', texto: 'Tú: ¿Mañana hay clase?', en: T1, sinLeer: false }]);
});

test('un mensaje retirado no enseña su texto', () => {
  const r = mensajesPorEstudio(socias, slugs, [part('a', 'soc-alba')], [conv('a', 'alba', T1)], [msg('a', T1, 'secreto', 'yo', T2)], 'yo');
  assert.equal(r[0].texto, TEXTO_RETIRADO);
});

test('nada de conversaciones sin su ficha, ni de su ficha en otro estudio, ni vacías', () => {
  const r = mensajesPorEstudio(socias, slugs,
    [part('otra', 'soc-de-otra'), part('cruzada', 'soc-alba'), part('vacia', 'soc-nucleo')],
    [conv('otra', 'alba', T1), conv('cruzada', 'ajeno', T1), conv('vacia', 'nucleo', T1)],
    [msg('otra', T1, 'x'), msg('cruzada', T1, 'y')], 'yo');
  assert.deepEqual(r, []);
});

test('sin fichas vinculadas (solo por email) no consulta nada', async () => {
  const admin = { from() { throw new Error('no debía consultar'); } } as never;
  assert.deepEqual(await bandejaDeLaCuenta(admin, 'yo', [], slugs), []);
});
