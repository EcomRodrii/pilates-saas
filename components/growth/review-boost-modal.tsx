'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Review Boost — modal de feedback tras el trial. Overlay, no pantalla
// completa (a diferencia de PantallaBienvenida): no debe bloquear el panel.
//
// `elegible` (¿debería mostrarse, según los datos del estudio?) se DERIVA en
// cada render; `open` (¿está mostrándose AHORA?) es estado local, decidido
// UNA vez en un efecto — nunca directamente `open={elegible}`. Dos bugs
// reales encontrados y corregidos, los dos con la misma raíz («la
// visibilidad no puede depender de algo que el propio modal escribe o que
// coincide con el instante del montaje»):
//
//  1. Marcar `reviewBoostMostradoEn` al ABRIR (en vez de al cerrar) hacía que
//     la propia condición de "primera vez" pasara a falso a media
//     interacción — el modal se desmontaba solo mientras la propietaria
//     pulsaba una estrella (encontrado con una prueba real en navegador).
//  2. Con `open={elegible}` ya en `true` en el MISMO render que la
//     navegación a /dashboard, el diálogo se autocerraba casi al instante en
//     producción — el clic que llevó hasta aquí (u otro listener global del
//     panel) llegaba a la capa de "clic fuera" justo al montarse, y cero
//     feedbacks llegaron a guardarse. Diferir la apertura a un efecto (tras
//     el evento que disparó el render) rompe esa carrera.
//
// ⚠️ Lo visto se apunta al ENSEÑARLO (`cambiosAlMostrar`), ya no al cerrar:
// apuntarlo solo al cerrar hacía que recargar o salir con el modal abierto no
// escribiera nada, y salía en cada carga («recargo y otra vez la reseña»,
// 14-sep). El bug 1 ya no aplica: `open` es estado local decidido una vez, y
// que `elegible` pase a falso al escribir no cierra nada. RESPONDER lo deja
// marcado el servidor (borra el pospuesto): sin eso, tras una reaparición el
// modal volvía en cada carga — ver lib/growth/review-boost-respondido.ts.
//
// ⚠️ Es una opinión PRIVADA y todas las notas siguen el MISMO camino: sin premio
// y sin enlaces a Capterra/GetApp. Hasta el 22-dic-2026 las dos cosas salían
// solo con 4-5★ (filtrar reseñas por satisfacción, que sus normas y las de
// Google prohíben). La reseña pública va aparte, igual para todos:
// components/ayuda/resena-publica.tsx. Decisión en tentare-os.md.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useCore } from '@/lib/core-context';
import { authHeader } from '@/lib/api-client';
import { capturarEvento } from '@/lib/posthog-cliente';
import { cambiosAlMostrar, reviewBoostToca } from '@/lib/growth/review-boost';
import type { Studio } from '@/lib/types';

type Pantalla = 'opinion' | 'gracias' | 'yaRespondido';

/** `updateStudio` devuelve `ResultadoEscritura`; el contexto lo tipa como `unknown`. */
function escrituraOk(r: unknown): boolean {
  return typeof r === 'object' && r !== null && (r as { ok?: unknown }).ok === true;
}

type ResultadoFeedback = 'guardado' | 'yaRespondido' | 'error';

async function enviarFeedback(rating: number, comentario?: string): Promise<ResultadoFeedback> {
  // Auditoría 22-ago: sin try/catch, un fallo de red (offline, CORS) lanzaba
  // desde el llamante y dejaba el modal con las estrellas y el botón
  // `disabled` para siempre, sin mensaje. Aquí se normaliza a 'error' y quien
  // llama decide qué enseñar.
  try {
    const res = await fetch('/api/growth/review-boost/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ rating, comentario }),
    });
    // 409 = ya había feedback de este estudio (`unique(studio_id)`), es decir
    // el insert de un intento anterior SÍ cuajó y se perdió la respuesta. Para
    // quien mira la pantalla eso es éxito, no fallo: tratarlo como error dejaba
    // el modal en rojo para siempre —el reintento siempre da 409— y, al no
    // marcar `respondidoRef`, lo reprogramaba para reaparecer a los 14 días y
    // volver a fallar. Encontrado revisando este mismo fix.
    if (res.ok) return 'guardado';
    return res.status === 409 ? 'yaRespondido' : 'error';
  } catch {
    return 'error';
  }
}

