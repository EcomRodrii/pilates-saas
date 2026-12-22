'use client';

import { Tarjeta } from '@/components/rendimiento/piezas';

// "Mientras dormías" (Bible doc 4 §): solo hechos verificados — si la ventana
// está vacía, la sección se omite (nunca "no hice nada" ni relleno inventado).
export function WhileYouSlept({ items }: { items: { icono: string; texto: string; verificadoPor: string }[] }) {
  if (items.length === 0) return null;

  return (
    <Tarjeta titulo="Mientras dormías, esto es lo que hice" id="mientras-dormias-titulo" sub="Cosas de rutina que ya no tienes que tocar.">
      <ul className="flex flex-col gap-2.5">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[13px] leading-snug text-foreground">
            <span className="mt-0.5 shrink-0" style={{ color: 'var(--success)' }} aria-hidden>{item.icono}</span>
            <span title={item.verificadoPor}>{item.texto}</span>
          </li>
        ))}
      </ul>
    </Tarjeta>
  );
}
