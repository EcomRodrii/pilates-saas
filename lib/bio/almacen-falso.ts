// Doble en memoria de la tabla `studio_bio` y de sus dos almacenes, para las pruebas de Bio.

import type { SupabaseClient } from '@supabase/supabase-js';

/** Un nombre de archivo válido y estable. */
export const f = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}.jpg`;

type Fila = Record<string, unknown> | null;
type Fallos = {
  listar?: string; borrar?: boolean; copiar?: boolean;
  leer?: { code: string; message: string }; escribir?: { code: string; message: string }; borrarFila?: { code: string; message: string };
};

export function almacenFalso(inicial: { fila: Fila }) {
  const estado = { fila: inicial.fila, escrito: [] as Record<string, unknown>[] };
  const fallos: Fallos = {};
  const objetos = new Map<string, string | null>(); // `bucket/estudio/nombre` → fecha
  const de = (bucket: string, studio: string) =>
    [...objetos.keys()].filter((k) => k.startsWith(`${bucket}/${studio}/`)).map((k) => k.slice(`${bucket}/${studio}/`.length)).sort();

  const escribir = (fila: Record<string, unknown>, vale: boolean) => {
    if (fallos.escribir) return { data: null, error: fallos.escribir };
    if (!vale) return { data: [], error: null };
    estado.fila = { ...estado.fila, ...fila };
    estado.escrito.push(fila);
    return { data: [{ actualizado_en: fila.actualizado_en }], error: null };
  };

  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: fallos.leer ? null : estado.fila, error: fallos.leer ?? null }) }) }),
      insert: (fila: Record<string, unknown>) => ({ select: async () => (estado.fila ? { data: null, error: { code: '23505', message: 'duplicada' } } : escribir(fila, true)) }),
      update: (fila: Record<string, unknown>) => ({ eq: (_: string, studio: string) => ({ eq: (__: string, v: string) => ({
        select: async () => escribir({ studio_id: studio, ...fila }, v === estado.fila?.actualizado_en),
      }) }) }),
      delete: () => ({ eq: async () => ({ error: fallos.borrarFila ?? null }) }),
    }),
    storage: { from: (bucket: string) => ({
      list: async (carpeta: string) => {
        if (fallos.listar) return { data: null, error: { message: fallos.listar } };
        if (!carpeta) {
          const estudios = [...new Set([...objetos.keys()].filter((k) => k.startsWith(`${bucket}/`)).map((k) => k.split('/')[1]!))];
          return { data: estudios.map((name) => ({ name, id: null })), error: null };
        }
        return { data: de(bucket, carpeta).map((name) => ({ name, id: name, created_at: objetos.get(`${bucket}/${carpeta}/${name}`) })), error: null };
      },
      remove: async (rutas: string[]) => {
        if (fallos.borrar) return { error: { message: 'no' } };
        rutas.forEach((r) => objetos.delete(`${bucket}/${r}`));
        return { error: null };
      },
      copy: async (desde: string, hasta: string, o: { destinationBucket: string }) => {
        if (fallos.copiar || !objetos.has(`${bucket}/${desde}`)) return { error: { message: 'no se ha podido copiar' } };
        objetos.set(`${o.destinationBucket}/${hasta}`, new Date().toISOString());
        return { error: null };
      },
      createSignedUrls: async (rutas: string[]) => ({ data: rutas.map((r) => ({ signedUrl: `https://firmada/${bucket}/${r}` })), error: null }),
    }) },
  };

  return {
    admin: admin as unknown as SupabaseClient,
    estado,
    fallos,
    poner: (bucket: string, nombre: string, fecha: string | null = new Date().toISOString(), studio = 'studio-1') => {
      objetos.set(`${bucket}/${studio}/${nombre}`, fecha);
    },
    nombres: (bucket: string, studio = 'studio-1') => de(bucket, studio),
  };
}
