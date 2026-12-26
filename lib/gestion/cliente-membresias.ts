'use client';

// Las tarifas del estudio en Tentare Manager: leerlas y ponerlas o quitarlas de la venta.

import { supabase } from '@/lib/db/supabase';
import { mensajeDeFalloAlGuardar } from '@/lib/errores';
import { arrancarEnOtraSede, comprobar, guardarEnLaBase, post, type SesionGestion } from '@/lib/gestion/cliente';
import type { MembresiaGestion } from '@/lib/gestion/membresias-reglas';
import { uid } from '@/lib/utils';

export async function leerMembresias(s: SesionGestion): Promise<MembresiaGestion[]> {
  const res = await post('/api/gestion/membresias', {});
  comprobar(res, 'gestion/membresias');
  const d = await res.json() as { studioId: string; membresias: MembresiaGestion[] };
  // La sede activa es de la persona, no del móvil: si la cambió en el ordenador, estas ya son de la otra.
  if (d.studioId !== s.studioId) return arrancarEnOtraSede();
  return d.membresias;
}

/**
 * Con la sesión de quien lo pulsa: la base solo deja a quien mueve dinero (la propietaria y recepción). ⚠️ Si no deja, no
 * da error: devuelve cero filas, y por eso se cuentan.
 */
export async function ponerALaVenta(s: SesionGestion, m: Pick<MembresiaGestion, 'id' | 'nombre'>, activo: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await guardarEnLaBase(async () => {
    const { data, error } = await supabase.from('planes_tarifa').update({ activo }).eq('id', m.id).eq('studio_id', s.studioId)
      // Una archivada en el ordenador ya no sale en ninguna lista: no se puede volver a vender desde una que se quedó atrás.
      .is('archivado_en', null).select('id');
    if (error) return { ok: false, error };
    return data.length ? { ok: true } : { ok: false, error: { message: 'No se ha guardado: esa tarifa ya no está o tu usuario no puede cambiarla.' } };
  });
  if (!r.ok) return { ok: false, error: mensajeDeFalloAlGuardar(r.error) };
  // La actividad del estudio, como en el panel. Si falla, lo importante ya está guardado.
  void supabase.from('actividad_reciente').insert({
    id: `act-${uid()}`, studio_id: s.studioId, tipo: 'PLAN_EDITADO', creado_en: new Date().toISOString(), actor_nombre: s.nombre || null,
    socio_id: null, enlace: null,
    texto: `${s.nombre || 'Alguien'} ${activo ? 'puso a la venta' : 'quitó de la venta'} "${m.nombre}"`,
  }).then(undefined, () => undefined);
  return { ok: true };
}
