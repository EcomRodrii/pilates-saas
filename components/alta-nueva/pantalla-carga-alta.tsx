'use client';

// La espera entre /crear-estudio y la bienvenida: la MISMA pantalla que se acaba de ver («… ya existe»), quieta, mientras
// el panel resuelve la sesión y el estudio (lib/alta/alta-en-curso.ts). Entre las dos solo cambia la página, no lo que se ve.

import { EscenaAlta } from './foco/escena-alta';
import { MarcoAlta } from './foco/marco-alta';
import { PantallaCreada } from './foco/registro';
import type { Paso } from './foco/use-paso';

/** Ya ha entrado: nada se vuelve a mover. */
const QUIETA: Paso = { fase: '', dir: 1, vuelta: 0 };

export function PantallaCargaAlta({ nombre }: { nombre: string }) {
  return (
    <div className="al-quieta">
      <MarcoAlta
        screen="preparando-estudio" pantalla="creada" paso={QUIETA} indice={1}
        escena={<EscenaAlta vista="inicio" vuelta={0} datos={{ nombre }} />}
        mensajeWhatsApp={`Hola, soy de ${nombre} y estoy poniendo en marcha Tentare:`}
      >
        <PantallaCreada paso={QUIETA} nombre={nombre} plan={null} preparando />
      </MarcoAlta>
    </div>
  );
}
