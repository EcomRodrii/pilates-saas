"use client";

// Transacciones e ingresos al banco de Tentare Payments en el teléfono. Solo pinta: los datos, las acciones y
// los permisos son los de `panel-payments.tsx`, y el detalle es el mismo diálogo (aquí sale como hoja).

import { useState } from "react";
import { ArrowLeftRight, CalendarClock, ExternalLink, Gift, Landmark, Plus, Receipt, RefreshCw, RotateCcw, Wallet, type LucideIcon } from "lucide-react";
import { Aviso, Boton, BotonCabecera, Buscador, Cabecera, Chips, Fila, Mosaico, Pantalla, Seccion, Sello, Tarjeta, Vacio } from "@/components/movil/piezas";
import { dineroPayments } from "@/lib/payments/importes";
import type { IngresoPayments, TransaccionPayments } from "@/lib/payments/modelo";

export const FILTROS_BANCO = [
  { id: "todos", texto: "Todos" },
  { id: "pendientes", texto: "Pendientes" },
  { id: "enviados", texto: "Enviados" },
  { id: "fallidos", texto: "Fallidos" },
] as const;

export const entraEnElFiltro = (i: IngresoPayments, filtro: string) =>
  filtro === "todos" ||
  (filtro === "pendientes" && ["pending", "in_transit"].includes(i.estado)) ||
  (filtro === "enviados" && i.estado === "paid") ||
  (filtro === "fallidos" && ["failed", "canceled"].includes(i.estado));

type Comun = {
  fecha: (t: number | null) => string;
  etiqueta: (estado: string) => string;
};

// El filtro va por lo que la persona lee en el sello, y solo sobre lo que ya está cargado.
const FILTROS_COBRO = [
  { id: "todos", texto: "Todos", que: /./ },
  { id: "cobrados", texto: "Cobrados", que: /^Cobrado/ },
  { id: "devueltos", texto: "Devueltos", que: /devol|devuelt|reembols/i },
  { id: "fallidos", texto: "Fallidos", que: /fallid|cancelad|impag/i },
];

const mes = (t: number) => {
  const texto = new Date(t * 1000).toLocaleDateString("es-ES", { month: "long", year: "numeric", timeZone: "Europe/Madrid" });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};

/** Huecos con la forma de la lista mientras llega la primera respuesta: nada salta al pintar. */
export function CargandoMovil() {
  return (
    <div className="mv mv-huesos" role="status" aria-label="Consultando la información confirmada…">
      {[0, 1, 2, 3].map((i) => <span key={i} />)}
    </div>
  );
}

const icono = (Icono: LucideIcon) => <Mosaico><Icono size={20} /></Mosaico>;

