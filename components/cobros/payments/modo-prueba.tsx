"use client";

import { useCallback, useEffect, useState } from "react";
import { EVENTO_MODO_PRUEBA } from "@/components/layout/banner-modo-prueba";

interface Estado { activo: boolean; motivo: string | null; puedeCambiar: boolean }

// «Modo de prueba», como en Shopify: una casilla y Guardar, dentro de la tarjeta de Tentare Payments.
export function ModoPrueba({ pedir, onEstado }: { pedir: <T>(url: string, init?: RequestInit) => Promise<T>; onEstado?: (activo: boolean) => void }) {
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

  const activo = estado?.activo === true;
  useEffect(() => onEstado?.(activo), [activo, onEstado]);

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
      window.dispatchEvent(new Event(EVENTO_MODO_PRUEBA));
    } catch (e) {
      setMarcado(estado!.activo);
      setAviso(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-5">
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
            Prueba el pago de tus tarifas con tarjetas de prueba. Mientras esté activado no se hace ningún cobro real:
            tus alumnas no pueden pagar con tarjeta ni Bizum, y las renovaciones esperan: las que venzan se cobran al
            desactivarlo. Un pago que ya estuviera abierto antes de activarlo sigue siendo real.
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
      {estado.activo && <PagoPrueba pedir={pedir} propietario={estado.puedeCambiar} />}
    </div>
  );
}

interface Pruebas {
  tarifas: { id: string; nombre: string; precio: number }[];
  pedidos: { id: string; importe_centimos: number; estado: "PENDIENTE" | "PAGADO" | "RECHAZADO"; creado_en: string }[];
}
const ESTADOS = { PENDIENTE: "Sin confirmar", PAGADO: "Aceptado", RECHAZADO: "Rechazado" };
const euros = (n: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(n);

function PagoPrueba({ pedir, propietario }: { pedir: <T>(url: string, init?: RequestInit) => Promise<T>; propietario: boolean }) {
  const [datos, setDatos] = useState<Pruebas | null>(null);
  const [plan, setPlan] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [abriendo, setAbriendo] = useState(false);
  const leer = useCallback(
    () => pedir<Pruebas>("/api/payments/sandbox/pedido").then(setDatos).catch(() => setAviso("No se pudieron leer las pruebas.")),
    [pedir],
  );
  useEffect(() => {
    void leer();
  }, [leer]);

  async function pagar() {
    setAbriendo(true);
    setAviso(null);
    try {
      const r = await pedir<{ url: string }>("/api/payments/sandbox/pedido", { method: "POST", body: JSON.stringify({ planId: plan }) });
      window.location.assign(r.url);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo abrir el pago de prueba.");
      setAbriendo(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border p-4">
      <p role="status" className="text-sm font-medium">Modo de prueba. No se hará ningún cobro real.</p>
      <label className="block text-sm">
        Tarifa a probar
        <select className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3" value={plan} onChange={(e) => setPlan(e.target.value)}>
          <option value="">Elige una tarifa</option>
          {datos?.tarifas.map((t) => (
            <option key={t.id} value={t.id}>{t.nombre} · {euros(Number(t.precio))}</option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted-foreground">
        Tarjetas de prueba: 4242 4242 4242 4242 (aceptada), 4000 0000 0000 0002 (rechazada), 4000 0025 0000 3155 (pide
        verificación). Cualquier fecha futura y cualquier CVC.
      </p>
      {aviso && <p role="alert" className="text-sm text-destructive">{aviso}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="min-h-11 rounded-full bg-foreground px-4 text-sm font-medium text-background disabled:opacity-40"
          disabled={!propietario || !plan || abriendo}
          onClick={() => void pagar()}
        >
          {abriendo ? "Abriendo…" : "Pagar con tarjeta de prueba"}
        </button>
        <button type="button" className="min-h-11 rounded-full border border-border px-4 text-sm" onClick={() => void leer()}>
          Actualizar resultados
        </button>
      </div>
      {!!datos?.pedidos.length && (
        <ul className="text-sm">
          {datos.pedidos.map((p) => (
            <li key={p.id} className="flex justify-between gap-2 border-b border-border py-2 last:border-0">
              <span>{new Date(p.creado_en).toLocaleString("es-ES")} · {euros(p.importe_centimos / 100)}</span>
              <span className="font-medium">{ESTADOS[p.estado]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
