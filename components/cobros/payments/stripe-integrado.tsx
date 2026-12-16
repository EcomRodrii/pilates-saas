"use client";
import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { authHeader } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

type Tipo = "account-onboarding" | "account-management";
interface ConnectInstancia {
  create(
    tipo: Tipo,
  ): HTMLElement & { setOnLoadError?: (callback: () => void) => void };
  logout(): Promise<void>;
}
declare global {
  interface Window {
    StripeConnect?: {
      onLoad?: () => void;
      init(opciones: {
        publishableKey: string;
        fetchClientSecret: () => Promise<string>;
        appearance?: { variables: Record<string, string> };
      }): ConnectInstancia;
    };
  }
}
export function StripeIntegrado({
  tipo,
  onCerrar,
}: {
  tipo: Tipo;
  onCerrar: () => void;
}) {
  const destino = useRef<HTMLDivElement>(null),
    [listo, setListo] = useState(false),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const host = destino.current,
      key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    if (!listo || !host) return;
    // Error de inicialización del SDK externo, después de su evento de carga.
    if (!key || !window.StripeConnect) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Resultado del evento externo de carga.
      setError(
        "El formulario integrado no está disponible. Continúa el trámite en Stripe.",
      );
      return;
    }
    let activo = true;
    const controlador = new AbortController();
    const estilo = getComputedStyle(host);
    const instancia = window.StripeConnect.init({
      publishableKey: key,
      appearance: {
        variables: {
          fontFamily: estilo.fontFamily,
          colorPrimary: estilo.color,
          borderRadius: estilo.borderRadius,
        },
      },
      fetchClientSecret: async () => {
        const r = await fetch("/api/payments/account-session", {
          method: "POST",
          headers: {
            ...(await authHeader()),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ tipo }),
          signal: controlador.signal,
        });
        const data = await r.json();
        if (!r.ok || !data.clientSecret) {
          if (activo) setError(data.error ?? "Stripe no está disponible.");
          throw new Error("No se pudo abrir Stripe Connect");
        }
        return data.clientSecret;
      },
    });
    const componente = instancia.create(tipo);
    componente.setOnLoadError?.(() => {
      if (activo)
        setError(
          "Stripe no pudo abrir el formulario. Puedes continuar en su página segura.",
        );
    });
    host.replaceChildren(componente);
    return () => {
      activo = false;
      controlador.abort();
      host.replaceChildren();
      void instancia.logout().catch(() => {});
    };
  }, [listo, tipo]);
  return (
    <section className="space-y-4 rounded-t-card border border-border bg-card p-4 shadow-t-card">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-medium">
          {tipo === "account-onboarding"
            ? "Verificación de tu estudio"
            : "Datos y cuenta bancaria"}
        </h3>
        <Button variant="ghost" onClick={onCerrar}>
          Cerrar
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Stripe verifica tus datos y protege la cuenta bancaria. Puede pedirte
        iniciar sesión para continuar.
      </p>
      <Script
        src="https://connect-js.stripe.com/v1.0/connect.js"
        strategy="afterInteractive"
        onReady={() => {
          if (window.StripeConnect?.init) setListo(true);
          else
            window.StripeConnect = {
              ...window.StripeConnect,
              onLoad: () => setListo(true),
            } as NonNullable<Window["StripeConnect"]>;
        }}
        onError={() =>
          setError("No se pudo cargar el formulario seguro de Stripe.")
        }
      />
      {!listo && !error && <p role="status">Abriendo Stripe…</p>}
      {error && (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{error}</p>
          <a
            href="https://dashboard.stripe.com/account"
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            Continuar en Stripe
          </a>
        </div>
      )}
      <div ref={destino} className="min-w-0 rounded-t-card text-foreground" />
    </section>
  );
}
