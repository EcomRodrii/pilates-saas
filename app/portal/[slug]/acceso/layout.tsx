'use client';

import { useEstudio } from '@/components/student/contexto';
import { usePathname } from 'next/navigation';
import { EntradaEstudio } from '@/components/student/acceso/EntradaEstudio';
import { useEffect } from 'react';
import { estiloBarraDeEstado } from '@/lib/nativo/puente';
import { tintaBarraDeEstado } from '@/lib/nativo/barra-de-estado';
import { estiloPorId } from '@/lib/student/apariencia';

/**
 * Marco de acceso: el de `EntradaEstudio` (foto a pantalla completa, logo y
 * tarjeta oscura) para TODAS las pantallas de `/acceso/*`. El tema ya viene
 * inyectado en servidor desde el layout de `/portal/[slug]`.
 */
export default function AccesoLayout({ children }: { children: React.ReactNode }) {
  const { estudio } = useEstudio();
  // Arriba va SIEMPRE la portada oscura: en la app de iOS, hora y batería en
  // claro. Al salir, como corresponda al fondo del estudio.
  const fondoOscuro = estiloPorId(estudio.apariencia.estilo).oscuro === true;
  useEffect(() => {
    void estiloBarraDeEstado(tintaBarraDeEstado({ fondoOscuro, sobreFoto: true }));
    return () => { void estiloBarraDeEstado(tintaBarraDeEstado({ fondoOscuro })); };
  }, [fondoOscuro]);

  // La frase del estudio solo en la pantalla de entrar; en las demás manda lo que hay que hacer.
  const enLaPuerta = usePathname()?.endsWith('/acceso/login') === true;

  return (
    <div className="st-auth">
      <style>{`
        .st-auth{min-height:100dvh;display:flex;flex-direction:column;background:var(--background)}
        .st-auth-body{flex:1;width:100%}
      `}</style>

      <div className="st-auth-body">
        <EntradaEstudio titular={enLaPuerta}>{children}</EntradaEstudio>
      </div>
      {/* El anfitrión de las hojas (`Sheet`), como el de `StudentShell`: dentro
          de `.student-app` para que la hoja lleve el kit y los colores del
          estudio. Sin él caía a `document.body` y salía sin una regla de estilo
          (la hoja con la privacidad del estudio en «Tus datos»). */}
      <div id="student-portal-host" />
    </div>
  );
}
