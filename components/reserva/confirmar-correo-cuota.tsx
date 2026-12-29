'use client';

// Antes de cobrar una cuota o un bono a quien no tiene sesión: confirmar con el código de 6 cifras que el correo es suyo (I-033).
// No es un alta en el estudio: ni contraseña ni ficha (Auth sí guarda el correo confirmado). Hasta confirmarlo el servidor no mira ninguna ficha, así que la pantalla
// hace lo mismo tenga o no tenga cuenta ese correo.
//
// La usa también `ConfirmarPagoEmpezado`, con su código (que no abre sesión), sus textos y el correo ya fijado.

import { useState, type CSSProperties } from 'react';
import { useCaptcha, ERROR_CAPTCHA } from '@/components/auth/turnstile-widget';
import { useCodigoDelCorreo, type ResultadoCodigo } from '@/lib/student/codigo-del-correo';

export type Envio = { ok: true } | { error: string };

export function ConfirmarCorreoCuota({ planNombre, enviar, onConfirmado, radio, correoInicial, deUnPago }: {
  planNombre?: string;
  correoInicial?: string;
  /** El código es para seguir con un pago, no para entrar: se manda al correo con el que se paga, y no se puede cambiar aquí. */
  deUnPago?: { pedir: string; escribir: string; comprobar: (codigo: string) => Promise<ResultadoCodigo> };
  enviar: (correo: string, captchaToken?: string) => Promise<Envio>;
  /** Con la sesión ya abierta para ese correo (en minúsculas, como la compara el cobro). */
  onConfirmado: (correo: string) => void;
  radio: number | string;
}) {
  const [correo, setCorreo] = useState(correoInicial ?? '');
  const [enviado, setEnviado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const { widget: captcha, pedirToken } = useCaptcha();

  async function mandar(): Promise<Envio> {
    const token = await pedirToken();
    if (token === null) return { error: ERROR_CAPTCHA };
    return enviar(correo.trim(), token || undefined);
  }
  const codigo = useCodigoDelCorreo(correo, mandar, () => onConfirmado(correo.trim().toLowerCase()), { comprobar: deUnPago?.comprobar });

  async function handleEnviar() {
    if (!correo.trim() || enviando) return;
    setError('');
    setEnviando(true);
    try {
      const r = await mandar();
      if ('error' in r) { setError(r.error); return; }
      codigo.anotarEnvio();
      setEnviado(true);
    } finally {
      setEnviando(false);
    }
  }

  const campo: CSSProperties = {
    height: 40, minWidth: 220, padding: '0 12px', borderRadius: radio, fontSize: 16,
    border: '1px solid var(--portal-line)', background: 'var(--portal-surface)', color: 'var(--portal-ink)',
  };
  const boton: CSSProperties = {
    height: 40, padding: '0 16px', borderRadius: radio, fontSize: 13, fontWeight: 600, cursor: 'pointer',
    border: '1px solid var(--portal-line)', background: 'var(--portal-surface)', color: 'var(--portal-ink)',
  };
  const texto: CSSProperties = { width: '100%', textAlign: 'center', fontSize: 13, color: 'var(--portal-ink)' };
  const fallo = enviado ? codigo.error : error;

  return (
    <form
      onSubmit={e => { e.preventDefault(); if (enviado) void codigo.verificar(); else void handleEnviar(); }}
      noValidate
      style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', alignItems: 'center' }}
    >
      {!enviado ? (
        <>
          {deUnPago ? <p style={{ ...texto, margin: 0 }}>{deUnPago.pedir}</p> : (
            <>
              <label htmlFor="correo-cuota" style={texto}>
                Para contratar {planNombre}, confirma tu correo: te mandamos un código.
              </label>
              <input id="correo-cuota" type="email" autoFocus autoComplete="email" placeholder="tu@correo.com"
                value={correo} onChange={e => { setCorreo(e.target.value); setError(''); }} style={campo} />
            </>
          )}
          <button type="submit" disabled={!correo.trim() || enviando} style={boton}>
            {enviando ? 'Enviando…' : 'Mandarme el código'}
          </button>
        </>
      ) : (
        <>
          <label htmlFor="codigo-cuota" style={texto}>
            {deUnPago?.escribir ?? `Escribe el código de 6 cifras que hemos mandado a ${correo.trim()}`}
          </label>
          <input id="codigo-cuota" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={12} autoFocus
            value={codigo.codigo} onChange={e => codigo.escribir(e.target.value)} style={campo} />
          <button type="submit" disabled={codigo.verificando} style={boton}>
            {codigo.verificando ? 'Comprobando…' : 'Continuar al pago'}
          </button>
          <button type="button" onClick={() => void codigo.pedirOtro()} disabled={codigo.espera > 0 || codigo.reenviando}
            style={{ ...texto, background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer' }}>
            {codigo.espera > 0 ? `Podrás pedir otro en ${codigo.espera} s` : codigo.reenviando ? 'Enviando…' : 'No me ha llegado: volver a enviar'}
          </button>
        </>
      )}
      {fallo && <p role="alert" style={{ ...texto, margin: 0 }}>{fallo}</p>}
      <div style={{ width: '100%' }}>{captcha}</div>
    </form>
  );
}
