'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CircleHelp, X } from 'lucide-react';
import { useCore } from '@/lib/core-context';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { useAltaNueva, usePanelNuevo } from '@/lib/estudio/panel-nuevo-cliente';
import { ayudaQueToca, type UsoSeccion } from '@/lib/activacion/ayudas';
import { useAprendido } from './use-aprendido';

// Ayuda contextual de sección (lib/activacion/ayudas.ts): qué es esto, qué problema resuelve, cómo empezar, qué
// necesita y qué resultado da. Solo estudios del alta nueva con el panel nuevo. Sale entera la primera vez por
// persona; al cerrarla queda una puerta pequeña para volver a abrirla. No sale si ya usas bien la sección.
export function AyudaDeSeccion() {
  const { studio } = useCore();
  const altaNueva = useAltaNueva();
  const panelNuevo = usePanelNuevo();
  const rol = useRol();
  const pathname = usePathname();
  const tab = useSearchParams().get('tab');
  const activo = !!studio && altaNueva === true && panelNuevo;
  const { filas, registrar } = useAprendido(activo);
  const { sesiones, planesTarifa, instructores } = useStudio();
  const [abierta, setAbierta] = useState(false);
  // La que se está enseñando por primera vez: se apunta como «vista» al instante, pero no se pliega bajo los ojos.
  const [primera, setPrimera] = useState<string | null>(null);
  const vistas = useRef(new Set<string>());

  const uso: UsoSeccion = {
    clases: sesiones.length >= 5,
    paquetes: planesTarifa.length >= 1,
    sustituciones: instructores.length < 2,
    app: !!studio?.logoUrl,
    cobros: !!studio?.stripeAccountId,
  };
  const toca = activo ? ayudaQueToca({ pathname, tab, rol, aprendido: filas, uso }) : null;
  const clave = toca?.ayuda.clave;
  const nueva = toca?.estado === 'nueva';

  // Cambiar de sección vuelve a plegar la puerta; la primera vez se apunta que se enseñó (una por sección y carga).
  useEffect(() => { setAbierta(false); setPrimera(null); }, [clave]); // eslint-disable-line react-hooks/set-state-in-effect
  useEffect(() => {
    if (clave && nueva && !vistas.current.has(clave)) { vistas.current.add(clave); setPrimera(clave); registrar('ayuda_vista', clave, 'vista'); }
  }, [clave, nueva, registrar]);

  if (!toca) return null;
  const { ayuda } = toca;
  const entera = nueva || abierta || primera === ayuda.clave;

  if (!entera) {
    return (
      <button type="button" onClick={() => setAbierta(true)} data-testid="ayuda-seccion-puerta"
        className="mb-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
        <CircleHelp size={14} aria-hidden />¿Para qué sirve esto?
      </button>
    );
  }
  return (
    <section aria-labelledby="ayuda-seccion-titulo" data-testid="ayuda-seccion" className="mb-4 rounded-t-card border bg-card p-4 shadow-t-card sm:p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="ayuda-seccion-titulo" className="text-[15px] font-semibold leading-tight text-foreground">{ayuda.titulo}</h2>
          <p className="mt-1 text-[13.5px] leading-[19px] text-foreground">{ayuda.paraQue}</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">{ayuda.problema}</p>
        </div>
        <button type="button" aria-label="Cerrar la ayuda"
          onClick={() => { setAbierta(false); setPrimera(null); registrar('ayuda_cerrada', ayuda.clave, 'cerrada'); }}
          className="-m-1.5 flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="mt-3 grid gap-3 text-[13px] sm:grid-cols-[1.4fr_1fr]">
        <div>
          <p className="font-medium text-foreground">Cómo empezar</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">{ayuda.comoEmpezar.map(l => <li key={l}>{l}</li>)}</ul>
        </div>
        <div className="space-y-2">
          <p><span className="font-medium text-foreground">Necesitas: </span><span className="text-muted-foreground">{ayuda.necesita}</span></p>
          <p><span className="font-medium text-foreground">Resultado: </span><span className="text-muted-foreground">{ayuda.resultado}</span></p>
        </div>
      </div>
      {ayuda.accion && (
        <Link href={ayuda.accion.href} className="zona-tactil mt-3 inline-flex rounded-full px-2.5 py-1.5 text-[13px] font-medium text-[color:var(--t-text-link)] hover:bg-muted">
          {ayuda.accion.label}
        </Link>
      )}
    </section>
  );
}
