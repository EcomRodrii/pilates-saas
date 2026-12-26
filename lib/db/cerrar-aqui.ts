// «Cerrar sesión» en este dispositivo no espera al servidor, tampoco con la sesión caducada.
//
// auth-js la quita del navegador al final: antes espera a `/logout` y, si el token ha caducado, a renovarlo. Con la red
// congelada, quien había salido seguía dentro (más de 20 s, o 40 con el token caducado; sin red, ni eso: se rendía y la
// dejaba puesta), y lo que llegaba tarde se encontraba ya con la sesión de la persona siguiente.
//
// Aquí el orden es el contrario: se lee la sesión, se quita en el acto y al servidor se le avisa aparte, con lo leído. Nada
// de lo que quede en marcha vuelve a mirar el almacén, así que no puede tocar la sesión de quien entre después. Lo que
// auth-js tuviera a medias lo descarta él: compara el almacén antes de guardar.
//
// Sin red el servidor no se entera, como siempre; pero en este dispositivo ya no queda con qué entrar.
//
// Solo `scope: 'local'`. Cerrar las de los demás dispositivos sí tiene que saber si ha funcionado.
//
// ⚠️ `_removeSession` no es público: es lo único que quita la sesión Y avisa a la pantalla y a las otras pestañas sin
// pasar por la red. Si una versión de auth-js lo quita, esto se aparta (cierra como antes) y cerrar-aqui.test.ts falla.
//
// Sin `@/`: así lo prueba `node --test`.

import type { AuthClient } from '@supabase/auth-js';

/** `AuthClient` se exporta como valor, no como tipo. */
type Cliente = InstanceType<typeof AuthClient>;

interface PorDentro {
  url: string;
  headers: Record<string, string>;
  fetch: typeof fetch;
  storageKey: string;
  storage: { getItem(clave: string): string | null | Promise<string | null> };
  _removeSession?: () => Promise<void>;
}
interface Guardada { access_token?: string; refresh_token?: string; expires_at?: number }

/** Lo que se retiene a quien sale, ya sin sesión, para que la renovación previa al aviso no se corte al cambiar de página. */
const ESPERA_MS = 2000;

async function guardada(c: PorDentro): Promise<Guardada | null> {
  try { return JSON.parse(await c.storage.getItem(c.storageKey) ?? 'null') as Guardada | null; } catch { return null; }
}

/** Con el token caducado el servidor no acepta el cierre: se renueva solo para poder cerrarla, y no se guarda en ningún sitio. */
async function avisarAlServidor(c: PorDentro, sesion: Guardada | null): Promise<void> {
  try {
    let token = sesion?.access_token;
    if (token && sesion?.expires_at && sesion.expires_at * 1000 <= Date.now()) {
      const r = await c.fetch(`${c.url}/token?grant_type=refresh_token`, {
        method: 'POST', headers: { ...c.headers, 'Content-Type': 'application/json;charset=UTF-8' },
        body: JSON.stringify({ refresh_token: sesion.refresh_token }), keepalive: true,
      });
      token = r.ok ? (await r.json() as Guardada).access_token : undefined;
    }
    if (!token) return;
    // `keepalive`: casi todas las salidas cambian de página enseguida. Su respuesta no cambia nada aquí.
    void c.fetch(`${c.url}/logout?scope=local`, { method: 'POST', headers: { ...c.headers, Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
  } catch { /* sin red */ }
}

/** Cambia el `signOut({ scope: 'local' })` de este cliente. Devuelve el mismo. */
export function cerrarAqui<T extends Cliente>(auth: T, esperaMs = ESPERA_MS): T {
  const c = auth as unknown as PorDentro;
  const deLaLibreria = auth.signOut.bind(auth);
  auth.signOut = async (opciones) => {
    if (opciones?.scope !== 'local' || typeof c._removeSession !== 'function') return deLaLibreria(opciones);
    const sesion = await guardada(c);
    const quitada = c._removeSession();
    let plazo: ReturnType<typeof setTimeout> | undefined;
    // Con plazo también para `quitada`: ya no está en el navegador, pero espera a cada pantalla que escucha.
    await Promise.race([Promise.all([quitada, avisarAlServidor(c, sesion)]), new Promise<void>((ok) => { plazo = setTimeout(ok, esperaMs); })])
      .finally(() => clearTimeout(plazo));
    return { error: null };
  };
  return auth;
}
