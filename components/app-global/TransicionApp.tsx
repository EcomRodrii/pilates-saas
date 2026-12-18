'use client';

// El movimiento entre pantallas de la app de la alumna, como la referencia: al entrar en una pantalla se desliza desde
// la derecha, al volver se va por donde vino, y entre las secciones de un estudio se desliza hacia su lado. Las cuatro
// pestañas de abajo cambian en seco. View Transitions (React `<ViewTransition>`): anima fotos de la pantalla, así que no
// deja ningún `transform` puesto que descoloque las hojas fijas. Donde no hay soporte, se cambia sin animar.
import { ViewTransition, useState } from 'react';
import { usePathname } from 'next/navigation';
import { pasoEntre, type Paso } from '@/lib/student/transicion';
import { useCapaNueva } from '@/lib/student/use-capa-nueva';
import './transicion.css';

export function TransicionApp({ children }: { children: React.ReactNode }) {
  const ruta = usePathname();
  const nueva = useCapaNueva(); // con la capa apagada, la app se queda como estaba
  const [nav, setNav] = useState<{ ruta: string; paso: Paso }>({ ruta, paso: 'none' });
  // Ajuste durante el render: la clase tiene que estar puesta en el mismo cambio que pinta la pantalla nueva.
  if (nav.ruta !== ruta) setNav({ ruta, paso: pasoEntre(nav.ruta, ruta) });
  return (
    <ViewTransition default="none" update={nueva ? nav.paso : 'none'}>
      <div className="app-pantalla">{children}</div>
    </ViewTransition>
  );
}
