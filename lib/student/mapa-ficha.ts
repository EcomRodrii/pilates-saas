/** El estudio tal como lo pide `MapaEstudios`, o nada si no se puede pintar mapa (sin token o sin dirección). */
export function estudioParaMapa(
  token: string, e: { slug: string; nombre: string; direccion: string; ciudad: string },
): { slug: string; nombre: string; color: null; direccion: string; ciudad: string | null }[] {
  const direccion = e.direccion.trim();
  if (!token || !direccion) return [];
  return [{ slug: e.slug, nombre: e.nombre, color: null, direccion, ciudad: e.ciudad.trim() || null }];
}
