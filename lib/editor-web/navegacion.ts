export const PAGINAS = [
  { id: 'reservas', nombre: 'Página de reservas' },
  { id: 'widgets', nombre: 'Widgets de tu web' },
  { id: 'app', nombre: 'App de tus clientes' },
  // Solo se ofrece con su interruptor (`bio`).
  { id: 'bio', nombre: 'Tentare Bio' },
] as const;
export type PaginaEditor = (typeof PAGINAS)[number]['id'];
export const SECCIONES_APP = ['estilo', 'color', 'letra', 'entrada', 'fotos', 'inicio', 'instalar', 'banner'] as const;
export type SeccionApp = (typeof SECCIONES_APP)[number];
export type OrigenEditor = 'app' | 'web';
export function paginaDe(valor: string | null): PaginaEditor {
  return PAGINAS.find(p => p.id === valor)?.id ?? 'reservas';
}
export function seccionDe(valor: string | null): SeccionApp {
  return SECCIONES_APP.find(s => s === valor) ?? 'estilo';
}
export function origenDe(valor: string | null, pagina: PaginaEditor): OrigenEditor {
  return valor === 'app' || valor === 'web' ? valor : pagina === 'app' ? 'app' : 'web';
}
export function hrefEditor(pagina: PaginaEditor, seccion?: SeccionApp, origen: OrigenEditor = pagina === 'app' ? 'app' : 'web'): string {
  const q = new URLSearchParams({ pagina, volver: origen });
  if (pagina === 'app' && seccion) q.set('seccion', seccion);
  return `/configuracion/editor-web?${q}`;
}
export function destinoApariencia(paso: string | string[] | undefined): string {
  return hrefEditor('app', seccionDe(typeof paso === 'string' ? paso : null));
}
export const retornoEditor = (origen: OrigenEditor) => origen === 'app' ? '/configuracion?tab=marca' : '/configuracion?tab=web';

/** Enlaces internos que antes abrían un segundo editor. Nunca acepta otro origen. */
export function enlaceDelEditor(href: string, origen: string): { pagina: PaginaEditor; seccion?: SeccionApp } | null {
  let url: URL;
  try { url = new URL(href, origen); } catch { return null; }
  if (url.origin !== origen) return null;
  if (url.pathname === '/configuracion/editor-web') return { pagina: paginaDe(url.searchParams.get('pagina')), seccion: seccionDe(url.searchParams.get('seccion')) };
  if (url.pathname === '/configuracion/apariencia' || url.pathname === '/configuracion/apariencia/editor') return { pagina: 'app', seccion: seccionDe(url.searchParams.get('paso')) };
  if (url.pathname === '/configuracion' && url.searchParams.get('abrir') === 'contenido-de-tu-app') return { pagina: 'app', seccion: 'inicio' };
  if (url.pathname === '/configuracion' && url.searchParams.get('abrir') === 'widgets' && !url.searchParams.has('vista')) return { pagina: 'widgets' };
  return null;
}

/**
 * El estado del historial sin las marcas internas de Next. Si viajan, `pushState`/`replaceState`
 * se toman por una llamada del propio Next y `useSearchParams` no se entera de la URL nueva;
 * Next las vuelve a poner él. Lo demás (la marca de «cambios sin guardar») se conserva.
 */
export function estadoSinNext(estado: unknown): Record<string, unknown> {
  const resto = { ...(estado as Record<string, unknown> | null) };
  delete resto.__NA;
  delete resto._N;
  delete resto.__PRIVATE_NEXTJS_INTERNALS_TREE;
  return resto;
}
