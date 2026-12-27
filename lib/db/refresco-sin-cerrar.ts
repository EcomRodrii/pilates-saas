// auth-js borra la sesión guardada ante cualquier fallo de renovación que no sea de red o 5xx: un 429 o un 408 al
// desbloquear el móvil con el acceso ya caducado echaba a la alumna. Aquí esos dos, y solo al renovar, pasan por 503
// (reintentable). Un rechazo de verdad (400/401/403: revocada, token gastado) sigue cerrando.
export async function fetchSinCerrarPorLimite(entrada: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(entrada, init);
  if ((res.status === 429 || res.status === 408) && String(entrada instanceof Request ? entrada.url : entrada).includes('grant_type=refresh_token')) {
    return new Response(res.body, { status: 503, headers: res.headers });
  }
  return res;
}
