'use client';

// El menú del ordenador en el teléfono, calcado del de la app de Shopify: negro, a pantalla completa, cada módulo con su icono
// y sus vistas debajo al tocar la flecha. Mismos módulos y permisos que el menú lateral (`menuParaMovil`).

import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { direccionDe } from '@/lib/gestion/direcciones';
import { menuParaMovil, type ModuloMovil } from '@/lib/gestion/menu-panel';
import type { MenuDelEstudio } from '@/lib/modulos/items-del-menu';
import Link from './enlace';
import { useManager } from './contexto';
import { useSinLeer } from './use-sin-leer';
import { EMPUJE, FUNDIDO } from './recorrido';

export function MenuCompleto({ menu, estaba, children }: { menu: MenuDelEstudio; estaba: string | null; children: ReactNode }) {
  const { sesion } = useManager();
  const secciones = menuParaMovil(sesion, menu, useAppManager());
  const sinLeer = useSinLeer();
  const aqui = estaba && direccionDe(estaba);
  const [abierto, setAbierto] = useState<string | null>(aqui);
  return (
    <>
      <nav aria-label="Secciones">
        {secciones.map((s, n) => (
          <section key={s.titulo ?? n} aria-label={s.titulo ?? undefined}>
            {s.titulo && <h2 className="mv-negro-titulo">{s.titulo}</h2>}
            <ul className="gm-menu-lista">
              {s.modulos.map((m) => <Modulo key={m.href} {...m} vistas={m.href === '/configuracion' ? [] : m.vistas} n={m.href === '/mensajeria' ? sinLeer : 0} actual={m.href === aqui} abierto={m.href === abierto} alAbrir={() => setAbierto(m.href === abierto ? null : m.href)} />)}
            </ul>
          </section>
        ))}
      </nav>
      <section aria-label="Este dispositivo">
        <h2 className="mv-negro-titulo">Este dispositivo</h2>
        <ul className="gm-menu-lista">{children}</ul>
      </section>
    </>
  );
}

function Modulo({ href, texto, icono: Icono, vistas, n, actual, abierto, alAbrir }: ModuloMovil & { n: number; actual: boolean; abierto: boolean; alAbrir: () => void }) {
  const id = `vistas${href.replace(/\W/g, '-')}`;
  return (
    <li>
      <div className="mv-negro-modulo">
        <Link href={href} transitionTypes={FUNDIDO} className="gm-menu-fila" aria-current={actual ? 'true' : undefined}><Icono aria-hidden size={21} /><span className="gm-menu-texto">{texto}</span>{n > 0 && <span className="mv-negro-n" aria-label={`${n} sin leer`}>{n}</span>}</Link>
        {vistas.length > 0 && (
          <button type="button" aria-label={`Vistas de ${texto}`} aria-expanded={abierto} aria-controls={id} onClick={alAbrir}><ChevronDown aria-hidden size={18} /></button>
        )}
      </div>
      {vistas.length > 0 && (
        <div id={id} className="mv-negro-vistas" data-abierto={abierto || undefined} inert={!abierto}>
          <ul>
            {vistas.map((v) => <li key={v.href}><Link href={v.href} transitionTypes={EMPUJE} className="gm-menu-fila"><span className="gm-menu-texto">{v.texto}</span></Link></li>)}
          </ul>
        </div>
      )}
    </li>
  );
}
