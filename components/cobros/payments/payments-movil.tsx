"use client";

// Transacciones e ingresos al banco de Tentare Payments en el teléfono. Solo pinta: los datos, las acciones y
// los permisos son los de `panel-payments.tsx`, y el detalle es el mismo diálogo (aquí sale como hoja).

import { RefreshCw } from "lucide-react";
import { Boton, BotonCabecera, Buscador, Cabecera, Chips, Fila, Pantalla, Seccion, Sello, Tarjeta, Vacio } from "@/components/movil/piezas";
import { dineroPayments } from "@/lib/payments/importes";
import type { IngresoPayments, TransaccionPayments } from "@/lib/payments/modelo";

export const FILTROS_BANCO = [
  { id: "todos", texto: "Todos" },
  { id: "pendientes", texto: "Pendientes y en camino" },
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
  return (
    <Pantalla>
      <Buscador valor={busqueda} alCambiar={onBuscar} etiqueta="Buscar en los cobros cargados" />
      {!filas.length ? (
        <Vacio titulo="No hay transacciones para mostrar">
          Los cobros de Stripe y los pagos que registres a mano aparecerán aquí.
        </Vacio>
      ) : (
        <div className="mv-lista-tarjeta">
          <Tarjeta rayas etiqueta="Transacciones">
            {filas.map((r) => (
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
      )}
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
