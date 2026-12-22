import { bundleIdDeLaApp } from '@/lib/nativo/puente';
import { esAppDeEstudio, tipoDeApp, type AppDeEstudio } from '@/lib/app-nativa/app-estudio';

/**
 * ¿Es esta la app de un estudio? `null` = no (la web o la app «Tentare»); `'error'` = no
 * hemos podido comprobarlo; `'no-disponible'` = es la app de un estudio pero no está activa
 * (desactivada desde /interno). En los dos últimos NO se cae al selector de «Tentare»: una
 * app con el nombre de un estudio que enseña el logo de otro producto y un buscador con otros
 * estudios es peor que decir que no hay conexión o que no está disponible.
 */
export type ConsultaApp = AppDeEstudio | null | 'error' | 'no-disponible';

export async function consultarAppDeEstudio(): Promise<ConsultaApp> {
  const bundle = await bundleIdDeLaApp();
  if (tipoDeApp(bundle) !== 'estudio') return null;
  try {
    const res = await fetch(`/api/public/app/app-estudio?bundle=${encodeURIComponent(bundle as string)}`, { cache: 'no-store' });
    if (res.status === 404) return 'no-disponible';
    const datos = await res.json().catch(() => null);
    return res.ok && esAppDeEstudio(datos) ? datos : 'error';
  } catch {
    return 'error';
  }
}
