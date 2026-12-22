'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { authHeader, portalAuthHeader } from '@/lib/api-client';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { personaEnElDispositivo } from '@/lib/student/persona-dispositivo';
import { claveFoto, crearCacheFotos, type Firma } from '@/lib/foto-cache';

// RLS-1: Helpers para obtener URLs firmadas de fotos de personas.
//
// ⚠️ SEC-01 (auditoría 23-sep): esto llevaba desde su creación sin mandar
// NINGUNA cabecera `Authorization` — un `fetch` a pelo contra una ruta que
// exige `verificarUsuarioSupabase` (lee el bearer token). Habría devuelto
// 401 SIEMPRE, para cualquier llamador; por eso nunca tuvo consumidores: el
// primer sitio que lo intentara habría visto la foto fallar y habría vuelto
// a las iniciales sin más pista. El repo separa a propósito la sesión de
// STAFF (`authHeader`, lib/api-client.ts) de la de la SOCIA en el portal
// (`portalAuthHeader`) — nunca se mezclan (ver el comentario de
// `lib/db/supabase.ts` sobre el hallazgo #9) — así que quien llama tiene que
// decir de cuál de las dos es.
export type AmbitoFoto = 'staff' | 'portal';

/** Pide la URL firmada (1 hora). `null` = sin foto o sin permiso; `undefined` = no se pudo preguntar. */
async function firmarFoto(fotoPath: string, studioId: string, ambito: AmbitoFoto): Promise<Firma> {
  try {
    const headers = await (ambito === 'portal' ? portalAuthHeader() : authHeader());
    const res = await fetch(
      `/api/foto/signed-url?path=${encodeURIComponent(fotoPath)}&studioId=${encodeURIComponent(studioId)}`,
      { headers },
    );
    if (!res.ok) return [401, 403, 404].includes(res.status) ? null : undefined;
    return (await res.json()) as { url: string; expiresIn: number };
  } catch {
    return undefined;
  }
}

export async function obtenerUrlFoto(
  fotoPath: string | null,
  studioId: string,
  ambito: AmbitoFoto,
): Promise<string | null> {
  if (!fotoPath) return null;
  return (await firmarFoto(fotoPath, studioId, ambito))?.url ?? null;
}

/**
 * La foto de la alumna en la app, sin parpadeos: la URL firmada se guarda en
 * memoria (lib/foto-cache.ts) y la imagen se descarga antes de enseñarla.
 */
export function useFotoUrl(fotoPath: string | null, studioId: string, ambito: 'portal') {
  const persona = fotoPath ? personaEnElDispositivo() : null;
  const clave = fotoPath && persona ? claveFoto(persona, studioId, fotoPath) : null;
  const url = useSyncExternalStore(fotos.suscribir, () => (clave ? fotos.url(clave) : null), () => null);
  const version = useSyncExternalStore(fotos.suscribir, fotos.version, () => 0);

  useEffect(() => {
    if (!clave || !fotoPath) return;
    escucharSalida();
    void fotos.cargar(clave, async () => {
      const firma = await firmarFoto(fotoPath, studioId, ambito);
      if (firma) await precargar(firma.url);
      return firma;
    });
    // `url` entra para que una firma caducada (pasa a null) se vuelva a pedir sin cambiar de pantalla.
  }, [clave, version, url, fotoPath, studioId, ambito]);

  return { url };
}

const fotos = crearCacheFotos();

/** Tras subir o quitar la foto: la ruta es la misma, así que lo guardado ya no vale. */
export const olvidarFotos = () => fotos.olvidarTodo();

let escuchando = false;
function escucharSalida() {
  if (escuchando) return;
  escuchando = true;
  supabasePortal.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT') fotos.olvidarTodo(); });
}

/** Descargada y decodificada antes de pintarla: sin el hueco vacío entre las iniciales y la foto. */
async function precargar(url: string): Promise<void> {
  if (typeof Image === 'undefined') return;
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => undefined);
}
