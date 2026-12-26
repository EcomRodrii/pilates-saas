"use client";

import { useEffect, useState } from "react";

interface Estado { activo: boolean; motivo: string | null; puedeCambiar: boolean }

// «Modo de prueba», como en Shopify: una casilla y Guardar, dentro de la tarjeta de Tentare Payments.
export function ModoPrueba({ pedir }: { pedir: <T>(url: string, init?: RequestInit) => Promise<T> }) {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [marcado, setMarcado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    pedir<Estado>("/api/payments/modo-prueba")
      .then((e) => { if (vivo) { setEstado(e); setMarcado(e.activo); } })
      .catch(() => { if (vivo) setAviso("No se pudo leer el modo de prueba."); });
    return () => { vivo = false; };
  }, [pedir]);

  if (!estado) return aviso ? <p role="alert" className="text-sm text-destructive">{aviso}</p> : null;
  // Con el modo apagado y algo que lo impide no se puede marcar; si está activado, siempre se puede desactivar.
  const bloqueado = !estado.puedeCambiar || (!estado.activo && !!estado.motivo);

  async function guardar() {
    setGuardando(true);
    setAviso(null);
    try {
      const r = await pedir<{ activo: boolean }>("/api/payments/modo-prueba", {
        method: "PUT",
        body: JSON.stringify({ activo: marcado }),
      });
      setEstado({ ...estado!, activo: r.activo });
      setAviso(r.activo ? "Modo de prueba activado." : "Modo de prueba desactivado.");
    } catch (e) {
      setMarcado(estado!.activo);
      setAviso(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-border pt-5">
      <h3 className="font-medium">Modo de prueba</h3>
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 h-5 w-5"
          checked={marcado}
          disabled={bloqueado || guardando}
          onChange={(e) => setMarcado(e.target.checked)}
        />
        <span>
          <span className="block font-medium">Activar modo de prueba</span>
          <span className="block text-muted-foreground">
            Pagas con tarjetas de prueba y no se hace ningún cobro real. Mientras esté activado, tus alumnas tampoco
            pueden pagar de verdad.
          </span>
        </span>
      </label>
      {!estado.puedeCambiar ? (
        <p className="text-sm text-muted-foreground">Solo el propietario puede cambiarlo.</p>
      ) : !estado.activo && estado.motivo ? (
        <p className="text-sm text-muted-foreground">{estado.motivo}</p>
      ) : null}
      {aviso && <p role="status" className="text-sm">{aviso}</p>}
      <button
        type="button"
        className="min-h-11 rounded-full bg-foreground px-4 text-sm font-medium text-background disabled:opacity-40"
        disabled={guardando || marcado === estado.activo}
        onClick={() => void guardar()}
      >
        {guardando ? "Guardando…" : "Guardar"}
      </button>
    </div>
  );
}
