/** El «no existe ese fichero» de Supabase Storage al firmar una URL (no un fallo del almacén ni de permisos). */
export function esFotoQueNoEsta(error: { message?: string; statusCode?: string | number }): boolean {
  return String(error.statusCode) === '404' || /object not found/i.test(error.message ?? '');
}
