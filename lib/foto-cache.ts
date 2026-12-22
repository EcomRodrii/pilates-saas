// URLs firmadas de fotos, en memoria, para no pedir una nueva (ni parpadear a las
// iniciales) en cada cambio de pantalla. Puro y sin `@/` (foto-cache.test.ts).
//
// La identidad va en la clave: lo de una cuenta no se le enseña a la siguiente.
// Nada se persiste: se va al recargar.

/** Pasado este tiempo se sigue enseñando, pero se vuelve a firmar por detrás (permisos al día). */
export const FRESCA_MS = 10 * 60_000;
/** Margen antes de que caduque la firma: a partir de aquí no se enseña. */
const MARGEN_MS = 60_000;

/** `null` = el servidor dice que no (sin foto o sin permiso). `undefined` = no se pudo preguntar. */
export type Firma = { url: string; expiresIn: number } | null | undefined;

export const claveFoto = (persona: string, studioId: string, path: string) =>
  JSON.stringify([persona, studioId, path]);

export function crearCacheFotos(ahora: () => number = Date.now) {
  const datos = new Map<string, { url: string; pedida: number; caduca: number }>();
  const enVuelo = new Map<string, Promise<void>>();
  const oyentes = new Set<() => void>();
  let version = 0;
  const avisar = () => { for (const o of oyentes) o(); };

  return {
    suscribir(o: () => void) { oyentes.add(o); return () => { oyentes.delete(o); }; },
    /** Sube con cada vaciado: quien la mira sabe que tiene que volver a pedir. */
    version: () => version,
    url(clave: string): string | null {
      const e = datos.get(clave);
      return e && ahora() < e.caduca ? e.url : null;
    },
    /** Pide solo si hace falta, y una sola vez aunque lo pidan varios a la vez. */
    cargar(clave: string, firmar: () => Promise<Firma>): Promise<void> {
      const e = datos.get(clave);
      if (e && ahora() - e.pedida < FRESCA_MS && ahora() < e.caduca) return Promise.resolve();
      const ya = enVuelo.get(clave);
      if (ya) return ya;
      const alPedir = version;
      const pedida = ahora();
      const p = firmar().catch(() => undefined).then((f) => {
        // Se vació a media petición (salió, cambió la foto): esto ya no vale.
        if (alPedir !== version) return;
        enVuelo.delete(clave);
        if (f) datos.set(clave, { url: f.url, pedida, caduca: pedida + f.expiresIn * 1000 - MARGEN_MS });
        else if (f === null) datos.delete(clave);
        else return;
        avisar();
      });
      enVuelo.set(clave, p);
      return p;
    },
    /** Al cerrar sesión y al cambiar o quitar la foto. */
    olvidarTodo() {
      version++;
      datos.clear();
      enVuelo.clear();
      avisar();
    },
  };
}
