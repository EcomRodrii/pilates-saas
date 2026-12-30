// Marca «valoración pedida» de una clase, a nombre de una tanda (el `nowISO` del barrido, que viaja en el evento o en
// el trabajo de la cola y no cambia al reintentar). Si el proceso muere entre marcar y avisar, el reintento de ESA
// tanda reconoce su marca y sigue; cualquier otra la encuentra ocupada.
type Admin = NonNullable<ReturnType<typeof import('@/lib/db/supabase-admin').getSupabaseAdmin>>;

export async function marcarClasePedida(admin: Admin, p: { studioId: string; sesionId: string; tanda: string }): Promise<boolean> {
  const { data, error } = await admin.from('sesiones')
    .update({ valoracion_pedida_en: p.tanda })
    .eq('id', p.sesionId).eq('studio_id', p.studioId).is('valoracion_pedida_en', null)
    .select('id');
  if (error) throw new Error(error.message);
  if (data && data.length > 0) return true;
  const { data: mia, error: errMia } = await admin.from('sesiones')
    .select('id').eq('id', p.sesionId).eq('studio_id', p.studioId).eq('valoracion_pedida_en', p.tanda);
  if (errMia) throw new Error(errMia.message);
  return !!mia && mia.length > 0;
}
