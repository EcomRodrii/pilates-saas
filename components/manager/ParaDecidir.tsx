'use client';

// «Para decidir», lo primero de la portada para quien lleva el estudio: lo mismo que espera en el Inicio del panel,
// con sus palabras. Tres a la vista; el resto, al pedirlo. Si no se puede leer no sale: el día se ve igual.

import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { useManager } from './contexto';
import { Seccion } from './piezas';
import { EMPUJE } from './recorrido';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { leerDecidir } from '@/lib/gestion/cliente-negocio';
import { useLectura } from '@/lib/gestion/use-lectura';
import { destinoDecidir, visibleEnLaApp } from '@/lib/gestion/decidir';

const A_LA_VISTA = 3;

export function ParaDecidir() {
  const { sesion, alCaducar } = useManager();
  const enLaApp = useAppManager();
  const { datos } = useLectura({ sesion, que: 'decidir', cargar: leerDecidir, alCaducar });
  const [todas, setTodas] = useState(false);
  const lineas = (datos ?? []).filter((l) => !enLaApp || visibleEnLaApp(l));
  if (lineas.length === 0) return null;
  const ocultas = todas ? 0 : lineas.length - A_LA_VISTA;

  return (
    <div className="gm-aparece">
      <Seccion titulo="Para decidir" contador={lineas.reduce((n, l) => n + l.n, 0)}>
        {(ocultas > 0 ? lineas.slice(0, A_LA_VISTA) : lineas).map((l) => {
          const { href, fuera } = destinoDecidir(l, sesion.capacidades);
          const texto = <><span className="gm-marca" aria-hidden /><span className="gm-fila-centro"><span className="gm-decision">{l.texto}</span></span></>;
          const flecha = <ChevronRight aria-hidden className="gm-chevron" size={18} />;
          return (
            <li key={l.id}>
              {!fuera ? <Link href={href} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">{texto}{flecha}</Link>
                : enLaApp ? <div className="gm-fila">{texto}</div>
                  : <a href={href} className="gm-fila gm-fila-boton">{texto}{flecha}</a>}
            </li>
          );
        })}
        {ocultas > 0 && <li><button type="button" className="gm-fila gm-fila-boton gm-fila-resto" onClick={() => setTodas(true)}>Ver {ocultas} más</button></li>}
      </Seccion>
    </div>
  );
}
