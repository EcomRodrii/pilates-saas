// Selección de destinatarias de una campaña y envío a UNA destinataria (cuerpos de los steps
// `seleccion-destinatarias-ids` y `envio-<i>-<socio>` de lib/inngest/campanas.ts), con las dependencias
// inyectadas para probar reanudación, consentimiento y ausencia de duplicados sin Supabase ni proveedores.
import type { EnvioCampana } from '@/lib/marketing/campana-envios';

export interface SocioCampana { id: string; email: string | null; telefono?: string | null }

export interface DepsSeleccion<S extends SocioCampana> {
  /** Socias que corresponden al segmento (ya calculado con los datos del estudio). */
  base: readonly S[];
  /** Lee los consentimientos vigentes {socioId → texto}; lanza si falla. */
  leerConsentimientos: () => Promise<Map<string, string>>;
  /** Socias que YA constan como ENVIADO en esta campaña (reanudación): su rastro no se degrada a OMITIDO. */
  yaEnviadas: () => Promise<Set<string>>;
  /** Emails (normalizados) con buzón roto, solo EMAIL. */
  emailsRotos: (porCanal: readonly S[]) => Promise<Set<string>>;
  normalizar: (email: string) => string;
  filtrarConsentimiento: (socias: readonly S[], consentimientos: Map<string, string>) => S[];
  anotar: (filas: EnvioCampana[]) => Promise<{ ok: true } | { ok: false; error: string }>;
  avisarFalloAnotar: (error: string) => void;
}

export async function seleccionarDestinatariasCampana<S extends SocioCampana>(
  p: { campanaId: string; studioId: string; tipo: 'EMAIL' | 'WHATSAPP' },
  d: DepsSeleccion<S>,
): Promise<{ destinatariasIds: string[] }> {
  const canal = p.tipo === 'EMAIL' ? 'EMAIL' : 'WHATSAPP';
  const porCanal = p.tipo === 'EMAIL'
    ? d.base.filter(s => s.email && s.email.includes('@'))
    : d.base.filter(s => s.telefono && s.telefono.trim());
  const consentimientos = await d.leerConsentimientos();
  const rotos = p.tipo === 'EMAIL' ? await d.emailsRotos(porCanal) : new Set<string>();
  const sinRotos = p.tipo === 'EMAIL' ? porCanal.filter(s => !rotos.has(d.normalizar(s.email as string))) : porCanal;
  const destinatarias = d.filtrarConsentimiento(sinRotos, consentimientos);
  const ids = new Set(destinatarias.map(x => x.id));
  const omitidas: EnvioCampana[] = [];
  const enviadas = await d.yaEnviadas();
  for (const socio of porCanal) {
    // Reanudación: una socia ya ENVIADA que ahora no pasa el filtro (baja posterior) conserva su rastro y su provider_id.
    if (ids.has(socio.id) || enviadas.has(socio.id)) continue;
    const roto = p.tipo === 'EMAIL' && rotos.has(d.normalizar(socio.email as string));
    omitidas.push({
      campanaId: p.campanaId, studioId: p.studioId, socioId: socio.id, canal, estado: 'OMITIDO',
      detalle: roto ? 'Correo marcado como roto (rebote, queja o baja del proveedor)' : 'Sin consentimiento de marketing vigente',
    });
  }
  if (omitidas.length) {
    const r = await d.anotar(omitidas);
    if (!r.ok) d.avisarFalloAnotar(r.error);
  }
  return { destinatariasIds: destinatarias.map(x => x.id) };
}

export interface FichaDestinataria { nombre: string | null; email: string | null; telefono: string | null; consentimientoTexto?: string | null }
export interface ResultadoProveedor { ok: boolean; error?: string; providerId?: string; meta?: boolean }

export interface DepsEnvio {
  /** Rastro previo de esta destinataria en la campaña; lanza si la lectura falla. */
  leerPrevio: () => Promise<{ estado: string } | null>;
  /** Ficha no borrada del estudio; `null` si no existe; lanza si la lectura falla. */
  leerFicha: () => Promise<FichaDestinataria | null>;
  anotar: (fila: EnvioCampana) => Promise<{ ok: true } | { ok: false; error: string }>;
  avisarFalloAnotar: (error: string) => void;
  enviar: (socio: { id: string; nombre: string; email: string | null; telefono: string }) => Promise<ResultadoProveedor>;
  /** ¿El texto de consentimiento que consta AHORA en la ficha sigue siendo el vigente? */
  consentimientoVigente: (texto: string | null | undefined) => boolean;
  limpiarTexto: (t: string) => string;
}

export async function enviarUnaDestinataria(
  p: { campanaId: string; studioId: string; socioId: string; canal: 'EMAIL' | 'WHATSAPP' },
  d: DepsEnvio,
): Promise<{ ok: boolean; error?: string; meta?: boolean; omitida?: boolean }> {
  const previo = await d.leerPrevio();
  if (previo?.estado === 'ENVIADO') return { ok: true };
  const fila = await d.leerFicha();
  if (!fila) {
    await d.anotar({ campanaId: p.campanaId, studioId: p.studioId, socioId: p.socioId, canal: p.canal, estado: 'OMITIDO', detalle: 'La ficha de la socia ya no existe o está borrada' });
    return { ok: false, omitida: true };
  }
  // El consentimiento puede haberse retirado (baja) o cambiado entre la selección y este envío: se vuelve a comprobar
  // con el valor de AHORA, no con el de la selección.
  if (!d.consentimientoVigente(fila.consentimientoTexto)) {
    await d.anotar({ campanaId: p.campanaId, studioId: p.studioId, socioId: p.socioId, canal: p.canal, estado: 'OMITIDO', detalle: 'Sin consentimiento de marketing vigente (retirado o cambiado antes del envío)' });
    return { ok: false, omitida: true };
  }
  // El teléfono se revalida como en la selección: sin él no se llama a Meta (quedaría FALLIDO por una causa que ya se conoce).
  if (p.canal === 'WHATSAPP' && !fila.telefono?.trim()) {
    await d.anotar({ campanaId: p.campanaId, studioId: p.studioId, socioId: p.socioId, canal: p.canal, estado: 'OMITIDO', detalle: 'La ficha de la socia ya no tiene teléfono' });
    return { ok: false, omitida: true };
  }
  const res = await d.enviar({ id: p.socioId, nombre: fila.nombre ?? '', email: fila.email ?? null, telefono: fila.telefono ?? '' });
  // Rastro por destinataria sin lanzar: si el proveedor ya aceptó, un error al anotar NO debe reintentar el paso.
  const anotado = await d.anotar({
    campanaId: p.campanaId, studioId: p.studioId, socioId: p.socioId, canal: p.canal,
    estado: res.ok ? 'ENVIADO' : 'FALLIDO', providerId: res.providerId ?? null, detalle: res.ok ? null : (res.error ?? null),
  });
  if (!anotado.ok) d.avisarFalloAnotar(anotado.error);
  return { ok: res.ok, error: res.meta && res.error ? d.limpiarTexto(res.error) : undefined, meta: res.meta };
}
