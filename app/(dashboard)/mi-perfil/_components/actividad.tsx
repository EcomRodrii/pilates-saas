'use client';

import { ShieldCheck } from 'lucide-react';
import { textoActividad, type ActividadCuenta } from '@/lib/auth/cuenta-seguridad-reglas';
import { Bloque, Fila, fechaHora } from './piezas';

export function Actividad({ actividad }: { actividad: ActividadCuenta[] }) {
  return (
    <Bloque titulo="Actividad de seguridad" frase="Cambios en cómo se entra a tu cuenta, de los últimos 12 meses."
      pie="Si ves un cambio que no has hecho tú, cambia tu contraseña, cierra las demás sesiones y escribe a soporte@tentare.app.">
      {actividad.length === 0 ? (
        <p className="py-3 text-[13px] text-muted-foreground">Sin cambios anotados. Aquí aparecerán los de contraseña, email, verificación en dos pasos y Google.</p>
      ) : (
        <ul className="divide-y divide-border">
          {actividad.map((a, i) => (
            <li key={`${a.en}-${i}`}><Fila icono={<ShieldCheck size={16} />} titulo={textoActividad(a)} detalle={fechaHora(a.en)} /></li>
          ))}
        </ul>
      )}
    </Bloque>
  );
}
