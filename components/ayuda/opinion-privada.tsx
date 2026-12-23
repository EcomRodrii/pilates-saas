'use client';

// Opinión PRIVADA de la propietaria sobre Tentare (1-5 estrellas y comentario). La abre ella desde la
// Ayuda cuando quiere: hasta el 22-dic-2026 salía sola en un modal al entrar al panel.
//
// ⚠️ Todas las notas siguen el MISMO camino: sin premio y sin enlaces a plataformas de reseñas. Y no es
// un paso previo a la reseña pública (components/ayuda/resena-publica.tsx). Decisión en tentare-os.md.

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Lock, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { authHeader } from '@/lib/api-client';
import { useRol } from '@/lib/permisos';
import { cn } from '@/lib/utils';

type Resultado = 'guardado' | 'yaRespondido' | 'error';

async function enviarFeedback(rating: number, comentario?: string): Promise<Resultado> {
  try {
    const res = await fetch('/api/growth/review-boost/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ rating, comentario }),
    });
    // 409 = este estudio ya la había dado (`unique(studio_id)`): para quien mira no es un fallo.
    if (res.ok) return 'guardado';
    return res.status === 409 ? 'yaRespondido' : 'error';
  } catch {
    return 'error';
  }
}

export function OpinionPrivada() {
  const rol = useRol();
  const [abierta, setAbierta] = useState(false);
  const [rating, setRating] = useState(0);
  const [comentario, setComentario] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const gracias = useRef<HTMLParagraphElement>(null);
  const hecho = resultado === 'guardado';
  // El botón pulsado desaparece: sin esto el foco se va de la Ayuda y Escape deja de cerrarla.
  useEffect(() => { if (hecho) gracias.current?.focus(); }, [hecho]);

  // El servidor solo la acepta de la propietaria.
  if (rol !== 'PROPIETARIO') return null;

  async function enviar() {
    if (rating === 0) return;
    setEnviando(true);
    setResultado(null);
    const r = await enviarFeedback(rating, comentario.trim() || undefined);
    setEnviando(false);
    setResultado(r);
  }

  return (
    <section aria-labelledby="ayuda-opinion" className="rounded-2xl border border-border bg-card">
      <h3 id="ayuda-opinion">
        <button
          type="button" aria-expanded={abierta} onClick={() => setAbierta(a => !a)}
          className="flex min-h-11 w-full items-center gap-2 rounded-2xl px-3.5 py-3 text-left text-[14px] font-semibold transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Lock size={16} aria-hidden /> <span className="flex-1">Darnos tu opinión en privado</span>
          <ChevronDown size={16} aria-hidden className={cn('text-muted-foreground transition-transform', abierta && 'rotate-180')} />
        </button>
      </h3>
      {abierta && (hecho ? (
        <p ref={gracias} tabIndex={-1} className="px-3.5 pb-3.5 text-[13px] text-muted-foreground outline-none">Gracias. Ya tenemos tu opinión.</p>
      ) : (
        <div className="flex flex-col gap-2 px-3.5 pb-3.5">
          <p className="text-[12.5px] text-muted-foreground text-pretty">Nos llega solo a nosotros, no se publica. Cuéntanos lo bueno y lo que falla.</p>
          <div className="flex items-center gap-1" role="radiogroup" aria-label="Valoración de 1 a 5 estrellas">
            {[1, 2, 3, 4, 5].map(n => (
              <label key={n} className="relative flex size-11 items-center justify-center rounded-full has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
                <input
                  type="radio" name="opinion-tentare" value={n} checked={rating === n} disabled={enviando} onChange={() => setRating(n)}
                  aria-label={n === 1 ? '1 estrella' : `${n} estrellas`} className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
                <Star aria-hidden className={rating >= n ? 'size-6 fill-amber-400 text-amber-600' : 'size-6 text-muted-foreground'} />
              </label>
            ))}
          </div>
          <textarea
            value={comentario} onChange={e => setComentario(e.target.value)} aria-label="Comentario"
            placeholder="Lo que quieras contarnos (opcional)" rows={3} maxLength={2000}
            className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-[13px] text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          />
          {resultado === 'yaRespondido' && (
            <p role="alert" className="text-[12.5px] text-foreground">
              Ya nos habías dado tu opinión, así que esta no se ha guardado. Envíanosla desde «Mensajes», aquí mismo, y te respondemos.
            </p>
          )}
          {resultado === 'error' && (
            <p role="alert" className="text-[12.5px] text-destructive">No hemos podido guardar tu opinión. Inténtalo de nuevo en un momento.</p>
          )}
          <div className="flex justify-end">
            <Button onClick={() => void enviar()} disabled={enviando || rating === 0}>Enviar</Button>
          </div>
        </div>
      ))}
    </section>
  );
}
