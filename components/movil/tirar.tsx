'use client';

// Tirar hacia abajo desde arriba del todo para actualizar: la cabecera se queda y lo de debajo baja con el dedo, con la
// rueda en el hueco. La regla del gesto es la misma que en la app de la clienta (`lib/student/tirar-para-actualizar`).
import { useEffect, useRef, useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { distanciaConResistencia, esTironVertical, sueltaYRecarga, UMBRAL_PX } from '@/lib/student/tirar-para-actualizar';
import { vibrar } from '@/lib/nativo/puente';

/** La rueda se ve al menos este rato: con los datos ya a mano desaparecería sin llegar a verse. */
const MINIMO_MS = 600;

/** Una recarga a la vez, aunque al cambiar de pantalla se monte otra rueda. */
let ocupado = false;

/** Dentro de algo que ya está desplazado, tirar es volver arriba en ello y no actualizar. */
function desplazado(el: Element | null): boolean {
  for (let n = el; n && n !== document.body; n = n.parentElement) if (n.scrollTop > 0) return true;
  return window.scrollY > 0;
}

export function TirarParaActualizar() {
  const { resetDatosPilates } = useStudio();
  const [tiro, setTiro] = useState(0);
  const [refrescando, setRefrescando] = useState(false);
  const hueco = useRef<HTMLDivElement>(null);
  const refrescar = useRef(resetDatosPilates);
  useEffect(() => { refrescar.current = resetDatosPilates; }, [resetDatosPilates]);

  useEffect(() => {
    let inicio: { x: number; y: number } | null = null;
    let decidido: boolean | null = null;
    let distancia = 0;
    let avisado = false;

    const alEmpezar = (e: TouchEvent) => {
      const objetivo = e.target as Element | null;
      // Con dos cabeceras a la vez solo atiende la primera que se ve.
      const manda = [...document.querySelectorAll('.mv-tirar')].find((n) => n.getClientRects().length > 0) === hueco.current;
      if (!manda || ocupado || e.touches.length !== 1 || objetivo?.closest('[role="dialog"], [role="menu"]') || desplazado(objetivo)) {
        // Un segundo dedo a medio tirón: el hueco se cierra (salvo mientras se está leyendo).
        inicio = null;
        if (!ocupado) setTiro(0);
        return;
      }
      inicio = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      decidido = null;
      distancia = 0;
      avisado = false;
    };
    const alMover = (e: TouchEvent) => {
      if (!inicio) return;
      const dx = e.touches[0].clientX - inicio.x;
      const dy = e.touches[0].clientY - inicio.y;
      if (decidido === null && Math.hypot(dx, dy) > 6) decidido = esTironVertical(dx, dy);
      if (decidido === false || window.scrollY > 0) { inicio = null; setTiro(0); return; }
      if (!decidido) return;
      distancia = distanciaConResistencia(dy);
      const pasa = sueltaYRecarga(distancia);
      if (pasa && !avisado) void vibrar('suave');
      avisado = pasa;
      setTiro(distancia);
    };
    // El sistema se ha quedado con el gesto: no es soltar.
    const alAnular = () => {
      if (!inicio) return;
      inicio = null;
      setTiro(0);
    };
    const alSoltar = () => {
      if (!inicio) return;
      inicio = null;
      // Sin red no se relee: se quedaría la pantalla vacía en vez de con lo que había.
      if (!sueltaYRecarga(distancia) || !navigator.onLine) { setTiro(0); return; }
      ocupado = true;
      setRefrescando(true);
      setTiro(UMBRAL_PX);
      void Promise.all([refrescar.current({ aMano: true }), new Promise((r) => setTimeout(r, MINIMO_MS))])
        .finally(() => { ocupado = false; setRefrescando(false); setTiro(0); });
    };

    document.addEventListener('touchstart', alEmpezar, { passive: true });
    document.addEventListener('touchmove', alMover, { passive: true });
    document.addEventListener('touchend', alSoltar, { passive: true });
    document.addEventListener('touchcancel', alAnular, { passive: true });
    return () => {
      document.removeEventListener('touchstart', alEmpezar);
      document.removeEventListener('touchmove', alMover);
      document.removeEventListener('touchend', alSoltar);
      document.removeEventListener('touchcancel', alAnular);
    };
  }, []);

  return (
    <div ref={hueco} className="mv-tirar" data-testid="tirar-para-actualizar" data-suelto={tiro === 0 || refrescando || undefined} style={{ height: tiro }}>
      {refrescando && <span role="status" className="sr-only">Actualizando…</span>}
      <svg viewBox="-16 -16 32 32" width={28} height={28} aria-hidden data-gira={refrescando || undefined} style={{ opacity: Math.min(1, tiro / UMBRAL_PX) }}>
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={i} x={-1.75} y={-14} width={3.5} height={9} rx={1.75} fill="currentColor" opacity={0.3 + i * 0.1} transform={`rotate(${i * 45})`} />
        ))}
      </svg>
    </div>
  );
}