export function ReviewBoostModal({ studio, rol, vistaPrevia = false }: { studio: Studio | null; rol: string | null; vistaPrevia?: boolean }) {
  // useCore() y no useStudio(): montado en TODAS las páginas del dashboard
  // (DashboardShell) y solo necesita `updateStudio`, ya aislado en
  // CoreContext (mismo motivo que la visita guiada, components/tour/visita-guiada.tsx).
  const { updateStudio } = useCore();
  const [open, setOpen] = useState(false);
  const [pantalla, setPantalla] = useState<Pantalla>('opinion');
  const [rating, setRating] = useState(0);
  const [comentario, setComentario] = useState('');
  const [enviando, setEnviando] = useState(false);
  // Auditoría 22-ago: el resultado de `enviarFeedback` no lo leía NADIE. Con un
  // 401/500 el modal daba las gracias igual y marcaba `respondidoRef`, así que
  // la opinión se perdía sin que nadie se enterara.
  const [error, setError] = useState(false);
  // Feedback ya enviado al servidor en ESTA sesión del modal — al cerrar,
  // distingue "respondió" (solo marca visto) de "cerró sin responder" (marca
  // visto + pospuesto, para la regla de reaparición a los 14 días).
  const respondidoRef = useRef(false);
  // Bug real en producción (2026-08-21): con `open` derivado del prop y ya en
  // `true` en el MISMO render que la navegación a /dashboard, el diálogo se
  // autocerraba casi al instante — el propio clic que llevó hasta aquí (u
  // otro listener global del panel, ⌘K/tour) llegaba a la capa de "clic
  // fuera" del diálogo justo al montarse. Cero feedbacks llegaron a guardarse
  // porque el modal desaparecía antes de que diera tiempo a responder.
  // Diferir la apertura a un efecto (después del evento que disparó el
  // render) rompe esa carrera: para cuando `setOpen(true)` corre, cualquier
  // clic en curso ya ha terminado de despacharse.
  const decididoRef = useRef(false);
  // Lo apuntado al enseñarlo y si llegó a guardarse: si falló, se reintenta al
  // cerrar sin responder (si no, volvería a salir en la próxima carga).
  const vistoRef = useRef<{ cambios: Partial<Studio>; guardado: boolean } | null>(null);

  const elegible = reviewBoostToca(studio, rol);

  useEffect(() => {
    // Vista previa: se abre y NO se apunta nada (ni «visto», ni analítica, ni feedback): ver `lib/growth/vista-previa.ts`.
    if (vistaPrevia) {
      if (!decididoRef.current) { decididoRef.current = true; setOpen(true); }
      return;
    }
    if (decididoRef.current || !elegible || !studio) return;
    decididoRef.current = true;
    setOpen(true);
    capturarEvento('review_boost_shown');
    const cambios = cambiosAlMostrar(studio);
    const visto = { cambios, guardado: false };
    vistoRef.current = visto;
    void Promise.resolve(updateStudio(cambios)).then(r => { visto.guardado = escrituraOk(r); });
  }, [elegible, studio, updateStudio, vistaPrevia]);

  if (!open) return null;

  function cerrar(sinResponder: boolean) {
    setOpen(false);
    // Lo normal es no escribir nada aquí: lo visto ya se apuntó al enseñarlo, y
    // responder lo marca el servidor. Solo si aquella escritura falló y se
    // cierra sin responder, se reintenta.
    const visto = vistoRef.current;
    if (sinResponder && !respondidoRef.current && visto && !visto.guardado) void updateStudio(visto.cambios);
  }

  async function enviar() {
    if (rating === 0) return;
    if (vistaPrevia) { setPantalla('gracias'); return; }
    setEnviando(true);
    setError(false);
    const r = await enviarFeedback(rating, comentario.trim() || undefined);
    setEnviando(false);
    if (r === 'error') { setError(true); return; }
    respondidoRef.current = true;
    setPantalla(r === 'guardado' ? 'gracias' : 'yaRespondido');
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) cerrar(true); }}>
      <DialogContent className="max-w-[26rem]">
        {pantalla === 'opinion' && (
          <>
            <DialogHeader>
              <DialogTitle>¿Qué te está pareciendo Tentare?</DialogTitle>
              <DialogDescription>
                Tu opinión nos llega solo a nosotros, no se publica. Cuéntanos lo bueno y lo que falla.
              </DialogDescription>
            </DialogHeader>
            <div className="flex items-center justify-center gap-1.5 py-2" role="radiogroup" aria-label="Valoración de 1 a 5 estrellas">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n} type="button" role="radio" aria-checked={rating === n} aria-label={n === 1 ? '1 estrella' : `${n} estrellas`}
                  disabled={enviando}
                  onClick={() => setRating(n)}
                  className="flex size-11 items-center justify-center rounded-full transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                >
                  <Star className={rating >= n ? 'size-7 fill-amber-400 text-amber-400' : 'size-7 text-muted-foreground'} />
                </button>
              ))}
            </div>
            <textarea
              value={comentario} onChange={(e) => setComentario(e.target.value)}
              aria-label="Comentario"
              placeholder="Lo que quieras contarnos (opcional)"
              rows={4} maxLength={2000}
              className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-[13px] text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            />
            {error && (
              <p role="alert" className="text-[12.5px] text-destructive">
                No hemos podido guardar tu opinión. Inténtalo de nuevo en un momento.
              </p>
            )}
            <div className="flex justify-end">
              <Button onClick={() => void enviar()} disabled={enviando || rating === 0}>Enviar</Button>
            </div>
          </>
        )}

        {pantalla !== 'opinion' && (
          <>
            <DialogHeader>
              <DialogTitle>{pantalla === 'gracias' ? 'Gracias por tu opinión' : 'Ya nos habías dado tu opinión'}</DialogTitle>
              <DialogDescription>
                {pantalla === 'gracias' ? 'Ya la tenemos. No volveremos a preguntártelo.' : 'Gracias de nuevo. No volveremos a preguntártelo.'}
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end">
              <Button variant="ghost" onClick={() => cerrar(false)}>Cerrar</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
