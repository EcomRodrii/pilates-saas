import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barrerBio, borrarBioDelEstudio, idPublicacion, PLAZO_BORRADOR_MS, PLAZO_PUBLICO_MS } from './archivos.ts';
import { almacenFalso, f } from './almacen-falso.ts';

const doc = (...fotos: string[]) => ({ bloques: [{ id: 'g', tipo: 'cuadricula', fotos }] });
const AHORA = Date.parse('2027-01-10T12:00:00Z');
const hace = (ms: number) => new Date(AHORA - ms).toISOString();

test('la limpieza borra lo que nadie cita cuando ha pasado su plazo, sin que nadie guarde', async () => {
  const a = almacenFalso({ fila: { borrador: doc(f(1)), publicado: doc(f(2)) } });
  a.poner('bio-media', f(2), hace(PLAZO_PUBLICO_MS * 2));
  a.poner('bio-media', f(3), hace(PLAZO_PUBLICO_MS * 2)); // retirada que no se pudo borrar
  a.poner('bio-media', f(4), hace(PLAZO_PUBLICO_MS / 2)); // copia de una publicación en curso
  a.poner('bio-borrador', f(1), hace(PLAZO_BORRADOR_MS * 2));
  a.poner('bio-borrador', f(5), hace(PLAZO_BORRADOR_MS * 2)); // pestaña cerrada a medias
  a.poner('bio-borrador', f(6), hace(PLAZO_BORRADOR_MS / 2));
  assert.deepEqual(await barrerBio(a.admin, AHORA), { borrados: 2, errores: 0 });
  assert.deepEqual(a.nombres('bio-media'), [f(2), f(4)]);
  assert.deepEqual(a.nombres('bio-borrador'), [f(1), f(6)]);
});

test('un borrado que falla se cuenta y sale en la pasada siguiente', async () => {
  const a = almacenFalso({ fila: null });
  a.poner('bio-media', f(1), hace(PLAZO_PUBLICO_MS * 2));
  a.fallos.borrar = true;
  assert.deepEqual(await barrerBio(a.admin, AHORA), { borrados: 0, errores: 1 });
  a.fallos.borrar = false;
  assert.deepEqual(await barrerBio(a.admin, AHORA), { borrados: 1, errores: 0 });
});

test('sin poder leer la página, o sin fecha, no se borra nada', async () => {
  const a = almacenFalso({ fila: null });
  a.poner('bio-media', f(1), hace(PLAZO_PUBLICO_MS * 2));
  a.fallos.leer = { code: '500', message: 'caída' };
  assert.equal((await barrerBio(a.admin, AHORA)).errores, 1);
  a.fallos.leer = undefined;
  a.poner('bio-media', f(2), null);
  await barrerBio(a.admin, AHORA);
  assert.deepEqual(a.nombres('bio-media'), [f(2)]);
});

test('al suprimir el estudio se va todo lo suyo, en los dos almacenes, y solo lo suyo', async () => {
  const a = almacenFalso({ fila: null });
  a.poner('bio-media', f(1), hace(0));
  a.poner('bio-borrador', f(2), hace(0));
  a.poner('bio-borrador', f(3), hace(0), 'studio-2');
  assert.equal(await borrarBioDelEstudio(a.admin, 'studio-1'), 2);
  assert.deepEqual(a.nombres('bio-media'), []);
  assert.deepEqual(a.nombres('bio-borrador', 'studio-2'), [f(3)]);
});

test('una copia recién publicada se respeta aunque Storage le deje la fecha del original', async () => {
  const a = almacenFalso({ fila: null });
  const nueva = `${idPublicacion(AHORA)}__${f(1)}`;
  const vieja = `${idPublicacion(AHORA - PLAZO_PUBLICO_MS * 2)}__${f(2)}`;
  a.poner('bio-media', nueva, hace(PLAZO_BORRADOR_MS * 10));
  a.poner('bio-media', vieja, hace(0));
  await barrerBio(a.admin, AHORA);
  assert.deepEqual(a.nombres('bio-media'), [nueva]);
});

// La purga de estudios ya corre en producción, donde la migración de Bio no está aplicada.
test('sin la tabla ni los almacenes de Bio, la purga sigue', async () => {
  for (const code of ['42P01', 'PGRST205']) {
    const a = almacenFalso({ fila: null });
    a.fallos.borrarFila = { code, message: 'relation "public.studio_bio" does not exist' };
    a.fallos.listar = 'Bucket not found';
    assert.equal(await borrarBioDelEstudio(a.admin, 'studio-1'), 0);
  }
});

test('con cualquier otro fallo, la purga se detiene', async () => {
  const tabla = almacenFalso({ fila: null });
  tabla.fallos.borrarFila = { code: '500', message: 'caída' };
  await assert.rejects(borrarBioDelEstudio(tabla.admin, 'studio-1'));
  const listado = almacenFalso({ fila: null });
  listado.fallos.listar = 'timeout';
  await assert.rejects(borrarBioDelEstudio(listado.admin, 'studio-1'));
  const borrado = almacenFalso({ fila: null });
  borrado.poner('bio-media', f(1), hace(0));
  borrado.fallos.borrar = true;
  await assert.rejects(borrarBioDelEstudio(borrado.admin, 'studio-1'));
});
