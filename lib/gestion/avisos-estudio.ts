// Lo que el Inicio del panel le dice a la propietaria y no espera una decisión de «Para decidir»: una integración caída y el
// acuerdo de encargo de datos sin aceptar. En «Hoy» de Tentare Manager es una fila que lleva a donde se arregla.
// Si no se puede leer, no se dice nada: un aviso que se equivoca es peor que ninguno (como en el panel).

import { supabase } from '@/lib/db/supabase';
import { cuando, integracionesCaidas } from '@/lib/integraciones/salud';
import type { TipoIntegracion } from '@/lib/types';
import { llamar, type SesionGestion } from './cliente';

export interface AvisoEstudio { href: string; texto: string; detalle: string | null }

async function acuerdoPendiente(): Promise<boolean> {
  try {
    const r = await llamar('/api/estudio/dpa/estado');
    return r.ok && ((await r.json()) as { pendiente?: unknown }).pendiente === true;
  } catch { return false; }
}

/** `enApp`: en la app de iOS no sale el acuerdo; ahí el consentimiento está por decidir (Marcos). */
export async function leerAvisosDelEstudio(s: SesionGestion, enApp: boolean): Promise<AvisoEstudio[]> {
  if (s.rol !== 'PROPIETARIO') return [];
  const [integraciones, acuerdo] = await Promise.all([
    // Sin `config`: lleva credenciales.
    supabase.from('integraciones').select('tipo, activo, ultimo_ok_en, ultimo_error, ultimo_error_en').eq('studio_id', s.studioId),
    enApp ? false : acuerdoPendiente(),
  ]);
  const caidas = integracionesCaidas((integraciones.data ?? []).map((i) => ({
    tipo: i.tipo as TipoIntegracion, activo: i.activo, ultimoOkEn: i.ultimo_ok_en, ultimoError: i.ultimo_error, ultimoErrorEn: i.ultimo_error_en,
  })));
  const avisos: AvisoEstudio[] = [];
  if (caidas.length) {
    // Trae el mapa de Configuración: solo se descarga si hay algo que arreglar.
    const { hrefArreglar, textoCaidas } = await import('@/lib/integraciones/arreglar');
    avisos.push({
      href: hrefArreglar(caidas[0].integracion.tipo), texto: textoCaidas(caidas.map((c) => c.integracion.tipo)),
      detalle: `Desde el ${cuando(caidas[0].desde)}. Lo que se mandaba por ahí no está llegando.`,
    });
  }
  if (acuerdo) avisos.push({ href: '/configuracion/proteccion-datos', texto: 'Acuerdo de encargo de datos por aceptar', detalle: null });
  return avisos;
}
