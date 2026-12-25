// Tiempo real de mentira (protocolo de Supabase Realtime 2.0.0): contesta a las suscripciones y deja
// mandar el aviso de un alta cuando la prueba quiera, para reproducir carreras entre el aviso y la
// respuesta de una petición. Se engancha con `page.routeWebSocket`.

interface Canal { joinRef: string; cambios: { id: number; table?: string }[] }

export function realtimeFalso(enviar: (texto: string) => void) {
  const canales = new Map<string, Canal>();
  return {
    recibir(texto: string): void {
      const [joinRef, ref, tema, evento, carga] = JSON.parse(texto) as [string, string, string, string, { config?: { postgres_changes?: { table?: string }[] } }];
      const cambios = (carga?.config?.postgres_changes ?? []).map((c, i) => ({ ...c, id: i + 1 }));
      if (evento === 'phx_join') canales.set(tema, { joinRef, cambios });
      const respuesta = evento === 'phx_join' ? { postgres_changes: cambios } : {};
      enviar(JSON.stringify([joinRef, ref, tema, 'phx_reply', { status: 'ok', response: respuesta }]));
    },
    /** `false` si todavía nadie escucha esa tabla. */
    avisarAlta(tabla: string, fila: Record<string, unknown>): boolean {
      for (const [tema, canal] of canales) {
        const ids = canal.cambios.filter(c => c.table === tabla).map(c => c.id);
        if (ids.length === 0) continue;
        enviar(JSON.stringify([canal.joinRef, null, tema, 'postgres_changes', {
          ids,
          data: {
            type: 'INSERT', schema: 'public', table: tabla, commit_timestamp: new Date().toISOString(),
            columns: Object.keys(fila).map(name => ({ name, type: 'text' })), record: fila, errors: null,
          },
        }]));
        return true;
      }
      return false;
    },
    escucha(tabla: string): boolean {
      return [...canales.values()].some(c => c.cambios.some(x => x.table === tabla));
    },
  };
}
