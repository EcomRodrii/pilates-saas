// Lo que el editor manda a la vista previa, leído con desconfianza: llega por
// `postMessage`. Se traduce a las formas que ya usa `lib/studio-context.tsx`.

import { conFijos, resolverBloques, type BloqueHome } from '../portal-home-bloques.ts';
import { redesSocialesCompletas, type RedSocialId } from '../canales-estudio.ts';
import { ajustesDe, MENSAJE_BORRADOR } from './borrador.ts';

export interface BorradorEditor {
  bloques: BloqueHome[];
  /** La portada del estudio tal como la tiene el editor. `undefined` = no la manda: manda la publicada. */
  foto?: string | null;
  redes: Record<RedSocialId, string>;
  textos: {
    titular: string; subtitulo: string; cta: string; sobreTitulo: string; sobreTexto: string; avisoQuiz: string;
    vacioTitulo: string; vacioTexto: string; confirmacion: string; listaEspera: string; ayuda: string; comoFunciona: string;
  };
  presentacion: { logoHorizontal: boolean; fotoAncha: boolean; sinDescripcion: boolean; sinInstructor: boolean; filtroDesplegable: boolean };
}

export function leerBorradorEditor(data: unknown): BorradorEditor | null {
  const d = data as { type?: unknown; bloques?: unknown; ajustes?: unknown; foto?: unknown } | null;
  if (!d || d.type !== MENSAJE_BORRADOR || !Array.isArray(d.bloques) || !d.ajustes || typeof d.ajustes !== 'object') return null;
  const a = ajustesDe(d.ajustes);
  return {
    bloques: conFijos(resolverBloques(d.bloques), 'reservar'),
    redes: redesSocialesCompletas(a.redesSociales),
    foto: d.foto === null ? null : typeof d.foto === 'string' && d.foto.startsWith('https://') ? d.foto : undefined,
    textos: {
      titular: a.reservarTitular.trim(), subtitulo: a.reservarSubtitulo.trim(), cta: a.reservarCta.trim(),
      sobreTitulo: a.reservarSobreTitulo.trim(), sobreTexto: a.reservarSobreTexto.trim(), avisoQuiz: '',
      vacioTitulo: a.reservarVacioTitulo.trim(), vacioTexto: a.reservarVacioTexto.trim(),
      confirmacion: a.reservarConfirmacion.trim(), listaEspera: a.reservarListaEspera.trim(),
      ayuda: a.reservarAyuda.trim(), comoFunciona: a.reservarComoFunciona.trim(),
    },
    presentacion: {
      logoHorizontal: a.reservarLogoHorizontal, fotoAncha: a.reservarFotoAncha, sinDescripcion: a.reservarSinDescripcion,
      sinInstructor: a.reservarSinInstructor, filtroDesplegable: a.reservarFiltroDesplegable,
    },
  };
}