export function PortadaMovil({ titulo, detalle, mal, ingresos, falta, accion, soloPropietario, metodos, propietario, conBanco, slug, onIr, onBanco }: {
  titulo: string; detalle?: string | null; mal: boolean; ingresos: string | null; falta: string | null;
  accion: { texto: string; href?: string; alPulsar?: () => void; parada?: boolean } | null; soloPropietario: string | null;
  metodos: { nombre: string; estado: string }[]; propietario: boolean; conBanco: boolean; slug?: string | null;
  onIr: (vista: "transacciones" | "ingresos") => void; onBanco: () => void;
}) {
  return (
    <div className="mv mv-pagos-inicio">
      <Tarjeta etiqueta="Estado de la cuenta">
        <div className="mv-cuenta" data-testid="estado-cuenta">
          <Sello tono={mal ? "rosa" : "verde"}>Tentare Payments</Sello>
          <p data-titulo>{titulo}</p>
          {detalle && <p>{detalle}</p>}
          {ingresos && <p>{ingresos}</p>}
          {soloPropietario && <p>{soloPropietario}</p>}
          {accion && (accion.href
            ? <a className="mv-boton" data-tono="negro" href={accion.href} target="_blank" rel="noopener noreferrer">{accion.texto}</a>
            : <Boton tono="negro" disabled={accion.parada} onClick={accion.alPulsar}>{accion.texto}</Boton>)}
        </div>
      </Tarjeta>
      {falta && <Aviso tono="amarillo">{falta}</Aviso>}
      <div className="mv-lista-tarjeta">
        <Tarjeta rayas etiqueta="Tu dinero">
          <Fila mosaico={icono(ArrowLeftRight)} titulo="Transacciones" datos={["Cobros y devoluciones"]} alPulsar={() => onIr("transacciones")} />
          <Fila mosaico={icono(Landmark)} titulo="Ingresos al banco" datos={["Saldo y transferencias"]} alPulsar={() => onIr("ingresos")} />
          {conBanco && <Fila mosaico={icono(Wallet)} titulo="Cuenta bancaria" datos={["Dónde recibes el dinero"]} alPulsar={onBanco} />}
        </Tarjeta>
      </div>
      <Seccion titulo="Más formas de pago" />
      <div className="mv-lista-tarjeta">
        <Tarjeta rayas etiqueta="Métodos de pago">
          {metodos.map((m) => (
            <div key={m.nombre} className="mv-renglon mv-metodo">
              <span data-centro>{m.nombre}</span>
              <Sello tono={m.estado === "active" ? "verde" : undefined}>{m.estado === "active" ? "Activo" : "Incompleto"}</Sello>
            </div>
          ))}
          {!metodos.length && <p className="mv-renglon">Stripe indicará los métodos disponibles cuando conectes la cuenta.</p>}
          {propietario && <Fila mosaico={icono(Plus)} titulo="Añadir método" href="/configuracion?tab=conexiones#integracion-stripe" />}
          <Fila mosaico={icono(Plus)} titulo="Cobro manual" datos={["Efectivo, Bizum o transferencia"]} href="/cobros?nuevo=cobro" />
        </Tarjeta>
      </div>
      {(propietario || slug) && <Seccion titulo="Ajustes de cobro" />}
      {(propietario || slug) && (
        <div className="mv-lista-tarjeta">
          <Tarjeta rayas etiqueta="Ajustes de cobro">
            {propietario && <>
              <Fila mosaico={icono(CalendarClock)} titulo="Cuándo se cobra la cuota" href="/configuracion?tab=cobros#cuando-se-cobra-la-cuota" />
              <Fila mosaico={icono(Receipt)} titulo="Domiciliaciones" href="/configuracion?tab=cobros#domiciliaciones" />
              <Fila mosaico={icono(RotateCcw)} titulo="Devoluciones" href="/configuracion?tab=cobros#devoluciones" />
              <Fila mosaico={icono(Gift)} titulo="Tarjeta regalo" href="/productos" />
            </>}
            {slug && <Fila mosaico={icono(ExternalLink)} titulo="Ver página de pago" alPulsar={() => window.open(`/portal/${slug}/comprar`, "_blank", "noopener")} />}
          </Tarjeta>
        </div>
      )}
      <p className="mv-enlaces">
        <a href="https://stripe.com/es/pricing" target="_blank" rel="noopener noreferrer">Tarifas de Stripe</a>
        {propietario && <a href="/configuracion?tab=conexiones">Ver todos los demás proveedores</a>}
      </p>
    </div>
  );
}

const tono = (estado: string) =>
  ["succeeded", "COBRADO", "paid"].includes(estado) ? "verde"
    : ["failed", "fallida", "IMPAGADO"].includes(estado) ? "rosa" : undefined;

// La cabecera no es otra `Pantalla`: esa ocupa la altura entera y dejaría la lista una pantalla más abajo.
export function CabeceraPayments({ titulo, cargando, onVolver, onActualizar }: {
  titulo: string; cargando: boolean; onVolver: () => void; onActualizar: () => void;
}) {
  return (
    <div className="mv">
      <Cabecera titulo={titulo} atras={onVolver}>
        <BotonCabecera etiqueta="Actualizar" Icono={RefreshCw} onClick={onActualizar} disabled={cargando} />
      </Cabecera>
    </div>
  );
}

