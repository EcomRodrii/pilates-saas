'use client';

// Falla UNA pantalla de Manager: se dice en su sitio y la barra de abajo sigue ahí para irse a otra. Sin esto, el fallo
// subía a `app/global-error.tsx`, que sustituye la app entera por la pantalla oscura de la web y no deja salir de ella.
// Lo que falle en el propio marco (`ShellManager`) sigue llegando allí: un `error.tsx` no recoge el layout de su segmento.

import { useEffect } from 'react';
import { Pantalla, Vacio } from '@/components/manager/piezas';
import { capturarExcepcion } from '@/lib/sentry-cliente';
import { useRecargaPorVersion } from '@/lib/student/usar-recarga-por-version';

export default function ErrorManager({ error, retry, reset }: { error: Error & { digest?: string }; retry?: () => void; reset: () => void }) {
  // Sin esta línea no llegaría a Sentry: solo reporta `global-error`, y aquí ya no se monta. Sin datos de nadie.
  useEffect(() => { capturarExcepcion(error, { tags: { area: 'manager' }, extra: { digest: error.digest } }); }, [error]);
  useRecargaPorVersion(error);

  return (
    <Pantalla>
      <Vacio titulo="No hemos podido abrir esta pantalla" texto="Vuelve a intentarlo, o sigue desde la barra de abajo.">
        <button type="button" className="gm-boton" onClick={() => (retry ?? reset)()}>Reintentar</button>
      </Vacio>
    </Pantalla>
  );
}
