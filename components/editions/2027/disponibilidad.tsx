import type { Disponibilidad as D, Dispositivo } from '@/lib/editions/2027/contenido';
import { EN } from '@/lib/editions/2027/etiquetas';

function texto(d: D): string {
  if (d.tipo === 'todos') return 'Para todos los estudios';
  if (d.tipo === 'app-store') return 'Ya en el App Store';
  if (d.tipo === 'activa') return 'Lo activas tú';
  return d.tipo === 'beta' ? 'Beta' : 'Próximamente';
}

/** Quién tiene cada novedad, si hay que encenderla y dónde se usa. Sin adornos. */
export function Disponibilidad({ d, en, plan }: { d: D; en: Dispositivo[]; plan?: string }) {
  return (
    <div className="fe-disp" data-tipo={d.tipo}>
      <p><b>{plan && d.tipo === 'todos' ? 'Según tu plan' : texto(d)}</b>{'donde' in d && <> · {d.donde}</>}</p>
      <p className="fe-disp-en">{en.map((x) => EN[x]).join(' · ')}</p>
      {plan && <p>{plan}</p>}
    </div>
  );
}
