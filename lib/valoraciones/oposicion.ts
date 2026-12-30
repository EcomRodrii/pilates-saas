// Quién ha pedido oponerse al uso de sus datos o limitarlo (arts. 18 y 21 RGPD): no se le pide valorar.
// Cuenta la solicitud pendiente (art. 18.1.d) y la atendida; la rechazada con motivo, no.
// `socios.excluir_de_perfilado` no entra: aquí no se perfila a nadie, se escribe a quien asistió.
type Admin = NonNullable<ReturnType<typeof import('@/lib/db/supabase-admin').getSupabaseAdmin>>;

export async function sociasOpuestas(admin: Admin, studioId: string, socioIds: string[]): Promise<Set<string>> {
  const opuestas = new Set<string>();
  for (let i = 0; i < socioIds.length; i += 100) {
    const { data, error } = await admin.from('solicitudes_derechos').select('socio_id')
      .eq('studio_id', studioId).in('tipo', ['oposicion', 'limitacion']).neq('estado', 'rechazada')
      .in('socio_id', socioIds.slice(i, i + 100));
    // Sin poder leerlo no se escribe a nadie: se lanza y se reintenta.
    if (error) throw new Error(error.message);
    for (const f of data ?? []) opuestas.add(f.socio_id as string);
  }
  return opuestas;
}
