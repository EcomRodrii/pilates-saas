'use client';

import { useEffect, useState } from 'react';
import { pedirUsuarios } from '@/components/usuarios/use-usuarios';
import { ENCABEZADO_TABLA, TARJETA } from '@/components/usuarios/piezas';
import type { EntradaDescrita } from '@/lib/auditoria-estudio';

/** «Fecha · Recurso · Cambios», del libro de actividad. Sin `usuario`, la de todo el estudio. */
export function TablaActividad({ usuario, filas }: { usuario?: string; filas?: number }) {
  const [entradas, setEntradas] = useState<EntradaDescrita[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void pedirUsuarios<{ entradas: EntradaDescrita[] }>(`/api/usuarios/actividad${usuario ? `?usuario=${encodeURIComponent(usuario)}` : ''}`)
      .then(r => {
        if (!vivo) return;
        if (r.ok && Array.isArray(r.datos.entradas)) setEntradas(r.datos.entradas);
        else setError(r.ok ? 'No se ha podido cargar la actividad.' : r.error);
      });
    return () => { vivo = false; };
  }, [usuario]);

  const aviso = error ?? (entradas === null ? 'Cargando…' : entradas.length === 0 ? 'Todavía no hay actividad.' : null);
  if (aviso) return <div className={TARJETA}><p role={error ? 'alert' : 'status'} className="p-4 text-[length:var(--pn-letra,0.8125rem)] text-muted-foreground">{aviso}</p></div>;

  return (
    <div className={TARJETA}>
      <table className="w-full table-fixed text-[length:var(--pn-letra,0.8125rem)]">
        <thead className={ENCABEZADO_TABLA}>
          <tr><th className="w-[28%] px-4 py-1.5">Fecha</th><th className="px-2 py-1.5">Recurso</th><th className="w-[30%] px-4 py-1.5">Cambios</th></tr>
        </thead>
        <tbody>
          {entradas!.slice(0, filas).map(e => (
            <tr key={e.id} className="border-t border-border align-top">
              <td className="px-4 py-2 text-muted-foreground">{e.cuando}</td>
              <td className="break-words px-2 py-2 text-foreground">
                {e.titulo}{e.objeto ? `: ${e.objeto}` : ''}
                <span className="block text-muted-foreground">{e.quien}</span>
              </td>
              <td className="break-words px-4 py-2 text-muted-foreground">
                {e.lineas.length === 0 ? 'Sin valor' : e.lineas.map(l => (
                  <span key={l.campo} className="block">{l.campo}: {[l.antes, l.despues].filter(Boolean).join(' → ')}</span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
