'use client';

import { useState } from 'react';

// Un solo paso: ver clase, precio y caducidad, y abrir el pago seguro de Stripe. El importe y la identidad los decide el servidor
// a partir del enlace; aquí no se manda ningún dato de la alumna.
export function PagarForm({ token, slug, estudio, clase, cuando, precio, caduca, pideAceptar }: {
  token: string; slug: string | null; estudio: string; clase: string; cuando: string; precio: string; caduca: string; pideAceptar: boolean;
}) {
  const [enviando, setEnviando] = useState(false);
  const [acepta, setAcepta] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pagar() {
    setEnviando(true);
    setError(null);
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ whatsappPagoToken: token, ...(pideAceptar ? { aceptaCondiciones: acepta } : {}) }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (res.ok && data.url) { window.location.href = data.url; return; }
      setError(data.error ?? 'No hemos podido abrir el pago. No se te ha cobrado nada.');
    } catch {
      setError('Revisa tu conexión e inténtalo de nuevo. No se te ha cobrado nada.');
    }
    setEnviando(false);
  }

  return (
    <main className="min-h-dvh flex items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm">
        <p className="text-sm text-slate-500">{estudio}</p>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">{clase}</h1>
        <p className="mt-1 text-sm text-slate-600">{cuando}</p>
        <p className="mt-6 text-3xl font-semibold tabular-nums text-slate-900">{precio}</p>
        <p className="mt-1 text-sm text-slate-500">Este enlace caduca a las {caduca}.</p>
        <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600 text-pretty">
          Tu plaza no queda reservada hasta que se confirme el pago. En cuanto llegue, te lo confirmamos en WhatsApp.
        </p>
        <p className="mt-3 text-sm text-slate-500 text-pretty">
          Este pago no guarda tu tarjeta.{' '}
          {slug
            ? <>Para guardarla, <a href={`/portal/${slug}/perfil/pago`} className="font-medium text-slate-900 underline">entra con tu cuenta</a>.</>
            : 'Para guardarla, entra con tu cuenta en la app de tu estudio.'}
        </p>
        {pideAceptar && (
          <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" className="size-5 shrink-0" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} />
            Acepto las condiciones del servicio y la política de privacidad
          </label>
        )}
        <button
          type="button" onClick={() => { void pagar(); }} disabled={enviando || (pideAceptar && !acepta)}
          className="mt-5 min-h-11 w-full rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-50"
        >
          {enviando ? 'Abriendo el pago…' : `Pagar ${precio}`}
        </button>
        {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600 text-pretty">{error}</p>}
      </div>
    </main>
  );
}
