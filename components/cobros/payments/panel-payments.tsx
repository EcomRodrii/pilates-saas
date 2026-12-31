"use client";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FlaskConical,
  Gift,
  Info,
  Landmark,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { dineroPayments } from "@/lib/payments/importes";
export { dineroPayments };
import { authHeader } from "@/lib/api-client";
import { useStudio } from "@/lib/studio-context";
import { useRol } from "@/lib/permisos";
import { puedeVerFinanzas, puedeMoverDinero } from "@/lib/permisos-reglas";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  VistaDeLaUrl,
  useUrlSigueALaVista,
} from "@/components/layout/vista-de-la-url";
import { useCobroConTarjeta } from "@/components/configuracion/cobro-con-tarjeta";
import { StripeIntegrado } from "./stripe-integrado";
import { CabeceraPayments, CargandoMovil, IngresosMovil, PortadaMovil, TransaccionesMovil, entraEnElFiltro } from "./payments-movil";
import { usePanelMovil } from "@/lib/panel/panel-movil";
import type {
  TransaccionPayments,
  IngresoPayments,
  DesgloseIngreso,
  EstadoCuentaPayments,
} from "@/lib/payments/modelo";
import { ModoPrueba } from "@/components/cobros/payments/modo-prueba";
import { estadoDeCuenta } from "@/lib/payments/estado-cuenta";

type Vista = "transacciones" | "ingresos" | "config";
type Pagina = {
  transacciones: TransaccionPayments[];
  stripeAfter: string | null;
  manualOffset: number | null;
  aviso: string | null;
};
type Bancos = {
  ingresos: IngresoPayments[];
  after: string | null;
  disponible: { importe: number; moneda: string }[];
  pendiente: { importe: number; moneda: string }[];
};
type Detalle = {
  transaccion: TransaccionPayments;
  ingreso: IngresoPayments | null;
  motivo: string | null;
  solicitudes: {
    id: string;
    importe_centimos: number;
    estado: string;
    actor_nombre: string;
    creado_en: string;
    stripe_refund_id: string | null;
  }[];
  avisoSolicitudes: string | null;
  devoluciones?: { id: string; importe: number; estado: string }[];
};
const ETIQUETAS: Record<string, string> = {
  succeeded: "Cobrado",
  processing: "En curso",
  requires_action: "Necesita autenticación",
  requires_payment_method: "Esperando pago",
  requires_confirmation: "Sin confirmar",
  requires_capture: "Autorizado",
  canceled: "Cancelado",
  failed: "Fallido",
  refund_recorded: "Con devolución",
  refunded: "Devuelto",
  partially_refunded: "Devuelto parcialmente",
  COBRADO: "Cobrado",
  REEMBOLSADO: "Devuelto",
  IMPAGADO: "Impagado",
  pending: "Pendiente",
  in_transit: "En camino",
  paid: "Enviado por Stripe",
  confirmada: "Confirmada",
  pendiente: "Pendiente",
  incierto: "En verificación",
  preparando: "Preparando",
  enviando: "Solicitada",
  fallida: "Fallida",
  cancelada: "Cancelada",
  active: "Disponible",
  inactive: "No habilitado",
};
const CARD = "rounded-t-card border border-border bg-card shadow-t-card";
// La pantalla principal sigue a «Configuración › Pagos» de Shopify (16-dic-2026, fundador).
const TARJETA = "rounded-2xl border border-border bg-card shadow-xs";
const PILDORA =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";
const PILDORA_GRIS = `${PILDORA} bg-muted text-foreground hover:bg-muted/70`;
const PILDORA_NEGRA = `${PILDORA} bg-foreground text-background hover:bg-foreground/85`;
const FILA_PAGOS =
  "flex min-h-14 w-full items-center gap-3 px-5 text-left text-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50";
const fecha = (t: number | null) =>
  t
    ? new Intl.DateTimeFormat("es-ES", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/Madrid",
      }).format(new Date(t * 1000))
    : "Sin fecha confirmada";
