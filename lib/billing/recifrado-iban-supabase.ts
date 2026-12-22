import type { SupabaseClient } from '@supabase/supabase-js';
import type { AlmacenIban, FilaIban, RegistroRecifrado, TablaIban } from './recifrado-iban.ts';

// Almacén REAL del recifrado (service_role). La escritura pasa por `iban_cambiar_cifrado` (compare-and-set en la base
// de datos; no cuenta como cambio de datos del mandato: no invalida su evidencia). No imprime ni guarda IBAN.
const COLUMNAS: Record<TablaIban, { valor: string; studio: string }> = {
  mandatos_sepa: { valor: 'iban', studio: 'studio_id' },
  studios: { valor: 'sepa_iban', studio: 'id' },
};

export function almacenSupabase(admin: SupabaseClient): AlmacenIban {
  return {
    async listar(tabla, despuesDe, limite) {
      const c = COLUMNAS[tabla];
      let q = admin.from(tabla).select(`id, ${c.studio}, ${c.valor}`).not(c.valor, 'is', null).order('id').limit(limite);
      if (despuesDe !== null) q = q.gt('id', despuesDe);
      const { data, error } = await q;
      if (error) throw new Error(`recifrado: no se puede listar ${tabla}: ${error.message}`);
      return ((data ?? []) as unknown as Record<string, string>[]).map((r): FilaIban => ({ tabla, id: r.id!, studioId: r[c.studio]!, valor: r[c.valor]! }));
    },
    async actualizar(fila, nuevo, ultimos4) {
      const { data, error } = await admin.rpc('iban_cambiar_cifrado', { p_tabla: fila.tabla, p_id: fila.id, p_esperado: fila.valor, p_nuevo: nuevo, p_ultimos4: ultimos4 });
      if (error) throw new Error(`recifrado: ${error.message}`);
      return data === 'OK' ? 'OK' : 'CONFLICTO';
    },
    async restaurar(fila, nuevo) {
      const { data, error } = await admin.rpc('iban_cambiar_cifrado', { p_tabla: fila.tabla, p_id: fila.id, p_esperado: nuevo, p_nuevo: fila.valor, p_ultimos4: null });
      return !error && data === 'OK';
    },
    async releer(tabla, id) {
      const c = COLUMNAS[tabla];
      const { data, error } = await admin.from(tabla).select(c.valor).eq('id', id).maybeSingle();
      if (error) throw new Error(`recifrado: ${error.message}`);
      return (data as unknown as Record<string, string | null> | null)?.[c.valor] ?? null;
    },
    async auditar(r: RegistroRecifrado) {
      const { error } = await admin.from('iban_recifrado_auditoria').insert({
        ejecucion_id: r.ejecucionId, modo: r.modo, tabla: r.tabla, registro_id: r.registroId, studio_id: r.studioId,
        resultado: r.resultado, clave_origen: r.claveOrigen, clave_destino: r.claveDestino, detalle: r.detalle ?? null,
      });
      if (error) throw new Error(`recifrado: no se pudo auditar (se detiene): ${error.message}`);
    },
  };
}
