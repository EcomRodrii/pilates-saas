'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/db/supabase';
import { cn } from '@/lib/utils';

// "Tus datos son tuyos" — un CSV por tabla, no un backup restaurable: esto es
// para llevarse los datos a otro sitio, no para recuperar el estudio. Fetch +
// blob, no un <a href> directo: la API exige el JWT en un header Authorization,
// que un enlace no puede mandar.
//
// Vive aquí y no solo en Configuración → Datos y seguridad (la única exportación
// del estudio desde el 15-sep) porque un estudio
// con la prueba agotada NO llega al panel (dashboard-shell lo manda a
// /suscripcion), y es justo a quien el aviso de borrado le dice «exporta tus
// datos». La API (/api/exportar/mis-datos) solo exige sesión de PROPIETARIO, sin
// gate de suscripción, así que desde /suscripcion funciona igual.
const EXPORTABLES: { tabla: string; label: string }[] = [
  { tabla: 'clientas', label: 'Clientes' },
  { tabla: 'reservas', label: 'Reservas y asistencia' },
  { tabla: 'suscripciones', label: 'Suscripciones y bonos' },
  { tabla: 'recibos', label: 'Recibos' },
  { tabla: 'pagos_historicos', label: 'Pagos históricos importados' },
  // Desde el 2-oct-2026: es también la devolución de los datos al darse de baja.
  { tabla: 'salud', label: 'Ficha de salud' },
  { tabla: 'notas_progreso', label: 'Notas de progreso' },
  { tabla: 'notas_internas', label: 'Notas internas' },
  { tabla: 'consentimientos', label: 'Consentimientos' },
];

async function authHeader(): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
}

export function ExportarDatosEstudio({ id, className, sinCabecera = false }: {
  id?: string;
  className?: string;
  /** Dentro de una tarjeta que ya pone su título y su explicación (Configuración → Datos y seguridad). */
  sinCabecera?: boolean;
}) {
  const [exportando, setExportando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);

  // El enlace del email llega a `#exportar-datos`, pero la página se pinta en
  // cliente tras cargar la sesión: cuando el navegador intentó saltar al ancla,
  // este bloque aún no existía. Se salta al montar y otra vez cada vez que lo de encima
  // (que carga después, como «Mi suscripción») lo empuja. Se deja de seguir en cuanto
  // la persona se mueve, o a los pocos segundos.
  useEffect(() => {
    const bloque = ref.current;
    if (!id || !bloque?.parentElement || window.location.hash !== `#${id}`) return;
    const saltar = () => bloque.scrollIntoView({ block: 'start' });
    saltar();
    if (typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(saltar);
    observador.observe(bloque.parentElement);
    const gestos = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    const parar = () => {
      observador.disconnect();
      clearTimeout(limite);
      for (const g of gestos) window.removeEventListener(g, parar);
    };
    const limite = setTimeout(parar, 8000);
    for (const g of gestos) window.addEventListener(g, parar, { passive: true });
    return parar;
  }, [id]);

  async function exportarTabla(tabla: string) {
    setExportando(tabla);
    setError(null);
    try {
      const res = await fetch(`/api/exportar/mis-datos?tabla=${tabla}`, { headers: await authHeader() });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? 'No se pudo generar la exportación');
        return;
      }
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${tabla}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setError('Error de conexión');
    } finally {
      setExportando(null);
    }
  }

  const botones = (
    <>
      <div className="flex flex-wrap gap-2">
        {EXPORTABLES.map(e => (
          <button
            key={e.tabla}
            onClick={() => void exportarTabla(e.tabla)}
            disabled={exportando === e.tabla}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-[12px] font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-40"
          >
            {exportando === e.tabla ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            {e.label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-[12px] text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
    </>
  );

  // Dentro de Configuración, el título y la explicación los pone la tarjeta
  // que lo envuelve: aquí solo queda lo que no dice ella.
  if (sinCabecera) {
    return (
      <div className={cn('space-y-3', className)}>
        <p className="text-sm text-muted-foreground">
          La ficha de salud y las notas de progreso salen solo de los clientes con el consentimiento de salud vigente, y la descarga queda registrada. Para entregar a un cliente sus propios datos, usa «Descargar sus datos» en su ficha.
        </p>
        {botones}
      </div>
    );
  }

  return (
    <section ref={ref} id={id} aria-labelledby={id ? `${id}-titulo` : undefined} className={cn('space-y-3 scroll-mt-6', className)}>
      <div className="flex items-center gap-2">
        <Download size={16} className="text-brand-secondary" aria-hidden="true" />
        <h3 id={id ? `${id}-titulo` : undefined} className="text-[14px] font-semibold text-foreground">Exportar datos del estudio</h3>
      </div>
      <p className="text-[12px] text-muted-foreground">
        Un CSV por tabla con los datos de todo el estudio, listo para abrir en Excel o llevarte a otra plataforma. La ficha de salud y las notas de progreso salen solo de los clientes con el consentimiento de salud vigente, y la descarga queda registrada como una lectura de su ficha. Para entregar a un cliente sus propios datos, usa «Descargar sus datos» en su ficha.
      </p>
      {botones}
    </section>
  );
}
