'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { abrirEnSafari } from '@/lib/nativo/puente';
import { supabase } from '@/lib/db/supabase';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';
import { navegoDesdeFueraHaceNada } from '@/lib/nativo/navegacion-desde-fuera';
import { URL_ALTA_WEB } from '@/lib/app-manager/reglas';
import { useAppManager } from './RaizAppManager';

/** Las dos salidas de la portada. En la web son dos enlaces; en la app iOS se vuelve a Manager y el alta se abre en Safari. */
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
      <Link href={enApp ? `/login?destino=${INICIO_MANAGER}` : '/login'} className="pm-boton pm-claro">Iniciar sesión</Link>
      {enApp
        ? <button type="button" className="pm-boton" onClick={() => void abrirEnSafari(URL_ALTA_WEB)}>Crear mi estudio</button>
        : <Link href="/crear-estudio" className="pm-boton">Crear mi estudio</Link>}
    </>
  );
}
