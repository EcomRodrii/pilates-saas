import { useState } from 'react';
import { Icono } from '@/components/student/ui/Icono';
import type { OpcionDeClase } from '@/lib/reservar/opciones-de-clase';
import { precioDeCuota } from '@/lib/student/como-se-paga';
import { euros } from '@/lib/student/formato';

const titulo = (o: OpcionDeClase) => (o.tipo === 'prueba' ? 'Tu primera clase' : o.nombre);

const precio = (o: OpcionDeClase) =>
  o.agotada ? 'Completa' : o.gratis ? 'Gratis' : o.tipo === 'cuota' ? precioDeCuota(o.importe, o.meses ?? 1) : euros(o.importe);

/** Qué trae y cómo se cobra. De una cuota no se dicen sesiones: puede tener topes que aquí no viajan. */
export function detalleDeOpcion(o: OpcionDeClase): string {
  if (o.agotada) return o.conEspera ? 'Ahora no quedan plazas. Puedes pedir aviso.' : 'Ahora no quedan plazas.';
  const partes =
    o.tipo === 'suelta' ? ['1 clase']
    : o.tipo === 'prueba' ? ['Solo una vez']
    : o.tipo === 'cuota' ? [`Se renueva sola: ${(o.meses ?? 1) > 1 ? `se cobra cada ${o.meses} meses` : 'se cobra cada mes'}`]
    : [
        `${o.sesiones} ${o.sesiones === 1 ? 'clase' : 'clases'}`,
        `${euros(o.precioPorClase)}/clase`,
        o.ahorroPct ? `ahorras un ${o.ahorroPct} %` : null,
        o.validezDias ? `caduca a los ${o.validezDias} días` : null,
      ];
  if (o.matricula) partes.push(`matrícula ${euros(o.matricula)}`);
  return partes.filter(Boolean).join(' · ');
}

/** Las que se ven de entrada, como la referencia: cinco y «Ver todo». */
const A_LA_VISTA = 5;
/** Lo que cabe de un nombre en su píldora sin cortarse, en letras; las mayúsculas ocupan más. «Ver todo» lo enseña entero. */
const CABEN = 17;
const seCorta = (nombre: string) => [...nombre].reduce((n, c) => n + (c !== c.toLowerCase() ? 1.35 : 1), 0) > CABEN;

/**
 * Las membresías con las que se puede venir, en píldoras como la referencia: nombre y precio. Un nombre largo se corta con
 * «…» y «Ver todo» las enseña todas enteras. Lo que trae la elegida se lee en el «Desglose del precio»; un lector de
 * pantalla lo oye en cada una. Solo elige: ni cobra ni confirma.
 *
 * Lo que se compra de entrada es la clase, no una membresía: la clase suelta es una píldora más, la última, y no se marca
 * hasta que ella toca una (así vuelve a la suelta después de mirar un bono).
 */
export function SelectorDeOpciones({ opciones, elegida, onElegir, ocupado = false }: {
  opciones: readonly OpcionDeClase[];
  elegida: string | null;
  onElegir: (planId: string) => void;
  ocupado?: boolean;
}) {
  const [todas, setTodas] = useState(false);
  const [tocada, setTocada] = useState(false);
  const suelta = opciones.find((o) => o.tipo === 'suelta');
  const enOrden = suelta ? [...opciones.filter((o) => o !== suelta), suelta] : opciones;
  // La elegida y la clase suelta no se esconden nunca detrás de «Ver todo».
  const cortas = enOrden.filter((o, i) => i < (suelta ? A_LA_VISTA - 1 : A_LA_VISTA) || o === suelta || o.planId === elegida);
  const hayMas = opciones.length > cortas.length || opciones.some((o) => seCorta(titulo(o)));
  return (
    <div role="radiogroup" aria-label="Cómo vienes a esta clase" className="reserva__chips opciones-pago" data-todas={todas ? '' : undefined}>
      {(todas ? enOrden : cortas).map((o) => (
        <label key={o.planId} className="reserva__chip" data-plan={o.planId} data-elegida={elegida === o.planId && (tocada || o !== suelta) ? '' : undefined}>
          <input type="radio" name="opcion-clase" value={o.planId} checked={elegida === o.planId} disabled={ocupado}
            onChange={() => { setTocada(true); onElegir(o.planId); }} />
          <span className="reserva__chip-nombre">{titulo(o)}</span>
          <span className="reserva__chip-precio t-num">{precio(o)}</span>
          <span className="sr-only">{detalleDeOpcion(o)}</span>
        </label>
      ))}
      {hayMas && !todas && (
        <button type="button" className="reserva__chip" disabled={ocupado} onClick={() => setTodas(true)}>
          Ver todo <Icono nombre="flecha-derecha" tamano={16} aria-hidden />
        </button>
      )}
    </div>
  );
}
