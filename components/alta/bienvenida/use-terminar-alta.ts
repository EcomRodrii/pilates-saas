'use client';

// Las dos últimas pantallas del alta: su plan y «¿Cómo podemos ayudarte?». Las usan el registro (/crear-estudio), que acaba de
// crear el estudio, y el panel, para quien cerró antes de terminar (`retomar-bienvenida.tsx`). Aquí se guarda lo elegido, se
// sella `bienvenida_vista_en` y se entra al panel.

import { useCallback, useEffect, useRef, useState } from 'react';
import { necesidadesElegidas, NECESIDADES, type Necesidad } from '@/lib/alta/bienvenida';
import { olvidarIntencion } from '@/lib/alta/intencion-plan';
import { apuntarAltaTerminada } from '@/lib/alta/embudo-cliente';
import { empezarEntrada, prepararEntrada } from '@/lib/alta/entrada-panel';
import type { ResultadoEscritura } from '@/lib/errores';
import type { Studio } from '@/lib/types';
import { capturarEvento } from '@/lib/posthog-cliente';
import { capturarExcepcion } from '@/lib/sentry-cliente';
import { conMenosMovimiento } from '@/components/alta-nueva/foco/use-paso';
import { cambiarPantalla } from './cambiar-pantalla';
import type { EstadoBoton } from './boton';

export type PasoFinal = 'plan' | 'ayuda';
const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function useTerminarAlta({ nombreEstudio, guardar, seguir, pago, yaElegidas, visible, retomado = false }: {
  nombreEstudio: string;
  /** ⚠️ Escribe en la base de datos y NADA más: si el panel se enterase aquí, quitaría la bienvenida a media animación. */
  guardar: (cambios: Partial<Studio>) => Promise<ResultadoEscritura>;
  /** Todo guardado y el dibujo de la entrada puesto: ir al panel. */
  seguir: (cambios: Partial<Studio>) => void;
  /** Eligió un plan de pago (en la web o en «su plan»): al terminar se va a confirmarlo, no al panel. */
  pago?: string | null;
  yaElegidas?: readonly string[] | null;
  /** La pantalla que se está viendo, o `null` si todavía no ha llegado aquí. */
  visible: PasoFinal | null;
  retomado?: boolean;
}) {
  const [elegidas, setElegidas] = useState<Necesidad[]>(() => necesidadesElegidas(yaElegidas));
  const [estado, setEstado] = useState<EstadoBoton>('quieto');
  const [aviso, setAviso] = useState('');
  const [entrando, setEntrando] = useState(false);
  const enMarcha = useRef(false);

  // El embudo de la bienvenida (la lista de eventos es cerrada, lib/analytics-navegador.ts): una vez por pantalla.
  const vistas = useRef(new Set<PasoFinal>());
  useEffect(() => {
    if (!visible || vistas.current.has(visible)) return;
    if (vistas.current.size === 0) { capturarEvento('bienvenida_iniciada'); prepararEntrada(); }
    vistas.current.add(visible);
    capturarEvento('bienvenida_paso', { paso: `nueva_${visible}`, n: visible === 'plan' ? 1 : 2, total: 2, retomado });
  }, [visible, retomado]);

  const elegir = useCallback((n: Necesidad) => {
    setElegidas((v) => (v.includes(n) ? v.filter((x) => x !== n) : NECESIDADES.filter((x) => x === n || v.includes(x))));
  }, []);

  const terminar = useCallback(async (salida: 'terminada' | 'omitida') => {
    if (enMarcha.current) return;
    enMarcha.current = true;
    setAviso('');
    setEstado('gira');
    // De una vez: lo que eligió y el sello. «Omitir» no borra lo que hubiera elegido otro día.
    const cambios: Partial<Studio> = {
      bienvenidaVistaEn: new Date().toISOString(),
      ...(salida === 'terminada' && elegidas.length > 0 ? { onbPrioridad: elegidas } : {}),
    };
    const res = await guardar(cambios).catch((e: unknown): ResultadoEscritura => ({ ok: false, error: e instanceof Error ? e.message : '' }));
    if (!res.ok) {
      enMarcha.current = false;
      setEstado('quieto');
      capturarExcepcion(new Error(res.error || 'No se pudo sellar bienvenida_vista_en'), { tags: { area: 'onboarding' } });
      setAviso('No hemos podido guardarlo. Revisa tu conexión y vuelve a pulsar.'); // toast-no-es-error: sale escrito en la propia pantalla (`bz-aviso`), no en un toast
      return;
    }
    apuntarAltaTerminada();
    olvidarIntencion(); // ya va en `pago`: que otro día no le vuelva a llevar
    capturarEvento(salida === 'terminada' ? 'bienvenida_completada' : 'bienvenida_saltada', { destino: `nueva_${salida}` });
    if (pago) { window.location.href = pago; return; }
    setEstado('listo');
    await espera(conMenosMovimiento() ? 0 : 420);
    await cambiarPantalla(() => setEntrando(true), 'panel');
    await espera(conMenosMovimiento() ? 0 : 250);
    empezarEntrada(nombreEstudio);
    seguir(cambios);
  }, [elegidas, guardar, seguir, pago, nombreEstudio]);

  return { elegidas, elegir, estado, aviso, entrando, terminar, ocupado: estado !== 'quieto' };
}
