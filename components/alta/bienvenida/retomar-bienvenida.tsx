'use client';

// Quien creó su estudio y cerró antes de terminar: el panel le pone delante lo que le quedaba (su plan y «¿Cómo podemos
// ayudarte?»). Lo monta el marco del panel (components/layout/dashboard-shell.tsx), solo a la propietaria y hasta que se sella.

import { useCallback, useState } from 'react';
import { leerIntencion } from '@/lib/alta/intencion-plan';
import { usePathname, useRouter } from 'next/navigation';
import { useStudio } from '@/lib/studio-context';
import { dbUpdateStudio } from '@/lib/supabase-data';
import type { Studio } from '@/lib/types';
import { useEstadoAlta } from '@/lib/alta/estado-cliente';
import { tarjetaDePlan } from '@/lib/alta/bienvenida';
import { esMovilDelEquipo } from '@/lib/gestion/direcciones';
import { cambiarPantalla } from './cambiar-pantalla';
import { Marco } from './piezas';
import { PantallaNecesidades, PantallaPlan } from './pantallas-estudio';
import { usePlanDeLaWeb } from './use-plan-de-la-web';
import { useTerminarAlta, type PasoFinal } from './use-terminar-alta';

const DUDA = 'Hola, acabo de crear mi estudio en Tentare y tengo una duda:';

export function RetomarBienvenida({ studio }: { studio: Studio }) {
  const { reflejarStudioGuardado } = useStudio();
  const router = useRouter();
  const pathname = usePathname();
  const estadoAlta = useEstadoAlta(studio.id, true);
  const [paso, setPaso] = useState<PasoFinal>('plan');
  // Sin saber si su plan empieza gratis no se le enseña ninguno: se pasa a la siguiente. (La columna admite vacío: es el inicial.)
  const inicial = studio.plan !== 'ESTUDIO' && studio.plan !== 'CADENA';
  const pantalla: PasoFinal = estadoAlta === null && inicial ? 'ayuda' : paso;
  const cargando = estadoAlta === undefined && inicial;

  // El que eligió en la web solo cuenta si nació en Founding gratis y no tiene ya uno de pago.
  const [deAntes] = useState(() => leerIntencion());
  const plan = usePlanDeLaWeb(deAntes, inicial && estadoAlta?.foundingGratis === true);

  const seguir = useCallback((cambios: Partial<Studio>) => {
    // En el teléfono el panel es Tentare Manager, que es otra página.
    // Quien venía a un sitio concreto (el correo lleva a /calendario?primera=1) sigue yendo allí.
    const aInicio = pathname === '/dashboard' || pathname === '/primeros-pasos';
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- página entera a propósito: en el teléfono, /dashboard es Tentare Manager, que es otra página.
    if (aInicio && esMovilDelEquipo(navigator.userAgent)) { window.location.href = '/dashboard'; return; }
    if (pathname === '/primeros-pasos') router.replace('/dashboard');
    reflejarStudioGuardado(cambios);
  }, [pathname, router, reflejarStudioGuardado]);

  const fin = useTerminarAlta({
    nombreEstudio: studio.nombre, guardar: dbUpdateStudio, seguir, pago: plan.pago, yaElegidas: studio.onbPrioridad, visible: cargando ? null : pantalla, retomado: true,
  });

  if (fin.entrando) return <div className="bz" data-pantalla="ayuda"><div className="bz-lienzo"><span>{studio.nombre}</span></div></div>;
  return (
    <Marco
      pantalla={pantalla} mensajeAyuda={DUDA} ocupado={fin.ocupado}
      onVolver={pantalla === 'ayuda' && !(estadoAlta === null && inicial) ? () => void cambiarPantalla(() => setPaso('plan')) : undefined}
      onOmitir={cargando ? undefined : pantalla === 'plan' ? () => { plan.decidir(false); void cambiarPantalla(() => setPaso('ayuda')); } : () => void fin.terminar('omitida')}
    >
      {cargando ? <><div className="bz-texto" /><div className="bz-tarjeta bz-espera"><i className="bz-rueda" data-suelta="" role="status" aria-label="Cargando" /></div></>
        : pantalla === 'plan'
          ? <PantallaPlan tarjeta={inicial ? plan.tarjeta : tarjetaDePlan(studio.plan, { gratis: false })} ocupado={fin.ocupado} onSeguir={() => { plan.decidir(true); void cambiarPantalla(() => setPaso('ayuda')); }} />
          : <PantallaNecesidades elegidas={fin.elegidas} onElegir={fin.elegir} estado={fin.estado} aviso={fin.aviso} onSeguir={() => void fin.terminar('terminada')} />}
    </Marco>
  );
}
