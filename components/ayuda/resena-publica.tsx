'use client';

// Publicar una reseña de Tentare, siempre a mano en la Ayuda para todo el equipo.
//
// Reglas (las fija `lib/growth/resena-publica-contrato.test.ts`):
//   · Mismo sitio, mismo texto y mismos enlaces para todos. No recibe props a
//     propósito: no puede saber la nota privada, los tickets ni el plan.
//   · Sin premio ni descuento, y se dice.
//   · El toque se cuenta como toque: nunca «gracias por tu reseña», porque no
//     sabemos si se publicó.

import { ArrowUpRight, Star } from 'lucide-react';
import { capturarEvento } from '@/lib/posthog-cliente';
import { enviarAccion, olvidarInvitacion } from '@/lib/growth/resena-cliente';
import { destinosActivos, type DestinoResena } from '@/lib/growth/resenas-plataformas';

function apuntar(d: DestinoResena) {
  capturarEvento('review_boost_platform_clicked', { plataforma: d.id, origen: 'ayuda' });
  // Si es la titular, ya no se le pide en el panel lo que acaba de abrir por su cuenta.
  void enviarAccion('abrir', { plataforma: d.id, origen: 'ayuda' }).then(ok => { if (ok) olvidarInvitacion(); });
}

export function ResenaPublica() {
  const destinos = destinosActivos();
  if (!destinos.length) return null;
  return (
    <section data-fuera-manager aria-labelledby="ayuda-resena" className="rounded-2xl border border-border bg-card px-3.5 py-3">
      <h3 id="ayuda-resena" className="flex items-center gap-2 text-[14px] font-semibold">
        <Star size={16} aria-hidden /> Publicar una reseña de Tentare
      </h3>
      <p className="mt-1 text-[12.5px] text-muted-foreground text-pretty">
        Si ya trabajas con Tentare, puedes contar tu experiencia a otros estudios, sea buena o mala. Con un sitio basta. No damos nada a cambio.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {destinos.map(d => (
          <a
            key={d.id}
            href={d.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => apuntar(d)}
            onAuxClick={e => { if (e.button === 1) apuntar(d); }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border px-3.5 text-[13px] font-semibold transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {d.nombre}<span className="sr-only"> (se abre en otra pestaña)</span> <ArrowUpRight size={14} aria-hidden className="text-muted-foreground" />
          </a>
        ))}
      </div>
    </section>
  );
}
