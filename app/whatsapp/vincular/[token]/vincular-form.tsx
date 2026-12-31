'use client';

import { useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';

const BOTON = 'mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white';

type Estado = 'comprobando' | 'sin-sesion' | 'listo' | 'enviando' | 'hecho' | 'error';

export function VincularForm({ token, estudio, rutaApp }: { token: string; estudio: string; rutaApp: string | null }) {
  const [estado, setEstado] = useState<Estado>('comprobando');
  const [error, setError] = useState<string | null>(null);
  const [acepto, setAcepto] = useState(false);
  const [numero, setNumero] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void portalAuthHeader().then((h) => { if (vivo) setEstado(h.Authorization ? 'listo' : 'sin-sesion'); });
    return () => { vivo = false; };
  }, []);

  async function vincular() {
    setEstado('enviando');
    setError(null);
    try {
      const res = await fetch('/api/public/whatsapp/vincular', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) }, body: JSON.stringify({ token, acepto }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; numero?: string | null };
      if (res.ok) { setNumero(data.numero ?? null); setEstado('hecho'); return; }
      setError(data.error ?? 'No hemos podido vincular tu WhatsApp.');
    } catch {
      setError('Revisa tu conexión e inténtalo de nuevo.');
    }
    setEstado('error');
  }

  return (
    <main className="min-h-dvh flex items-center justify-center bg-slate-50 p-6">
      <div className="max-w-sm w-full rounded-2xl bg-white p-8 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">{estado === 'hecho' ? 'Listo' : `Confirma que eres tú en ${estudio}`}</h1>
        {estado === 'hecho' ? (
          <>
            <p className="mt-2 text-sm text-slate-500 text-pretty">Ya puedes volver a WhatsApp: te reconoceremos desde ahí.</p>
            {numero && <a href={`https://wa.me/${numero}`} className={BOTON}>Volver a WhatsApp</a>}
          </>
        ) : estado === 'sin-sesion' ? (
          <>
            <p className="mt-2 text-sm text-slate-500 text-pretty">Entra con tu cuenta del estudio. Al terminar volverás aquí para confirmar.</p>
            {rutaApp && <a href={`${rutaApp}/acceso/login?next=${encodeURIComponent(`/whatsapp/vincular/${token}`)}`} className={BOTON}>Entrar</a>}
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-500 text-pretty">Vincularemos este WhatsApp con tu ficha para que puedas reservar desde el chat.</p>
            <label className="mt-4 flex gap-3 text-left text-sm text-slate-600">
              <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} className="mt-0.5 size-5 shrink-0" />
              <span>Quiero que el asistente de {estudio} me muestre y gestione mis reservas en este WhatsApp. Puedo retirarlo escribiendo «baja» en el chat.</span>
            </label>
            <button type="button" onClick={() => { void vincular(); }} disabled={!acepto || estado === 'comprobando' || estado === 'enviando'} className={`${BOTON} disabled:opacity-50`}>
              {estado === 'enviando' ? 'Vinculando…' : 'Sí, soy yo'}
            </button>
          </>
        )}
        {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600 text-pretty">{error}</p>}
      </div>
    </main>
  );
}
