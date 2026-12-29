import type { SupabaseClient } from '@supabase/supabase-js';
import { avisarAuditoria, registrarAuditoriaServidor } from '@/lib/auditoria/registrar-servidor';
import type { SesionAuditoria } from '@/lib/auditoria/entrada-servidor';
import { fallarWebhookEvent, marcarWebhookProcesado, reclamarOperacion } from '@/lib/webhook-idempotencia';
import { dejarPendienteUnaVez } from '@/lib/pos/dinero-devuelto-sin-apunte';

/** Anota en el libro del estudio un reembolso confirmado que la venta no puede reflejar. Nunca lanza. */
export async function anotarDevolucionPendiente(admin: SupabaseClient, p: {
  sesion: SesionAuditoria; ventaId: string; numero: unknown; socioId: string | null; importe: number; ids: readonly string[];
}): Promise<void> {
  const ids = [...p.ids].sort().join(',');
  await dejarPendienteUnaVez({
    clave: `pos-devol-revisar:${p.ventaId}:${ids}`,
    reclamar: async (clave) => (await reclamarOperacion(admin, clave, 'pos.devolucion.revisar', 600)).estado === 'reclamada',
    anotar: async () => {
      let escrito = true;
      await registrarAuditoriaServidor(admin, {
        sesion: p.sesion, tabla: 'ventas_pos', filaId: p.ventaId, operacion: 'UPDATE', socioId: p.socioId,
        antes: { reembolso_por_revisar: null }, despues: { reembolso_por_revisar: ids },
        contexto: {
          accion: 'DEVOLUCION_PENDIENTE_DE_REVISION', concepto: `Venta #${String(p.numero ?? '').padStart(6, '0')}`,
          importe: p.importe / 100,
        },
      }, (mensaje, extra) => { escrito = false; avisarAuditoria(mensaje, extra); });
      return escrito;
    },
    completar: (clave) => marcarWebhookProcesado(admin, clave),
    soltar: (clave) => fallarWebhookEvent(admin, clave),
  });
}