function Estado({ valor }: { valor: string }) {
  const tono = [
    "succeeded",
    "COBRADO",
    "paid",
    "confirmada",
    "active",
  ].includes(valor)
    ? "bg-success/10 text-success"
    : ["failed", "fallida", "IMPAGADO"].includes(valor)
      ? "bg-destructive/10 text-destructive"
      : "bg-muted text-muted-foreground";
  return (
    <span
      className={`inline-flex w-fit rounded-md px-2 py-0.5 text-xs font-medium ${tono}`}
    >
      {ETIQUETAS[valor] ?? valor}
    </span>
  );
}
async function consultar<T>(
  url: string,
  opciones: RequestInit = {},
): Promise<T> {
  const r = await fetch(url, {
    ...opciones,
    headers: {
      ...(await authHeader()),
      ...(opciones.body ? { "Content-Type": "application/json" } : {}),
      ...opciones.headers,
    },
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "No se pudo completar la consulta.");
  return d as T;
}
function FilaDato({
  titulo,
  children,
}: {
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap justify-between gap-2 border-b border-border py-3 last:border-0">
      {/* La etiqueta cede y se parte; el dato se queda a su derecha. */}
      <dt className="flex-[1_1_8rem] text-muted-foreground">{titulo}</dt>
      <dd className="ml-auto text-right font-medium tabular-nums">{children}</dd>
    </div>
  );
}
function requisito(s: string) {
  if (s.includes("external_account")) return "Cuenta bancaria";
  if (s.includes("document")) return "Documento de verificación";
  if (s.includes("tax_id")) return "Identificación fiscal";
  if (s.includes("address")) return "Dirección";
  if (s.includes("business_profile")) return "Información de la actividad";
  if (s.includes("tos_acceptance")) return "Aceptación de condiciones";
  if (
    s.includes("person") ||
    s.includes("representative") ||
    s.includes("owner")
  )
    return "Datos de la persona responsable";
  return "Información adicional del estudio";
}

export function PanelPayments() {
  const { studio } = useStudio(),
    rol = useRol(),
    [vista, setVista] = useState<Vista>("config");
  useUrlSigueALaVista("payments", vista, "config");
  // En el teléfono, las dos listas tienen su forma; los datos y las acciones son los mismos.
  const movil = usePanelMovil();
  const [verPrueba, setVerPrueba] = useState(false);
  const [pagina, setPagina] = useState<Pagina | null>(null),
    [bancos, setBancos] = useState<Bancos | null>(null),
    [cuenta, setCuenta] = useState<EstadoCuentaPayments | null>(null);
  const [cargando, setCargando] = useState(false),
    [error, setError] = useState<string | null>(null),
    [aviso, setAviso] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<TransaccionPayments | null>(null),
    [detalle, setDetalle] = useState<Detalle | null>(null),
    [desglose, setDesglose] = useState<DesgloseIngreso | null>(null);
  const [detalleError, setDetalleError] = useState<string | null>(null),
    [busqueda, setBusqueda] = useState(""),
    [filtroBanco, setFiltroBanco] = useState("todos");
  const [refund, setRefund] = useState(false),
    [importe, setImporte] = useState(""),
    [confirmado, setConfirmado] = useState(false),
    [devolviendo, setDevolviendo] = useState(false);
  const [tipoStripe, setTipoStripe] = useState<
      "account-onboarding" | "account-management" | null
    >(null),
    [prueba, setPrueba] = useState<"aprobado" | "rechazado" | null>(null);
  const [resultadoPrueba, setResultadoPrueba] = useState<{
    texto: string;
    error?: boolean;
  } | null>(null);
  const resultadoRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (resultadoPrueba)
      resultadoRef.current?.scrollIntoView({ block: "nearest" });
  }, [resultadoPrueba]);
  const [operacion, setOperacion] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null),
    abortDetalle = useRef<AbortController | null>(null);
  const focoTransaccion = useRef<HTMLElement | null>(null),
    focoIngreso = useRef<HTMLElement | null>(null);
  function destinoFoco(destino: HTMLElement | null) {
    return destino?.isConnected
      ? destino
      : document.querySelector<HTMLElement>(
          '[data-testid="tentare-payments"] button',
        );
  }
  const cobro = useCobroConTarjeta(setAviso);
  const anotarModoPrueba = (modoPrueba: boolean) => setCuenta((c) => c && { ...c, modoPrueba });
  const permitido = puedeVerFinanzas(rol),
    propietario = rol === "PROPIETARIO";
  const cargar = useCallback(async () => {
    abort.current?.abort();
    const a = new AbortController();
    abort.current = a;
    setCargando(true);
    setError(null);
    try {
      if (vista === "transacciones")
        setPagina(
          await consultar<Pagina>("/api/payments", { signal: a.signal }),
        );
      else if (vista === "ingresos")
        setBancos(
          await consultar<Bancos>("/api/payments?section=ingresos", {
            signal: a.signal,
          }),
        );
      else
        setCuenta(
          await consultar<EstadoCuentaPayments>(
            "/api/payments?section=config",
            { signal: a.signal },
          ),
        );
    } catch (e) {
      if (!a.signal.aborted)
        setError(e instanceof Error ? e.message : "No se pudo cargar.");
    } finally {
      if (!a.signal.aborted) setCargando(false);
    }
  }, [vista]);
  // La carga sincroniza la vista con la API y cancela las peticiones al salir.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Sincronización cancelable con la API.
    if (permitido) void cargar();
    return () => {
      abort.current?.abort();
      abortDetalle.current?.abort();
    };
  }, [cargar, permitido, studio?.id]);
  async function abrir(t: TransaccionPayments) {
    if (!seleccion)
      focoTransaccion.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    abortDetalle.current?.abort();
    const a = new AbortController();
    abortDetalle.current = a;
    setSeleccion(t);
    setDetalle(null);
    setDesglose(null);
    setDetalleError(null);
    setRefund(false);
    setOperacion(null);
    if (t.origen !== "stripe") return;
    try {
      const d = await consultar<Detalle>(
        `/api/payments?pago=${encodeURIComponent(t.id)}`,
        { signal: a.signal },
      );
      if (!a.signal.aborted) setDetalle(d);
    } catch (e) {
      if (!a.signal.aborted)
        setDetalleError(
          e instanceof Error ? e.message : "No se pudo leer el detalle.",
        );
    }
  }
  async function abrirIngreso(id: string) {
    focoIngreso.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    abortDetalle.current?.abort();
    const a = new AbortController();
    abortDetalle.current = a;
    setDesglose(null);
    setSeleccion(null);
    setDetalleError(null);
    try {
      const d = await consultar<DesgloseIngreso>(
        `/api/payments?section=ingresos&payout=${encodeURIComponent(id)}`,
        { signal: a.signal },
      );
      if (!a.signal.aborted) setDesglose(d);
    } catch (e) {
      if (!a.signal.aborted)
        setDetalleError(
          e instanceof Error ? e.message : "No se pudo leer el ingreso.",
        );
    }
  }
  const [ingresoAbierto, setIngresoAbierto] = useState(false);
  async function mas() {
    if (cargando) return;
    setCargando(true);
    setError(null);
    try {
      if (vista === "transacciones" && pagina) {
        const q = new URLSearchParams({
          stripeAfter: pagina.stripeAfter ?? "fin",
          manualOffset: String(pagina.manualOffset ?? -1),
        });
        const d = await consultar<Pagina>("/api/payments?" + q);
        setPagina({
          ...d,
          transacciones: [
            ...new Map(
              [...pagina.transacciones, ...d.transacciones].map((t) => [
                t.id,
                t,
              ]),
            ).values(),
          ].sort((a, b) => b.fecha - a.fecha),
        });
      } else if (bancos) {
        const d = await consultar<Bancos>(
          "/api/payments?section=ingresos&after=" + bancos.after,
        );
        setBancos({ ...d, ingresos: [...bancos.ingresos, ...d.ingresos] });
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "No se pudo cargar la siguiente página.",
      );
    } finally {
      setCargando(false);
    }
  }
  function prepararDevolucion() {
    setOperacion(crypto.randomUUID());
    setImporte(
      String(
        (
          (detalle!.transaccion.importe - detalle!.transaccion.devuelto) /
          100
        ).toFixed(2),
      ),
    );
    setConfirmado(false);
    setRefund(true);
    setDetalleError(null);
  }
  async function devolver() {
    if (
      !detalle?.transaccion.reciboId ||
      !operacion ||
      devolviendo ||
      !confirmado
    )
      return;
    const centimos = /^\d+(?:[.,]\d{1,2})?$/.test(importe.trim())
      ? Math.round(Number(importe.replace(",", ".")) * 100)
      : NaN;
    setDevolviendo(true);
    setDetalleError(null);
    try {
      const r = await consultar<{ estado: string }>("/api/payments/refunds", {
        method: "POST",
        body: JSON.stringify({
          operacionId: operacion,
          reciboId: detalle.transaccion.reciboId,
          importeCentimos: centimos,
        }),
      });
      setAviso(
        r.estado === "confirmada"
          ? "Stripe ha confirmado la devolución. El recibo se actualizará con su confirmación."
          : "Devolución solicitada. Consulta su estado antes de repetirla.",
      );
      setRefund(false);
      await abrir(detalle.transaccion);
      await cargar();
    } catch (e) {
      setDetalleError(e instanceof Error ? e.message : "No se pudo confirmar.");
    } finally {
      setDevolviendo(false);
    }
  }
  async function probar(caso: "aprobado" | "rechazado") {
    setPrueba(caso);
    setResultadoPrueba(null);
    setError(null);
    try {
      const r = await consultar<{
        estado: string;
        importe: number;
        moneda: string;
      }>("/api/payments/sandbox", {
        method: "POST",
        body: JSON.stringify({ caso }),
      });
      setResultadoPrueba({
        texto: `Pago de prueba ${r.estado}: ${dineroPayments(r.importe, r.moneda)}. No se ha creado ningún recibo, reserva o aviso real.`,
      });
    } catch (e) {
      setResultadoPrueba({
        texto:
          e instanceof Error ? e.message : "No se pudo ejecutar la prueba.",
        error: true,
      });
    } finally {
      setPrueba(null);
    }
  }
  const etiquetaEstado = (valor: string) => ETIQUETAS[valor] ?? valor;
  const volverAPagos = () => {
    setVista("config");
    setAviso(null);
    setError(null);
  };
  if (!permitido) return <p className="text-sm text-muted-foreground">Tu usuario no puede ver los pagos del estudio.</p>;
  const vistaCuenta = cuenta ? estadoDeCuenta(cuenta) : null;
  const t = detalle?.transaccion ?? seleccion;
  const existente = detalle?.solicitudes.find((s) => s.id === operacion);
  const centimos = /^\d+(?:[.,]\d{1,2})?$/.test(importe.trim())
      ? Math.round(Number(importe.replace(",", ".")) * 100)
      : NaN,
    restante = existente
      ? existente.importe_centimos
      : detalle
        ? detalle.transaccion.importe - detalle.transaccion.devuelto
        : 0;
  const filas =
    pagina?.transacciones.filter((t) =>
      `${t.cliente} ${t.concepto}`
        .toLocaleLowerCase()
        .includes(busqueda.toLocaleLowerCase()),
    ) ?? [];
  return (
    <section data-testid="tentare-payments" data-pagos-movil={movil && vista !== "config" ? "" : undefined} className="mx-auto w-full max-w-[980px] space-y-5">
      <Suspense fallback={null}>
        <VistaDeLaUrl
          nombre="payments"
          onValor={(v) => {
            if (v === "transacciones" || v === "ingresos" || v === "config")
              setVista(v);
          }}
        />
      </Suspense>
      {vista === "config" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <h1 className="text-3xl font-semibold tracking-tight">Pagos</h1>
          {studio?.slug && !movil && (
            <a
              href={`/portal/${studio.slug}/comprar`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${PILDORA} border border-border bg-card shadow-xs hover:bg-muted`}
            >
              Ver página de pago
            </a>
          )}
        </div>
      ) : movil ? (
        <CabeceraPayments titulo={vista === "transacciones" ? "Transacciones" : "Ingresos al banco"} cargando={cargando} onVolver={volverAPagos} onActualizar={() => void cargar()} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              className={`${PILDORA} px-2 hover:bg-muted`}
              onClick={volverAPagos}
            >
              <ChevronLeft size={18} aria-hidden />
              Pagos
            </button>
            <h1 className="text-xl font-semibold">
              {vista === "transacciones" ? "Transacciones" : "Ingresos al banco"}
            </h1>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void cargar()}
            disabled={cargando}
          >
            <RefreshCw size={14} aria-hidden />
            Actualizar
          </Button>
        </div>
      )}
      {aviso && (
        <div
          role="status"
          className="flex justify-between gap-3 rounded-xl bg-info/10 p-4 text-sm text-info"
        >
          <p>{aviso}</p>
          <button aria-label="Cerrar aviso" onClick={() => setAviso(null)}>
            ×
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive"
        >
          {error}
        </div>
      )}
      {/* En el teléfono solo hay hueco la primera vez: al volver se ve lo que ya había mientras se actualiza. */}
      {movil && cargando && !(vista === "transacciones" ? pagina : vista === "ingresos" ? bancos : cuenta) && <CargandoMovil />}
      {cargando && !movil && (
        <p role="status" className="py-4 text-sm text-muted-foreground">
          Consultando la información confirmada…
        </p>
      )}
      {vista === "transacciones" && pagina && (
        <>
          {pagina.aviso && (
            <p
              role="alert"
              className="rounded-xl bg-warning/10 p-3 text-sm text-warning"
            >
              {pagina.aviso}
            </p>
          )}
          {movil ? (
            <TransaccionesMovil
              filas={filas} busqueda={busqueda} onBuscar={setBusqueda} onAbrir={(t) => void abrir(t)}
              hayMas={!!pagina.stripeAfter || pagina.manualOffset !== null} cargando={cargando} onMas={() => void mas()}
              fecha={fecha} etiqueta={etiquetaEstado}
            />
          ) : (<>
          <div className={CARD}>
            <div className="border-b border-border p-3">
              <input
                aria-label="Buscar en los cobros cargados"
                placeholder="Buscar cliente o concepto en los cobros cargados"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>
            {!filas.length ? (
              <div className="p-8 text-center">
                <h3 className="font-medium">
                  No hay transacciones para mostrar
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Los cobros de Stripe y los pagos que registres a mano
                  aparecerán aquí.
                </p>
              </div>
            ) : (
              <>
                <div data-tabla-ancha className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        {[
                          "Cliente y concepto",
                          "Fecha",
                          "Importe original",
                          "Método",
                          "Estado",
                        ].map((x) => (
                          <th key={x} className="px-4 py-3 font-medium">
                            {x}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filas.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-3">
                            <button
                              className="text-left font-medium hover:underline"
                              onClick={() => void abrir(r)}
                            >
                              {r.cliente}
                            </button>
                            <p className="text-xs text-muted-foreground">
                              {r.concepto}
                            </p>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {fecha(r.fecha)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                            {dineroPayments(r.importe, r.moneda)}
                          </td>
                          <td className="px-4 py-3">
                            {r.metodo}
                            {r.origen !== "stripe" && (
                              <span className="block text-xs text-muted-foreground">
                                {r.origen === "manual"
                                  ? "Manual · fuera de Stripe"
                                  : "Origen sin confirmar · fuera de Stripe"}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <Estado valor={r.estado} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="divide-y divide-border md:hidden">
                  {filas.map((r) => (
                    <li key={r.id}>
                      <button
                        onClick={() => void abrir(r)}
                        className="flex w-full flex-col gap-2 p-4 text-left"
                      >
                        <span className="flex w-full justify-between gap-3">
                          <b className="font-medium">{r.cliente}</b>
                          <span className="shrink-0 tabular-nums">
                            {dineroPayments(r.importe, r.moneda)}
                          </span>
                        </span>
                        <span className="text-sm">{r.concepto}</span>
                        <span className="text-xs text-muted-foreground">
                          {fecha(r.fecha)} · {r.metodo}
                          {r.origen === "manual"
                            ? " · Manual"
                            : r.origen === "sin-confirmar"
                              ? " · Origen sin confirmar"
                              : ""}
                        </span>
                        <Estado valor={r.estado} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          {(pagina.stripeAfter || pagina.manualOffset !== null) && (
            <Button
              variant="outline"
              onClick={() => void mas()}
              disabled={cargando}
            >
              Cargar más transacciones
            </Button>
          )}
          <p className="text-xs text-muted-foreground">
            El efectivo, Bizum o transferencia registrados a mano no se suman al
            saldo de Stripe. Un origen antiguo sin confirmar tampoco se atribuye
            a Stripe.
          </p>
          </>)}
        </>
      )}
      {vista === "ingresos" && bancos && movil && (
        <IngresosMovil
          disponible={bancos.disponible} pendiente={bancos.pendiente} ingresos={bancos.ingresos}
          filtro={filtroBanco} onFiltrar={setFiltroBanco}
          onAbrir={(id) => {
            setIngresoAbierto(true);
            void abrirIngreso(id);
          }}
          hayMas={!!bancos.after} cargando={cargando} onMas={() => void mas()} fecha={fecha} etiqueta={etiquetaEstado}
        />
      )}
      {vista === "ingresos" && bancos && !movil && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["Disponible en Stripe", bancos.disponible],
              ["Pendiente de estar disponible", bancos.pendiente],
            ].map(([label, movs]) => (
              <section key={String(label)} className={`${CARD} p-4`}>
                <h3 className="text-sm text-muted-foreground">
                  {String(label)}
                </h3>
                <div className="mt-2 text-xl font-medium tabular-nums">
                  {(movs as Bancos["disponible"]).length
                    ? (movs as Bancos["disponible"]).map((m) => (
                        <p key={m.moneda}>
                          {dineroPayments(m.importe, m.moneda)}
                        </p>
                      ))
                    : "Sin saldo comunicado"}
                </div>
              </section>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Estar disponible en Stripe no significa que el dinero ya haya
            llegado al banco.
          </p>
          <label className="flex items-center gap-2 text-sm">
            Mostrar
            <select
              value={filtroBanco}
              onChange={(e) => setFiltroBanco(e.target.value)}
              className="min-h-10 rounded-lg border border-input bg-background px-3"
            >
              <option value="todos">Todos los ingresos</option>
              <option value="pendientes">Pendientes y en camino</option>
              <option value="enviados">Enviados</option>
              <option value="fallidos">Fallidos</option>
            </select>
          </label>
          <div className={CARD}>
            <ul className="divide-y divide-border">
              {bancos.ingresos
                .filter((i) => entraEnElFiltro(i, filtroBanco))
                .map((i) => (
                  <li key={i.id}>
                    <button
                      className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left"
                      onClick={() => {
                        setIngresoAbierto(true);
                        void abrirIngreso(i.id);
                      }}
                    >
                      <div>
                        <span className="flex items-center gap-2 font-medium">
                          <Landmark size={16} aria-hidden />
                          {dineroPayments(i.importe, i.moneda)}
                        </span>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {i.estado === "paid"
                            ? "Fecha informada por Stripe"
                            : "Llegada estimada"}
                          : {fecha(i.llegada)}
                        </p>
                      </div>
                      <Estado valor={i.estado} />
                    </button>
                  </li>
                ))}
            </ul>
            {!bancos.ingresos.length && (
              <p className="p-8 text-center text-sm text-muted-foreground">
                Stripe todavía no ha comunicado ingresos al banco.
              </p>
            )}
          </div>
          {bancos.after && (
            <Button
              variant="outline"
              disabled={cargando}
              onClick={() => void mas()}
            >
              Cargar más ingresos
            </Button>
          )}
        </>
      )}
      {/* Fuera de la tarjeta de Stripe: se tiene que poder apagar aunque Stripe no responda. */}
      {vista === "config" && cuenta && vistaCuenta && movil && (
        <>
          <PortadaMovil
            titulo={vistaCuenta.titulo} detalle={vistaCuenta.detalle} mal={vistaCuenta.tono === "error"}
            ingresos={cuenta.conectada ? `Ingresos al banco ${cuenta.ingresosActivos ? "habilitados" : "pendientes de habilitar"}` : null}
            falta={cuenta.faltan.length > 0 ? `Stripe necesita: ${[...new Set(cuenta.faltan.map(requisito))].join(", ")}.`
              : cuenta.pendienteVerificacion.length > 0 ? "Stripe está revisando la documentación enviada. No necesitas volver a enviarla hasta que te lo pida." : null}
            accion={!propietario ? null
              : vistaCuenta.accion === "conectar" ? { texto: cobro.conectando ? "Abriendo Stripe…" : "Conectar Stripe", alPulsar: cobro.conectar, parada: !cobro.disponible || cobro.conectando }
              : vistaCuenta.accion === "stripe" ? { texto: "Abrir Stripe", href: "https://dashboard.stripe.com/account" }
              : { texto: vistaCuenta.accion === "revisar" ? "Revisar verificación" : "Completar configuración", alPulsar: () => setTipoStripe("account-onboarding") }}
            soloPropietario={!propietario ? "El propietario puede activar o actualizar esta cuenta." : !cuenta.conectada && !cobro.disponible ? "La conexión de Stripe no está disponible en este entorno." : null}
            metodos={cuenta.metodos} propietario={propietario} conBanco={cuenta.conectada && propietario} slug={studio?.slug}
            onIr={setVista} onBanco={() => setTipoStripe("account-management")}
          />
          {tipoStripe && (
            <StripeIntegrado key={tipoStripe} tipo={tipoStripe} onCerrar={() => { setTipoStripe(null); void cargar(); }} />
          )}
        </>
      )}
      {vista === "config" && cuenta && vistaCuenta && !movil && (
        <div className="space-y-10 pt-4">
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Tentare Payments</h2>
              <div className="flex flex-wrap gap-2.5">
                <a
                  href="https://stripe.com/es/pricing"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={PILDORA_GRIS}
                >
                  Más información
                </a>
                {propietario &&
                  (vistaCuenta.accion === "conectar" ? (
                    <button
                      type="button"
                      className={PILDORA_NEGRA}
                      disabled={!cobro.disponible || cobro.conectando}
                      onClick={cobro.conectar}
                    >
                      {cobro.conectando ? "Abriendo Stripe…" : "Conectar Stripe"}
                    </button>
                  ) : vistaCuenta.accion === "stripe" ? (
                    <a href="https://dashboard.stripe.com/account" target="_blank" rel="noopener noreferrer" className={PILDORA_NEGRA}>
                      Abrir Stripe
                    </a>
                  ) : (
                    <button type="button" className={PILDORA_NEGRA} onClick={() => setTipoStripe("account-onboarding")}>
                      {vistaCuenta.accion === "revisar" ? "Revisar verificación" : "Completar configuración"}
                    </button>
                  ))}
              </div>
            </div>
            <div className={`${TARJETA} space-y-5 p-5`}>
              <div data-testid="estado-cuenta">
                <p className={`text-base font-semibold ${{ ok: "text-success", aviso: "text-foreground", error: "text-destructive", neutro: "text-foreground" }[vistaCuenta.tono]}`}>
                  {vistaCuenta.titulo}
                </p>
                {vistaCuenta.detalle && <p className="mt-1 text-sm text-muted-foreground">{vistaCuenta.detalle}</p>}
                {cuenta.conectada && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Ingresos al banco {cuenta.ingresosActivos ? "habilitados" : "pendientes de habilitar"}
                  </p>
                )}
              </div>
              <div className="rounded-xl bg-muted/50 p-4 text-sm">
                <p className="font-semibold">
                  Cobra a tus clientes desde Tentare, en tu propia cuenta de Stripe
                </p>
                <ul className="mt-3 space-y-2">
                  {[
                    "Bonos, cuotas y clases sueltas, desde la app y desde tu web",
                    "Sigue cada cobro hasta su ingreso en el banco y devuelve desde aquí",
                  ].map((x) => (
                    <li key={x} className="flex items-start gap-2.5">
                      <Check size={16} className="mt-0.5 shrink-0" aria-hidden />
                      {x}
                    </li>
                  ))}
                </ul>
              </div>
              {(cuenta.faltan.length > 0 ||
                cuenta.pendienteVerificacion.length > 0) && (
                <div className="flex items-start gap-3 rounded-xl bg-info/10 p-4 text-sm text-info">
                  <Info size={17} className="mt-0.5 shrink-0" aria-hidden />
                  <p>
                    {cuenta.faltan.length > 0
                      ? `Stripe necesita: ${[...new Set(cuenta.faltan.map(requisito))].join(", ")}.`
                      : "Stripe está revisando la documentación enviada. No necesitas volver a enviarla hasta que te lo pida."}
                  </p>
                </div>
              )}
              {!propietario && (
                <p className="text-sm text-muted-foreground">
                  El propietario puede activar o actualizar esta cuenta.
                </p>
              )}
              {!cuenta.conectada && !cobro.disponible && (
                <p className="text-sm text-muted-foreground">
                  La conexión de Stripe no está disponible en este entorno.
                </p>
              )}
            </div>
            {propietario && (
              <Link
                href="/configuracion?tab=conexiones"
                className="mt-5 inline-block text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                Ver todos los demás proveedores
              </Link>
            )}
          </section>
          {tipoStripe && (
            <StripeIntegrado
              key={tipoStripe}
              tipo={tipoStripe}
              onCerrar={() => {
                setTipoStripe(null);
                void cargar();
              }}
            />
          )}
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Más formas de pago</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Métodos que se procesan en tu cuenta de Stripe
                </p>
              </div>
              {propietario && (
                <Link href="/configuracion?tab=conexiones#integracion-stripe" className={PILDORA_GRIS}>
                  <Plus size={16} aria-hidden />
                  Método
                </Link>
              )}
            </div>
            <div className={`${TARJETA} divide-y divide-border`}>
              {cuenta.metodos.map((m) => (
                <div
                  key={m.nombre}
                  className="flex min-h-14 flex-wrap items-center gap-3 px-5 text-sm"
                >
                  <span>{m.nombre}</span>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-xs font-medium ${m.estado === "active" ? "bg-success/10 text-success" : "bg-info/15 text-info"}`}
                  >
                    {m.estado === "active" ? "Activo" : "Configuración incompleta"}
                  </span>
                </div>
              ))}
              {!cuenta.metodos.length && (
                <p className="p-5 text-sm text-muted-foreground">
                  Stripe indicará los métodos disponibles cuando conectes la cuenta.
                </p>
              )}
            </div>
          </section>
          <section>
            <h2 className="text-lg font-semibold">Formas de pago manuales</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Acepta pagos fuera de Stripe, como efectivo, Bizum o transferencia
            </p>
            <div className="mt-4 flex justify-center rounded-2xl border border-dashed border-border p-5">
              <Link href="/cobros?nuevo=cobro" className={PILDORA_GRIS}>
                <Plus size={16} aria-hidden />
                Cobro manual
              </Link>
            </div>
          </section>
          <section>
            <h2 className="mb-4 text-lg font-semibold">Configuración de pagos</h2>
            <div className={`${TARJETA} divide-y divide-border overflow-hidden`}>
              {(
                [
                  ["Transacciones", ArrowLeftRight, () => setVista("transacciones")],
                  ["Ingresos al banco", Landmark, () => setVista("ingresos")],
                ] as const
              ).map(([label, Icono, onClick]) => (
                <button key={label} type="button" className={FILA_PAGOS} onClick={onClick}>
                  <Icono size={18} className="text-muted-foreground" aria-hidden />
                  <span className="flex-1">{label}</span>
                  <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
                </button>
              ))}
              {cuenta.conectada && propietario && (
                <button type="button" className={FILA_PAGOS} onClick={() => setTipoStripe("account-management")}>
                  <Wallet size={18} className="text-muted-foreground" aria-hidden />
                  <span className="flex-1">Cuenta bancaria</span>
                  <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
                </button>
              )}
              {propietario &&
                (
                  [
                    ["Cuándo se cobra la cuota", CalendarClock, "/configuracion?tab=cobros#cuando-se-cobra-la-cuota"],
                    ["Domiciliaciones", Receipt, "/configuracion?tab=cobros#domiciliaciones"],
                    ["Devoluciones", RotateCcw, "/configuracion?tab=cobros#devoluciones"],
                    ["Tarjeta regalo", Gift, "/productos"],
                  ] as const
                ).map(([label, Icono, href]) => (
                  <Link key={label} href={href} className={FILA_PAGOS}>
                    <Icono size={18} className="text-muted-foreground" aria-hidden />
                    <span className="flex-1">{label}</span>
                    <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
                  </Link>
                ))}
            </div>
          </section>
        </div>
      )}
      {/* Probar es secundario: va al final, y aparte de la cuenta real. */}
      {vista === "config" && (cuenta || error) && (
        <section className="space-y-4 border-t border-border pt-8">
          <div>
            <h2 className="text-lg font-semibold">Probar sin cobrar</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Opcional. No hace falta para cobrar de verdad, y nada de lo que pruebes aquí mueve dinero.
            </p>
          </div>
          <ModoPrueba pedir={consultar} onGuardado={anotarModoPrueba} />
          {cuenta && (
            <div className={`${TARJETA} overflow-hidden`}>
              <button
                type="button"
                className={FILA_PAGOS}
                aria-expanded={verPrueba}
                onClick={() => setVerPrueba(!verPrueba)}
              >
                <FlaskConical size={18} className="text-muted-foreground" aria-hidden />
                <span className="flex-1">Probar un pago</span>
                <ChevronRight size={18} className={`text-muted-foreground transition-transform ${verPrueba ? "rotate-90" : ""}`} aria-hidden />
              </button>
              {verPrueba && (
                <div className="space-y-3 p-5">
                  <p className="text-sm text-muted-foreground">
                    Dos pruebas de 59 € en un sandbox separado. No paran los cobros
                    reales ni crean recibos, reservas o avisos reales.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(["aprobado", "rechazado"] as const).map((caso) => (
                      <button
                        key={caso}
                        type="button"
                        className={PILDORA_GRIS}
                        disabled={!propietario || !cuenta.sandboxDisponible || !!prueba}
                        onClick={() => void probar(caso)}
                      >
                        {prueba === caso ? "Probando…" : `Probar ${caso}`}
                      </button>
                    ))}
                  </div>
                  {resultadoPrueba && (
                    <p
                      ref={resultadoRef}
                      role={resultadoPrueba.error ? "alert" : "status"}
                      className={`scroll-mb-24 rounded-lg p-3 text-sm ${resultadoPrueba.error ? "bg-destructive/10 text-destructive" : "bg-info/10 text-info"}`}
                    >
                      {resultadoPrueba.texto}
                    </p>
                  )}
                  {!cuenta.sandboxDisponible && (
                    <p className="text-sm text-muted-foreground">
                      El entorno de pruebas aún no está configurado. Tus cobros
                      reales no cambian.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}
      <Dialog
        open={!!seleccion}
        onOpenChange={(open) => {
          if (!open && !devolviendo) {
            setSeleccion(null);
            abortDetalle.current?.abort();
          }
        }}
      >
        <DialogContent
          className="max-w-xl"
          aria-busy={devolviendo}
          finalFocus={() => destinoFoco(focoTransaccion.current)}
        >
          <DialogHeader>
            <DialogTitle>
              {refund ? "Confirmar devolución" : "Detalle de la transacción"}
            </DialogTitle>
            <DialogDescription>
              {t?.cliente} · {t?.concepto}
            </DialogDescription>
          </DialogHeader>
          {detalleError && (
            <p
              role="alert"
              className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
            >
              {detalleError}
            </p>
          )}
          {t && !refund && (
            <>
              <Estado valor={t.estado} />
              <dl className="text-sm">
                <FilaDato titulo="Importe original">
                  {dineroPayments(t.importe, t.moneda)}
                </FilaDato>
                <FilaDato titulo="Fecha">{fecha(t.fecha)}</FilaDato>
                <FilaDato titulo="Método">
                  {t.metodo}
                  {t.origen === "manual" ? " · Manual" : ""}
                </FilaDato>
                {t.origen === "stripe" ? (
                  <>
                    <FilaDato titulo="Comisión confirmada por Stripe">
                      <span data-testid="payments-fee">
                        {dineroPayments(t.comision, t.moneda)}
                      </span>
                    </FilaDato>
                    <FilaDato
                      titulo={
                        t.devuelto ? "Neto inicial del cobro" : "Neto del cobro"
                      }
                    >
                      <span data-testid="payments-net">
                        {dineroPayments(t.neto, t.moneda)}
                      </span>
                    </FilaDato>
                    <FilaDato titulo="Disponible en Stripe">
                      {fecha(t.disponibleEn)}
                    </FilaDato>
                  </>
                ) : (
                  <FilaDato titulo="Saldo de Stripe">No incluido</FilaDato>
                )}
              </dl>
              {/* Debajo de los datos que ya se conocen: al llegar el resto no se mueve lo que se está leyendo. */}
              {seleccion?.origen === "stripe" && !detalle && !detalleError && (
                <p role="status" className="text-sm text-muted-foreground">Consultando el cobro y su ingreso…</p>
              )}
              {t.neto !== null && t.comision !== null && (
                <p className="rounded-lg bg-muted p-3 text-sm">
                  {dineroPayments(t.importe, t.moneda)} −{" "}
                  {dineroPayments(t.comision, t.moneda)} de comisión ={" "}
                  {dineroPayments(t.neto, t.moneda)} de neto
                  {t.devuelto
                    ? " inicial, antes del impacto de las devoluciones"
                    : ""}
                  .
                </p>
              )}
              {t.siguientePaso && (
                <p className="rounded-lg bg-warning/10 p-3 text-sm text-warning">
                  {t.siguientePaso}
                </p>
              )}
              {/* Una sola comisión de Stripe ya está arriba: el desglose solo si añade algo. */}
              {t.comisiones?.length && (t.comision === null || t.comisiones.length > 1 || t.comisiones[0].tipo !== "stripe_fee") ? (
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {t.comisiones.map((f, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span>
                        {f.tipo === "stripe_fee"
                          ? "Comisión de Stripe"
                          : f.tipo === "application_fee"
                            ? "Comisión de la plataforma"
                            : f.tipo === "tax"
                              ? "Impuestos"
                              : "Otra comisión comunicada por Stripe"}
                      </span>
                      <span>{dineroPayments(f.importe, f.moneda)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {t.reciboId && (
                <p className="break-all text-xs text-muted-foreground">
                  Recibo vinculado: {t.reciboId}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {t.reciboId && t.socioId && (
                  <a
                    href={`/clientas/${encodeURIComponent(t.socioId ?? "")}?pestana=pagos`}
                    className="text-sm underline"
                  >
                    Ver cobros del cliente
                  </a>
                )}
                {t.socioId && (
                  <a
                    href={`/clientas/${encodeURIComponent(t.socioId)}`}
                    className="text-sm underline"
                  >
                    Ver cliente
                  </a>
                )}
                {t.reciboUrl && (
                  <a
                    href={t.reciboUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sm underline"
                  >
                    Recibo de Stripe
                    <ExternalLink size={13} aria-hidden />
                  </a>
                )}
              </div>
              {detalle && (
                <section className="space-y-2 border-t border-border pt-3">
                  <h3 className="text-sm font-medium">
                    ¿Cuándo llega al banco?
                  </h3>
                  {detalle.ingreso ? (
                    <>
                      <p className="text-sm">
                        {fecha(detalle.ingreso.llegada)} ·{" "}
                        <Estado valor={detalle.ingreso.estado} />
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSeleccion(null);
                          setIngresoAbierto(true);
                          void abrirIngreso(detalle.ingreso!.id);
                        }}
                      >
                        Ver el ingreso y su desglose
                      </Button>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {detalle.motivo}
                    </p>
                  )}
                </section>
              )}
              {detalle?.devoluciones?.length ? (
                <section className="border-t border-border pt-3">
                  <h3 className="mb-2 text-sm font-medium">
                    Devoluciones comunicadas por Stripe
                  </h3>
                  {detalle.devoluciones.map((d) => (
                    <div
                      key={d.id}
                      className="flex justify-between gap-2 py-1 text-sm"
                    >
                      <span>{dineroPayments(d.importe, t.moneda)}</span>
                      <Estado valor={d.estado} />
                    </div>
                  ))}
                  <p className="mt-2 text-xs text-muted-foreground">
                    Consulta el ingreso para ver el impacto de devoluciones y
                    ajustes.
                  </p>
                </section>
              ) : null}
              {detalle?.solicitudes.length ? (
                <section className="border-t border-border pt-3">
                  <h3 className="mb-2 text-sm font-medium">
                    Registro de solicitudes
                  </h3>
                  {detalle.solicitudes.map((s) => (
                    <p
                      key={s.id}
                      className="py-1 text-xs text-muted-foreground"
                    >
                      {s.actor_nombre} · {fecha(Date.parse(s.creado_en) / 1000)}{" "}
                      · {dineroPayments(s.importe_centimos, t.moneda)} ·{" "}
                      {ETIQUETAS[s.estado] ?? s.estado}
                      {puedeMoverDinero(rol) &&
                        [
                          "incierto",
                          "enviando",
                          "preparando",
                          "pendiente",
                        ].includes(s.estado) && (
                          <button
                            className="ml-2 underline"
                            onClick={() => {
                              setOperacion(s.id);
                              setImporte((s.importe_centimos / 100).toFixed(2));
                              setConfirmado(false);
                              setRefund(true);
                            }}
                          >
                            Comprobar esta solicitud
                          </button>
                        )}
                    </p>
                  ))}
                </section>
              ) : null}
              {detalle?.avisoSolicitudes && (
                <p role="alert" className="text-sm text-destructive">
                  {detalle.avisoSolicitudes}
                </p>
              )}
              {detalle &&
                puedeMoverDinero(rol) &&
                t.reciboId &&
                t.origen === "stripe" &&
                t.moneda === "eur" &&
                !detalle.avisoSolicitudes &&
                t.importe > t.devuelto &&
                ["succeeded", "refund_recorded"].includes(t.estado) && (
                  <Button variant="outline" onClick={prepararDevolucion}>
                    Devolver total o parcialmente
                  </Button>
                )}
              {t.origen === "stripe" && !t.reciboId && (
                <p className="text-xs text-muted-foreground">
                  Este cobro no tiene recibo vinculado. Revisa su origen en
                  Stripe antes de devolverlo.
                </p>
              )}
            </>
          )}
          {refund && detalle && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void devolver();
              }}
              className="space-y-4"
            >
              <p className="text-sm text-muted-foreground">
                El reembolso vuelve al método original. El recibo y los derechos
                de la cuota o bono se actualizan por el flujo de devoluciones
                existente.
              </p>
              <label className="grid gap-1 text-sm">
                Importe a devolver (€)
                <input
                  autoFocus
                  inputMode="decimal"
                  readOnly={!!existente}
                  value={importe}
                  onChange={(e) => setImporte(e.target.value)}
                  className="min-h-11 rounded-lg border border-input bg-background px-3"
                />
              </label>
              <p className="text-xs text-muted-foreground">
                Máximo disponible:{" "}
                {dineroPayments(restante, detalle.transaccion.moneda)}. Stripe
                comprobará de nuevo el importe.
              </p>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={confirmado}
                  onChange={(e) => setConfirmado(e.target.checked)}
                  className="mt-1"
                />
                Confirmo devolver este importe al cliente. Quedará registrado
                quién lo ha solicitado.
              </label>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={devolviendo}
                  onClick={() => setRefund(false)}
                >
                  Volver
                </Button>
                <Button
                  type="submit"
                  disabled={
                    !confirmado ||
                    !Number.isFinite(centimos) ||
                    centimos <= 0 ||
                    centimos > restante ||
                    devolviendo
                  }
                >
                  {devolviendo
                    ? "Solicitando…"
                    : !Number.isFinite(centimos)
                      ? "Introduce un importe válido"
                      : `Confirmar devolución de ${dineroPayments(centimos)}`}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={ingresoAbierto} onOpenChange={setIngresoAbierto}>
        <DialogContent
          className="max-w-2xl"
          finalFocus={() => destinoFoco(focoIngreso.current)}
        >
          <DialogHeader>
            <DialogTitle>Ingreso al banco</DialogTitle>
            <DialogDescription>
              Movimientos que Stripe vincula a este ingreso.
            </DialogDescription>
          </DialogHeader>
          {detalleError && (
            <p role="alert" className="text-sm text-destructive">
              {detalleError}
            </p>
          )}
          {!desglose && !detalleError && (
            <p role="status">Consultando el desglose…</p>
          )}
          {desglose && (
            <>
              <Estado valor={desglose.ingreso.estado} />
              <dl className="text-sm">
                <FilaDato titulo="Neto enviado">
                  {dineroPayments(
                    desglose.ingreso.importe,
                    desglose.ingreso.moneda,
                  )}
                </FilaDato>
                <FilaDato titulo="Fecha comunicada por Stripe">
                  {fecha(desglose.ingreso.llegada)}
                </FilaDato>
              </dl>
              {desglose.ingreso.fallo && (
                <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                  {desglose.ingreso.fallo}
                </p>
              )}
              {desglose.motivo && (
                <p
                  role="status"
                  className="rounded-lg bg-warning/10 p-3 text-sm text-warning"
                >
                  {desglose.motivo}
                </p>
              )}
              {desglose.conciliado && (
                <dl className="rounded-lg bg-muted p-3 text-sm">
                  <FilaDato titulo="Cobros incluidos">
                    {dineroPayments(desglose.cobros, desglose.ingreso.moneda)}
                  </FilaDato>
                  <FilaDato titulo="Devoluciones">
                    −
                    {dineroPayments(
                      desglose.devoluciones,
                      desglose.ingreso.moneda,
                    )}
                  </FilaDato>
                  <FilaDato titulo="Comisiones">
                    −
                    {dineroPayments(
                      desglose.comisiones,
                      desglose.ingreso.moneda,
                    )}
                  </FilaDato>
                  {desglose.ajustes !== 0 && (
                    <FilaDato titulo="Otros ajustes de Stripe">
                      {dineroPayments(
                        desglose.ajustes,
                        desglose.ingreso.moneda,
                      )}
                    </FilaDato>
                  )}
                </dl>
              )}
              <ul className="divide-y divide-border">
                {desglose.movimientos.map((m) => (
                  <li
                    key={m.id}
                    className="flex flex-wrap justify-between gap-2 py-2 text-sm"
                  >
                    <span>
                      {m.tipo === "refund"
                        ? "Devolución"
                        : m.tipo === "charge"
                          ? "Cobro"
                          : (m.concepto ?? "Ajuste de Stripe")}
                      {m.pagoId && (
                        <button
                          className="ml-2 underline"
                          onClick={() => {
                            setIngresoAbierto(false);
                            void abrir({
                              id: m.pagoId!,
                              origen: "stripe",
                            } as TransaccionPayments);
                          }}
                        >
                          Ver cobro
                        </button>
                      )}
                    </span>
                    <span className="tabular-nums">
                      {dineroPayments(m.neto, m.moneda)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
