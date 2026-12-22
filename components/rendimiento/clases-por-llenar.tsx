'use client';

// Las clases con sitio que el motor ha marcado: la tarjeta corta del Resumen y la tabla de
// Oportunidades. «Invitar» abre la lista de esa clase (invitar.tsx); aquí no se envía nada.
import { useCoincideMedio } from '@/lib/hooks/use-coincide-medio';
import type { ClasePorLlenar } from '@/lib/crecimiento/resumen-servidor';
import { BOTON_FILA, CABECERA_TABLA, CELDA, Insignia, Plazas, cuandoEs } from './piezas';

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que ya se ha hecho con esa clase, si se ha hecho algo. */
export function textoInvitadas(c: Pick<ClasePorLlenar, 'invitadas' | 'reservaron'>): string | null {
  if (c.invitadas === 0) return null;
  const invitadas = plural(c.invitadas, 'invitación enviada', 'invitaciones enviadas');
  return c.reservaron > 0 ? `${invitadas} · ${plural(c.reservaron, 'reserva', 'reservas')}` : invitadas;
}

function BotonInvitar({ clase: c, onInvitar }: { clase: ClasePorLlenar; onInvitar: (c: ClasePorLlenar) => void }) {
  return (
    <button type="button" className={BOTON_FILA} onClick={() => onInvitar(c)} aria-label={`Invitar a ${c.nombre}, ${cuandoEs(c.inicio)}`}>
      {c.invitadas > 0 ? 'Invitar a más' : 'Invitar'}
    </button>
  );
}

export function ListaClases({ clases, onInvitar, conDonde }: { clases: readonly ClasePorLlenar[]; conDonde?: boolean; onInvitar: (c: ClasePorLlenar) => void }) {
  return (
    <ul className="divide-y divide-border">
      {clases.map(c => (
        <li key={c.sesionId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0 flex-1 basis-44">
            <p className="text-[13.5px] font-semibold text-foreground">{c.nombre} · {cuandoEs(c.inicio)}</p>
            {conDonde && c.donde && <p className="text-[12.5px] text-muted-foreground">{c.donde}</p>}
            <p className="text-[12.5px] text-muted-foreground">
              {c.reservadas} de {c.aforo} reservadas{c.encajan !== null && c.encajan > 0 && ` · ${plural(c.encajan, 'encaja', 'encajan')}`}
            </p>
          </div>
          <Plazas reservadas={c.reservadas} aforo={c.aforo} />
          {c.invitadas > 0 && <Insignia tono="exito" punto>En marcha</Insignia>}
          <BotonInvitar clase={c} onInvitar={onInvitar} />
        </li>
      ))}
    </ul>
  );
}

export function TablaClases({ clases, onInvitar }: { clases: readonly ClasePorLlenar[]; onInvitar: (c: ClasePorLlenar) => void }) {
  // En el móvil, «Invitar» quedaría fuera de la vista: la misma información, en lista.
  const movil = useCoincideMedio('(max-width: 639px)');
  if (movil) return <div className="border-t border-border px-4 py-3"><ListaClases clases={clases} onInvitar={onInvitar} conDonde /></div>;
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[680px] text-[13px]">
        <thead>
          <tr className={CABECERA_TABLA}>
            <th scope="col" className={CELDA}>Clase</th>
            <th scope="col" className={CELDA}>Cuándo</th>
            <th scope="col" className={CELDA}>Reservadas</th>
            <th scope="col" className={CELDA}>Encajan</th>
            <th scope="col" className={CELDA}><span className="sr-only">Invitar</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {clases.map(c => (
            <tr key={c.sesionId}>
              <th scope="row" className={`${CELDA} text-left font-normal`}>
                <span className="block font-semibold text-foreground">{c.nombre}</span>
                {c.donde && <span className="block text-[12.5px] text-muted-foreground">{c.donde}</span>}
              </th>
              <td className={`${CELDA} whitespace-nowrap text-foreground`}>{cuandoEs(c.inicio)}</td>
              <td className={CELDA}>
                <span className="flex items-center gap-2.5 tabular-nums text-foreground"><Plazas reservadas={c.reservadas} aforo={c.aforo} />{c.reservadas}/{c.aforo}</span>
                <span className="block text-[12.5px] text-muted-foreground">{plural(c.libres, 'plaza libre', 'plazas libres')}</span>
              </td>
              <td className={`${CELDA} tabular-nums text-foreground`}>{c.encajan ?? '—'}</td>
              <td className={`${CELDA} text-right`}>
                <BotonInvitar clase={c} onInvitar={onInvitar} />
                {textoInvitadas(c) && <span className="mt-1 block text-[12px] text-muted-foreground">{textoInvitadas(c)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
