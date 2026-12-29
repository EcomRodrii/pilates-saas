import { resolverApariencia, type AparienciaApp } from '../student/apariencia.ts';
import type { ThemeConfig } from '../theme-schema.ts';
import { mismoBanner, type BannerApp } from '../banner-app.ts';
import { aparienciaAplicada } from '../theme-publicar-campos.ts';

export interface Borrador { primary: string; secondary: string; app: AparienciaApp; banner: BannerApp | null }

export function borradorDe(t: ThemeConfig): Borrador {
  return { primary: t.primary, secondary: t.secondary, app: resolverApariencia(t.appAlumna), banner: t.appBanner ?? null };
}

export const mismaApp = (a: AparienciaApp, b: AparienciaApp) =>
  a.estilo === b.estilo && a.tipografia === b.tipografia && a.marca === b.marca && a.boton === b.boton && a.encuadre === b.encuadre && a.acento === b.acento && a.botonColor === b.botonColor && a.botonContraste === b.botonContraste && a.acentoContraste === b.acentoContraste;

/** Únicamente los campos de App que el usuario ha cambiado. */
export function camposApp(publicado: ThemeConfig, b: Borrador) {
  const inicial = borradorDe(publicado);
  return {
    ...(b.primary !== publicado.primary ? { primary: b.primary } : {}),
    ...(b.secondary !== publicado.secondary ? { secondary: b.secondary } : {}),
    ...(!mismaApp(b.app, inicial.app) || !aparienciaAplicada(publicado) ? { appAlumna: b.app } : {}),
    ...(b.banner && !mismoBanner(b.banner, inicial.banner) ? { appBanner: b.banner } : {}),
  };
}
