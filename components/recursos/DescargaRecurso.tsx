'use client';

import { useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useCaptcha, ERROR_CAPTCHA } from '@/components/auth/turnstile-widget';
import { captchaGastado } from '@/lib/auth/captcha-usado';
import { CAMPO_TRAMPA } from '@/lib/auth/trampa-bots';
import { EMAIL_VALIDO, TEXTO_CONSENTIMIENTO_NOVEDADES } from '@/lib/recursos/descargas';
import { capturarEvento } from '@/lib/posthog-cliente';

// El recuadro «descárgala a cambio del email» de una guía (lib/recursos/descargas.ts).
//
// ⚠️ La casilla de novedades va SIN marcar y aparte del botón: descargar no es
// consentir. Su texto sale de la misma constante que guarda el servidor, para
// que lo guardado sea exactamente lo que se enseñó.
//
// Sus estilos (`.blg-descarga`) están en blog.css. `enBanda` es la versión sin caja del pie de las guías y del listado.

type Estado =
  | { tipo: 'libre' }
  | { tipo: 'enviando' }
  | { tipo: 'enviado'; email: string; novedades: boolean }
  | { tipo: 'error'; mensaje: string };

const FALLO_RED = 'No hemos podido enviártela. Revisa tu conexión y vuelve a intentarlo.';

export function DescargaRecurso(props: { recurso: string; formato: string; llamada: string; promesa: string; enBanda?: boolean }) {
  const id = useId();
  const { widget: captcha, pedirToken } = useCaptcha();
  const [email, setEmail] = useState('');
  const [estudio, setEstudio] = useState('');
  const [novedades, setNovedades] = useState(false);
  const [trampa, setTrampa] = useState('');
  const [estado, setEstado] = useState<Estado>({ tipo: 'libre' });

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (estado.tipo === 'enviando') return;
    const limpio = email.trim();
    if (!EMAIL_VALIDO.test(limpio)) {
      setEstado({ tipo: 'error', mensaje: 'Escribe un email válido.' });
      return;
    }
    // El estado de carga va ANTES del captcha: el token tarda segundos en
    // llegar, y sin esto el botón parece muerto y se pulsa dos veces.
    setEstado({ tipo: 'enviando' });
    const token = await pedirToken().catch(() => null);
    if (token === null) {
      setEstado({ tipo: 'error', mensaje: ERROR_CAPTCHA });
      return;
    }
    try {
      const res = await fetch('/api/public/descargas', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          recurso: props.recurso,
          email: limpio,
          estudio: estudio.trim(),
          novedades,
          captcha: token,
          [CAMPO_TRAMPA]: trampa,
        }),
      });
      if (res.ok) {
        setEstado({ tipo: 'enviado', email: limpio, novedades });
        capturarEvento('recurso_descarga_pedida', { recurso: props.recurso, novedades });
        return;
      }
      const datos = (await res.json().catch(() => null)) as { error?: string } | null;
      setEstado({ tipo: 'error', mensaje: datos?.error || 'No hemos podido enviártela. Vuelve a intentarlo en un rato.' });
    } catch {
      setEstado({ tipo: 'error', mensaje: FALLO_RED });
    } finally {
      // Un token de Turnstile vale para una sola petición: el siguiente intento necesita otro.
      captchaGastado();
    }
  }

  const enviando = estado.tipo === 'enviando';

  return (
    <section aria-labelledby={`${id}-t`} className={props.enBanda ? 'blg-descarga blg-descarga--banda' : 'blg-descarga'}>
      <p className="blg-descarga-formato">Plantilla en {props.formato}</p>
      <h3 id={`${id}-t`}>{props.llamada}</h3>

      {estado.tipo === 'enviado' ? (
        <div role="status">
          <p>
            Te la hemos enviado a <strong>{estado.email}</strong>. Si no la ves en unos minutos, mira en spam o en promociones.
          </p>
          {estado.novedades && <p>Si es la primera vez que pides las novedades, confírmalas con el botón del correo.</p>}
        </div>
      ) : (
        <form onSubmit={enviar} noValidate>
          <p>{props.promesa}</p>
          <div className="blg-descarga-campos">
            <label htmlFor={`${id}-email`}>
              Tu email
              <input id={`${id}-email`} type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label htmlFor={`${id}-estudio`}>
              Nombre de tu estudio <i>(opcional)</i>
              <input id={`${id}-estudio`} type="text" autoComplete="organization" maxLength={120} value={estudio} onChange={(e) => setEstudio(e.target.value)} />
            </label>
          </div>

          {/* La trampa para bots: invisible, fuera del orden de tabulación y sin autorrelleno. */}
          <div aria-hidden="true" style={{ position: 'absolute', left: -10000, width: 1, height: 1, overflow: 'hidden' }}>
            <label>
              Web
              <input type="text" name={CAMPO_TRAMPA} tabIndex={-1} autoComplete="off" value={trampa} onChange={(e) => setTrampa(e.target.value)} />
            </label>
          </div>

          <label htmlFor={`${id}-novedades`} className="blg-descarga-novedades">
            <input id={`${id}-novedades`} type="checkbox" checked={novedades} onChange={(e) => setNovedades(e.target.checked)} />
            <span>{TEXTO_CONSENTIMIENTO_NOVEDADES}</span>
          </label>

          {captcha}

          <div className="blg-descarga-pie">
            <button type="submit" disabled={enviando}>{enviando ? 'Enviando…' : 'Enviármela'}</button>
            <p>
              Usamos tu email para enviarte la plantilla. Más información en la <Link href="/privacidad">política de privacidad</Link>.
            </p>
          </div>

          {estado.tipo === 'error' && <p role="alert" className="blg-descarga-error">{estado.mensaje}</p>}
        </form>
      )}
    </section>
  );
}