export function TransaccionesMovil({ filas, busqueda, onBuscar, onAbrir, hayMas, cargando, onMas, fecha, etiqueta }: Comun & {
  filas: TransaccionPayments[]; busqueda: string; onBuscar: (v: string) => void;
  onAbrir: (t: TransaccionPayments) => void; hayMas: boolean; cargando: boolean; onMas: () => void;
}) {
  const [filtro, setFiltro] = useState("todos");
  const que = FILTROS_COBRO.find((f) => f.id === filtro)!.que;
  const visibles = filas.filter((r) => que.test(etiqueta(r.estado)));
  const meses = [...new Set(visibles.map((r) => mes(r.fecha)))];
  return (
    <Pantalla>
      <Buscador valor={busqueda} alCambiar={onBuscar} etiqueta="Buscar en los cobros cargados" />
      <Chips etiqueta="Estado" chips={FILTROS_COBRO} activo={filtro} alElegir={setFiltro} />
      {!visibles.length ? (
        <Vacio titulo="No hay transacciones para mostrar">
          {filtro === "todos" ? "Los cobros de Stripe y los pagos que registres a mano aparecerán aquí." : "Ningún cobro de los cargados está en este estado."}
        </Vacio>
      ) : meses.map((m) => (
        <div key={m}>
        <Seccion titulo={m} />
        <div className="mv-lista-tarjeta">
          <Tarjeta rayas etiqueta={m}>
            {visibles.filter((r) => mes(r.fecha) === m).map((r) => (
              <Fila
                key={r.id}
                titulo={r.cliente}
                datos={[
                  r.concepto,
                  fecha(r.fecha),
                  r.metodo,
                  r.origen === "manual" ? "Manual" : r.origen === "sin-confirmar" ? "Origen sin confirmar" : null,
                ]}
                derecha={
                  <span className="mv-lado">
                    <span className="mv-importe mv-cifra-entera">{dineroPayments(r.importe, r.moneda)}</span>
                    <Sello tono={tono(r.estado)}>{etiqueta(r.estado)}</Sello>
                  </span>
                }
                alPulsar={() => onAbrir(r)}
              />
            ))}
          </Tarjeta>
        </div>
        </div>
      ))}
      {hayMas && <Boton onClick={onMas} disabled={cargando}>Cargar más transacciones</Boton>}
      <p className="mv-nota mv-hueco">
        El efectivo, Bizum o transferencia registrados a mano no se suman al saldo de Stripe. Un origen antiguo sin confirmar tampoco se atribuye a Stripe.
      </p>
    </Pantalla>
  );
}

export function IngresosMovil({ disponible, pendiente, ingresos, filtro, onFiltrar, onAbrir, hayMas, cargando, onMas, fecha, etiqueta }: Comun & {
  disponible: { importe: number; moneda: string }[]; pendiente: { importe: number; moneda: string }[];
  ingresos: IngresoPayments[]; filtro: string; onFiltrar: (v: string) => void;
  onAbrir: (id: string) => void; hayMas: boolean; cargando: boolean; onMas: () => void;
}) {
  const visibles = ingresos.filter((i) => entraEnElFiltro(i, filtro));
  return (
    <Pantalla>
      <Tarjeta rayas etiqueta="Saldo en Stripe">
        {([["Disponible en Stripe", disponible], ["Pendiente de estar disponible", pendiente]] as const).map(([que, saldos]) => (
          <div key={que} className="mv-renglon mv-saldo-stripe">
            <span data-centro>{que}</span>
            <span data-valor="fuerte">
              {saldos.length ? saldos.map((s) => <span key={s.moneda} className="mv-cifra-entera">{dineroPayments(s.importe, s.moneda)}</span>) : "Sin saldo comunicado"}
            </span>
          </div>
        ))}
      </Tarjeta>
      <p className="mv-nota">Estar disponible en Stripe no significa que el dinero ya haya llegado al banco.</p>
      <Seccion titulo="Ingresos" />
      {ingresos.length > 0 && <Chips etiqueta="Mostrar" chips={FILTROS_BANCO} activo={filtro} alElegir={onFiltrar} />}
      {!visibles.length ? (
        <Vacio titulo="Sin ingresos">
          {ingresos.length ? "Ningún ingreso de los cargados está en este estado." : "Stripe todavía no ha comunicado ingresos al banco."}
        </Vacio>
      ) : (
        <div className="mv-lista-tarjeta">
          <Tarjeta rayas etiqueta="Ingresos al banco">
            {visibles.map((i) => (
              <Fila
                key={i.id}
                titulo={<span className="mv-cifra-entera">{dineroPayments(i.importe, i.moneda)}</span>}
                datos={[`${i.estado === "paid" ? "Fecha informada por Stripe" : "Llegada estimada"}: ${fecha(i.llegada)}`]}
                derecha={<Sello tono={tono(i.estado)}>{etiqueta(i.estado)}</Sello>}
                alPulsar={() => onAbrir(i.id)}
              />
            ))}
          </Tarjeta>
        </div>
      )}
      {hayMas && <Boton onClick={onMas} disabled={cargando}>Cargar más ingresos</Boton>}
    </Pantalla>
  );
}
