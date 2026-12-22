'use client';

// «Cuenta y seguridad» (/mi-perfil). Ruta propia y no una pestaña de Configuración,
// que está bloqueada para varios roles: la cuenta propia la gestiona cualquier rol
// del panel.
//
// La instructora ya no: Tentare Core se retiró (14-sep-2026) y su perfil,
// disponibilidad, ausencias y estudios están en la app del estudio.

import { BloqueoManager } from '@/components/app-manager/BloqueoManager';
import { useCallback, useEffect, useState } from 'react';
import { Toast, useToast, type MostrarToast } from '@/components/ui/toast';
import { BloqueSuscripcion } from '@/components/configuracion/bloque-suscripcion';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/db/supabase';
import { pasosSeguridad, type ActividadCuenta, type SesionAbierta } from '@/lib/auth/cuenta-seguridad-reglas';
import { NivelSeguridad } from './_components/nivel-seguridad';
import { InformacionCuenta } from './_components/informacion-cuenta';
import { MetodosAcceso } from './_components/metodos-acceso';
import { Dispositivos } from './_components/dispositivos';
import { Actividad } from './_components/actividad';
import { TuTrabajo } from './_components/tu-trabajo';

interface Seguridad { sesiones: SesionAbierta[] | null; actividad: ActividadCuenta[] | null }

export default function MiPerfilPage() {
  const { message: toastMsg, variant: toastVariant, show, showError, dismiss: dismissToast } = useToast();
  // Las dos mitades de un error en rojo: el `{ variant: 'error' }` de quien
  // avisa y el `variant` del <Toast>. Con solo la primera, sigue saliendo verde.
  const showToast: MostrarToast = useCallback(
    (mensaje, opciones) => { if (opciones?.variant === 'error') showError(mensaje); else show(mensaje); },
    [show, showError],
  );
  const { user } = useAuth();
  // `null` mientras se lee: ni se afirma que falte ni que esté.
  const [dosPasos, setDosPasos] = useState<boolean | null>(null);
  // Cambiar la contraseña olvida los dispositivos de confianza: su lista se relee.
  const [version, setVersion] = useState(0);
  const [seguridad, setSeguridad] = useState<Seguridad | undefined>(undefined);

  const leer = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const datos = await fetch('/api/auth/cuenta-seguridad', { headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null)).catch(() => null) as Partial<Seguridad> | null;
    setSeguridad({
      sesiones: Array.isArray(datos?.sesiones) ? datos.sesiones : null,
      actividad: Array.isArray(datos?.actividad) ? datos.actividad : null,
    });
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- setState tras await, no en cascada
  useEffect(() => { void leer(); }, [leer]);

  const google = !!user?.identities?.some(i => i.provider === 'google');

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6">
      <h1 className="text-[20px] font-semibold text-foreground">Cuenta y seguridad</h1>
      {dosPasos !== null && <NivelSeguridad pasos={pasosSeguridad({ dosPasos, google })} />}
      <InformacionCuenta showToast={showToast} />
      <TuTrabajo />
      <MetodosAcceso onDosPasos={setDosPasos} onCambio={() => { setVersion(v => v + 1); void leer(); }} />
      <Dispositivos key={version} sesiones={seguridad?.sesiones} dosPasos={dosPasos === true} onCambio={() => void leer()} />
      {seguridad?.actividad && <Actividad actividad={seguridad.actividad} />}
      <BloqueSuscripcion />
      <BloqueoManager />
      {toastMsg && <Toast message={toastMsg} variant={toastVariant} onDismiss={dismissToast} />}
    </div>
  );
}
