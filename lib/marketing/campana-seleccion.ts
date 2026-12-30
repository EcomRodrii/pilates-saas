// Selección de destinatarias de una campaña y envío a UNA destinataria (cuerpos de los steps
// `seleccion-destinatarias-ids` y `envio-<i>-<socio>` de lib/inngest/campanas.ts), con las dependencias
// inyectadas para probar reanudación, consentimiento y ausencia de duplicados sin Supabase ni proveedores.
import type { EnvioCampana } from '@/lib/marketing/campana-envios';
import type { ClaseFallo } from '@/lib/marketing/clasificar-fallo';
import type { ResultadoEnvioReservado, ResultadoReserva } from '@/lib/marketing/campana-reserva';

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

export interface FichaDestinataria { nombre: string | null; email: string | null; telefono: string | null; consentimientoTexto?: string | null; /** Se opuso al perfilado y esta campaña elige por comportamiento. */ opuesta?: boolean }
export interface ResultadoProveedor { ok: boolean; error?: string; providerId?: string; meta?: boolean; clase?: ClaseFallo }

export interface DepsEnvio {
  /** Rastro previo de esta destinataria en la campaña; lanza si la lectura falla. */
  leerPrevio: () => Promise<{ estado: string; canal?: string | null } | null>;
  /** Ficha no borrada del estudio; `null` si no existe; lanza si la lectura falla. */
  leerFicha: () => Promise<FichaDestinataria | null>;
  /** Reserva atómica (RPC): solo quien recibe RESERVADO puede llamar al proveedor. Lanza si falla. */
  reservar: () => Promise<ResultadoReserva>;
  /** Anota el resultado con el token de la reserva. No lanza. */
  registrar: (r: ResultadoEnvioReservado) => Promise<{ ok: true; aplicado: boolean } | { ok: false; error: string }>;
  /** Anota una omitida (no se intentó). No lanza. */
  anotarOmitida: (detalle: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  avisarFalloAnotar: (error: string) => void;
  enviar: (socio: { id: string; nombre: string; email: string | null; telefono: string }) => Promise<ResultadoProveedor>;
  /** ¿El texto de consentimiento que consta AHORA en la ficha sigue siendo el vigente? */
  consentimientoVigente: (texto: string | null | undefined) => boolean;
  limpiarTexto: (t: string) => string;
}

/** `limpiarTexto` no cubre `+34600000001` ni `34600000001`: se enmascara además cualquier secuencia que parezca un teléfono. */
const enmascarar = (limpiar: (t: string) => string, t: string) => limpiar(t).replace(/\+?\d[\d\s().-]{7,}\d/g, '***');

export interface ResultadoEnvioDestinataria {
  ok: boolean;
  error?: string;
  meta?: boolean;
  /** No se intentó (ficha borrada, sin consentimiento vigente, sin teléfono). */
  omitida?: boolean;
  /** No se sabe si salió, o lo está enviando otra ejecución: no se reenvía. */
  incierta?: boolean;
  /** El proveedor no lo aceptó y puede reintentarse (otra ronda del bucle, hasta el tope de intentos). */
  reintentable?: boolean;
}

export async function enviarUnaDestinataria(
  p: { campanaId: string; studioId: string; socioId: string; canal: 'EMAIL' | 'WHATSAPP' },
  d: DepsEnvio,
): Promise<ResultadoEnvioDestinataria> {
  // Camino rápido: ya enviada (reanudación, o paso con otro índice tras un despliegue).
  const previo = await d.leerPrevio();
  if (previo?.estado === 'ENVIADO') return { ok: true };
  // La campaña cambió de canal (EMAIL ↔ WHATSAPP) después de intentarse: las reglas de retoma de la reserva dependen del
  // canal guardado en la fila (Resend deduplica, Meta no), así que con otro canal NO se reserva ni se envía. Se pierde
  // ese mensaje, nunca se duplica.
  if (previo?.canal && previo.canal !== p.canal) return { ok: false, incierta: true };

  const fila = await d.leerFicha();
  const omitir = async (detalle: string): Promise<ResultadoEnvioDestinataria> => {
    const r = await d.anotarOmitida(detalle);
    if (!r.ok) d.avisarFalloAnotar(r.error);
    return { ok: false, omitida: true };
  };
  if (!fila) return omitir('La ficha de la socia ya no existe o está borrada');
  if (fila.opuesta) return omitir('Se ha opuesto al perfilado y esta campaña elige por comportamiento');
  // El consentimiento puede haberse retirado (baja) o cambiado entre la selección y este envío: se vuelve a comprobar
  // con el valor de AHORA, no con el de la selección.
  if (!d.consentimientoVigente(fila.consentimientoTexto)) {
    return omitir('Sin consentimiento de marketing vigente (retirado o cambiado antes del envío)');
  }
  // El teléfono se revalida como en la selección: sin él no se llama a Meta.
  if (p.canal === 'WHATSAPP' && !fila.telefono?.trim()) return omitir('La ficha de la socia ya no tiene teléfono');

  // RESERVA ATÓMICA antes de llamar al proveedor: dos ejecuciones concurrentes, un reintento tras una caída o un
  // paso con otro índice nunca llaman las dos. Quien no recibe RESERVADO no envía.
  const reserva = await d.reservar();
  if (reserva === 'YA_ENVIADO') return { ok: true };
  if (reserva === 'EN_CURSO') return { ok: false, incierta: true, reintentable: p.canal === 'EMAIL' };
  if (reserva === 'INCIERTO') return { ok: false, incierta: true };
  if (reserva === 'DEFINITIVO' || reserva === 'AGOTADO') return { ok: false };

  let res: ResultadoProveedor;
  try {
    res = await d.enviar({ id: p.socioId, nombre: fila.nombre ?? '', email: fila.email ?? null, telefono: fila.telefono ?? '' });
  } catch (e) {
    // Excepción inesperada tras reservar: no se sabe si la llamada llegó. Incierto, nunca reintento automático.
    res = { ok: false, error: e instanceof Error ? e.message : String(e), clase: 'INCIERTO' };
  }

  if (res.ok) {
    const r = await d.registrar({ estado: 'ENVIADO', providerId: res.providerId || null });
    // Si no se pudo anotar la fila queda RESERVADO y el barrido la pasa a INCIERTO: no se reenvía. El paso NO lanza.
    if (!r.ok) d.avisarFalloAnotar(r.error);
    return { ok: true };
  }

  // Sin clase explícita: WhatsApp es INCIERTO (sin idempotencia, ante la duda no se reenvía); email es RECUPERABLE
  // (Resend deduplica con la clave de idempotencia).
  const clase: ClaseFallo = res.clase ?? (p.canal === 'WHATSAPP' ? 'INCIERTO' : 'RECUPERABLE');
  const detalle = res.error ? enmascarar(d.limpiarTexto, res.error) : null;
  const salida = (extra: Partial<ResultadoEnvioDestinataria>): ResultadoEnvioDestinataria =>
    ({ ok: false, error: res.meta && res.error ? enmascarar(d.limpiarTexto, res.error) : undefined, meta: res.meta, ...extra });

  if (clase === 'INCIERTO') {
    const r = await d.registrar({ estado: 'INCIERTO', clase, detalle });
    if (!r.ok) d.avisarFalloAnotar(r.error);
    return salida({ incierta: true });
  }
  const r = await d.registrar({ estado: 'FALLIDO', clase, detalle });
  if (!r.ok) d.avisarFalloAnotar(r.error);
  // RECUPERABLE: no se lanza (abortaría al resto de la campaña); el bucle lo reintenta en otra ronda y la reserva
  // retoma la fila hasta agotar los intentos.
  return salida({ reintentable: clase === 'RECUPERABLE' });
}
