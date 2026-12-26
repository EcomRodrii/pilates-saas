'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { supabase } from '@/lib/db/supabase';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';
import { navegoDesdeFueraHaceNada } from '@/lib/nativo/navegacion-desde-fuera';
import { useAppManager } from './RaizAppManager';

/** Las salidas de la portada: entrar y, solo en la web, crear el estudio (en la app no hay alta: ver lib/app-manager/reglas.ts). */
export function BotonesPortada() {
  const enApp = useAppManager();

  // Con la sesión ya puesta, la app no vuelve a preguntar. Si la ha abierto un aviso, manda su pantalla.
  useEffect(() => {
    if (!enApp) return;
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session && !navegoDesdeFueraHaceNada()) window.location.replace(INICIO_MANAGER);
    });
  }, [enApp]);

  return (
    <>
      {/* También en la web: sin el destino, el login deja en el panel a quien ha venido por Manager. */}
      <Link href={`/login?destino=${INICIO_MANAGER}`} className="pm-boton pm-claro">Iniciar sesión</Link>
      {!enApp && <Link href="/crear-estudio" className="pm-boton">Crear mi estudio</Link>}
    </>
  );
}
