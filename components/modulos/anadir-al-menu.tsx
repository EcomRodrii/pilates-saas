'use client';

// «Informes no está en tu menú»: la tira que sale al abrir un módulo de los que esperan
// (lib/modulos/menu-inicial.ts) en un estudio nuevo. Se llega desde una guía, una recomendación,
// el buscador o un aviso; si le sirve, lo deja en el menú sin pasar por Módulos.
// Guarda con la misma lógica que Módulos (`useTusModulos`) y solo la ve la propietaria, que es
// a quien se lo deja hacer el servidor.

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Check, Plus } from 'lucide-react';
import { useCore } from '@/lib/core-context';
import { useRol } from '@/lib/permisos';
import { usePanelNuevo } from '@/lib/estudio/panel-nuevo-cliente';
import { empiezaConMenuCorto, moduloQueEspera, type ModuloQueEspera } from '@/lib/modulos/menu-inicial';
import { HREF_MODULOS } from '@/lib/modulos/menu';
import { useTusModulos } from '@/components/configuracion/tu-tentare/use-tus-modulos';

export function AnadirAlMenu() {
  const { studio } = useCore();
  const rol = useRol();
  const panelNuevo = usePanelNuevo();
  const espera = moduloQueEspera(usePathname() ?? '');
  if (!espera || !panelNuevo || rol !== 'PROPIETARIO' || !empiezaConMenuCorto(studio)) return null;
  return <Tira key={espera.href} espera={espera} />;
}

function Tira({ espera }: { espera: ModuloQueEspera }) {
  const { grupos, ocultos, estadoDe, cambiar, guardando, errores } = useTusModulos();
  const [anadido, setAnadido] = useState(false);
  const modulo = grupos.flatMap(g => g.modulos).find(m => m.href === espera.href);
  // Hasta saber qué hay en el menú no se dice que falte.
  if (!modulo || ocultos === null) return null;
  const fuera = estadoDe(modulo) === 'fuera';
  if (!fuera && !anadido) return null;

  return (
    <div data-testid="anadir-al-menu" data-modulo={espera.href}
      className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-2xl border border-border bg-card px-4 py-3 shadow-t-card">
      <p role="status" className="min-w-[14rem] flex-1 text-[13px] leading-[19px] text-muted-foreground">
        {fuera
          ? <><b className="font-semibold text-foreground">«{espera.nombre}» no está en tu menú.</b> Añádelo {espera.cuando}</>
          : <><b className="font-semibold text-foreground">«{espera.nombre}» ya está en tu menú.</b> Puedes quitarlo cuando quieras en{' '}
              <Link href={HREF_MODULOS} className="font-medium text-[color:var(--t-text-link)] hover:underline">Módulos</Link>.</>}
      </p>
      {fuera ? (
        <button type="button" disabled={guardando !== null}
          onClick={async () => { if (await cambiar(modulo, true)) setAnadido(true); }}
          className="zona-tactil inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-60">
          <Plus size={14} aria-hidden />{guardando ? 'Añadiendo…' : 'Añadir a mi menú'}
        </button>
      ) : <Check size={18} aria-hidden className="shrink-0 text-success" />}
      {errores[espera.href] && <p role="alert" className="w-full text-[12.5px] font-medium text-destructive">{errores[espera.href]}</p>}
    </div>
  );
}
