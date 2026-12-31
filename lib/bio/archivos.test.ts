import { test } from 'node:test';
import assert from 'node:assert/strict';
import { borrarBioDelEstudio, limpiarArchivosBio } from './archivos.ts';
import { carpetaBio } from './documento.ts';

const URL_BASE = 'https://x.supabase.co';
const base = carpetaBio(URL_BASE, 'studio-1');
const doc = (...fotos: string[]) => ({ bloques: [{ id: 'g', tipo: 'cuadricula', fotos: fotos.map((f) => base + f) }] });

function falso(fila: unknown, objetos: { name: string }[], fallos: { tabla?: { code: string; message: string }; borrar?: boolean } = {}) {
  const borrados: string[] = [];
  const carpetas: string[] = [];
  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: fila, error: null }) }) }),
      delete: () => ({ eq: async () => ({ error: fallos.tabla ?? null }) }),
    }),
    storage: { from: (bucket: string) => ({
      list: async (carpeta: string) => { assert.equal(bucket, 'bio-media'); carpetas.push(carpeta); return { data: objetos.map((o) => ({ ...o, id: o.name })), error: null }; },
      remove: async (rutas: string[]) => { if (fallos.borrar) return { error: { message: 'no' } }; borrados.push(...rutas); return { error: null }; },
    }) },
  };
  return { admin: admin as never, borrados, carpetas };
}

test('se borra lo que nadie cita, al momento; borrador y publicado no', async () => {
  const f = falso({ borrador: doc('borrador.jpg'), publicado: doc('publicada.jpg') },
    ['quitada.jpg', 'borrador.jpg', 'publicada.jpg'].map((name) => ({ name })));
  await limpiarArchivosBio(f.admin, 'studio-1', URL_BASE);
  assert.deepEqual(f.borrados, ['studio-1/quitada.jpg']);
});

test('si el borrado falla, el siguiente intento lo vuelve a ver', async () => {
  const mal = falso({ borrador: doc(), publicado: null }, [{ name: 'a.jpg' }], { borrar: true });
  await assert.rejects(limpiarArchivosBio(mal.admin, 'studio-1', URL_BASE));
  const bien = falso({ borrador: doc(), publicado: null }, [{ name: 'a.jpg' }]);
  await limpiarArchivosBio(bien.admin, 'studio-1', URL_BASE);
  assert.deepEqual(bien.borrados, ['studio-1/a.jpg']);
});

test('al suprimir el estudio se va todo lo de su carpeta y solo de ella', async () => {
  const f = falso(null, [{ name: 'a.jpg' }]);
  assert.equal(await borrarBioDelEstudio(f.admin, 'studio-1'), 1);
  assert.deepEqual(f.borrados, ['studio-1/a.jpg']);
  assert.deepEqual(f.carpetas, ['studio-1']);
});

test('sin la tabla todavía, la purga sigue; con otro fallo, se detiene', async () => {
  await borrarBioDelEstudio(falso(null, [], { tabla: { code: 'PGRST205', message: 'no existe' } }).admin, 'studio-1');
  await assert.rejects(borrarBioDelEstudio(falso(null, [], { tabla: { code: '500', message: 'caída' } }).admin, 'studio-1'));
  await assert.rejects(borrarBioDelEstudio(falso(null, [{ name: 'a.jpg' }], { borrar: true }).admin, 'studio-1'));
});
