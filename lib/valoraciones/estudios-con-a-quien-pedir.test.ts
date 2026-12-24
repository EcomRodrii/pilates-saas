import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estudiosConAQuienPedir, estudiosQuePiden } from './estudios-con-a-quien-pedir.ts';

const clases = [{ id: 'c1', studio_id: 'a' }, { id: 'c2', studio_id: 'b' }];
const socio = { id: 's1', nombre: 'S', apellidos: null, email: null, borrado_en: null };
const asistio = (sesion_id: string, socio_id: string | null = 's1') => ({ id: `r-${sesion_id}`, sesion_id, socio_id, estado: 'ASISTIDA' });

test('un estudio con los dos canales apagados no gasta ningún run', () => {
  const piden = estudiosQuePiden([
    { id: 'a', pedir_valoracion_por_email: false, app_pide_valoracion: false },
    { id: 'b', pedir_valoracion_por_email: false, app_pide_valoracion: true },
    { id: 'c', pedir_valoracion_por_email: null, app_pide_valoracion: null },
  ]);
  assert.deepEqual(piden.map((e) => e.id), ['b', 'c']);
});

test('solo entran los estudios con una clase a la que asistió alguien a quien pedir', () => {
  const estudios = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(estudiosConAQuienPedir(estudios, clases, [], [socio]), []);
  assert.deepEqual(estudiosConAQuienPedir(estudios, clases, [asistio('c2')], [socio]), [{ id: 'b' }]);
  // Sin ficha (ClassPass/USC) o con la ficha borrada la clase nunca se marcaría: tampoco entra.
  assert.deepEqual(estudiosConAQuienPedir(estudios, clases, [asistio('c1', null)], [socio]), []);
  assert.deepEqual(estudiosConAQuienPedir(estudios, clases, [asistio('c1')], [{ ...socio, borrado_en: '2026-12-01' }]), []);
});
