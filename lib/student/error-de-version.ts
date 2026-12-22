// Tras publicar una versión, la app que estaba abierta pide trozos de la anterior y falla al cargarlos. Puro, sin `@/`.

const SENALES = /ChunkLoadError|Loading (CSS )?chunk .* failed|Failed to load chunk|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i;

export function esErrorDeVersion(error: { name?: string; message?: string } | null | undefined): boolean {
  return !!error && SENALES.test(`${error.name ?? ''} ${error.message ?? ''}`);
}

/** Recargar sola, como mucho una vez por minuto: si la recarga no lo arregla, se enseña la pantalla. */
export function tocaRecargar(ultima: string | null, ahoraMs: number): boolean {
  const t = Number(ultima);
  return !(t > 0 && ahoraMs - t < 60_000);
}
