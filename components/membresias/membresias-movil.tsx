'use client';

// Membresías en el teléfono con el diseño aprobado (30-dic-2026): el catálogo y los productos de la caja. Solo presentación: los
// datos, los permisos y lo que hace cada botón los trae la página, los mismos que en el ordenador.

import { useState, type ReactNode } from 'react';
import { CirclePlus, Ellipsis, LayoutGrid, List, Pencil, ShoppingBag, Trash2, Users } from 'lucide-react';
import {
  Boton, BotonCabecera, Buscador, Cabecera, Chips, FilaConBoton, Fila, Hoja, HojaAcciones, Mosaico, Renglon, Sello, Tarjeta, Vacio, type Accion, type Tono, type Vista,
} from '@/components/movil/piezas';
import { ICONO_TIPO, VENTA_CERRADA, nombreDeTipo, type FiltroTipo, type VistaPaquetes } from '@/components/productos/paquetes-nuevo';
import { nombrePeriodo } from '@/lib/bono-logic';
import { datosDeTarjeta, precioCorto } from '@/lib/planes/cifras-paquetes';
import { estadoDeVenta, ventaCerrada, type EstadoDeVenta } from '@/lib/planes/venta-cerrada';
import { estadoStock } from '@/lib/pos/ticket';
import { useStudio } from '@/lib/studio-context';
import type { PlanTarifa, ProductoPOS, TipoPlan } from '@/lib/types';
import { formatFechaLarga } from '@/lib/utils';

export function CabeceraMembresias({ titulo, vistas, vista, crear, acciones = [], tituloAcciones = titulo }: {
  titulo: string; vistas: readonly Vista[]; vista: string;
  /** Sin él, quien mira no puede crear. */
  crear?: { texto: string; tour?: string; testid?: string; alPulsar: () => void };
  acciones?: readonly Accion[]; tituloAcciones?: string;
}) {
  const [mas, setMas] = useState(false);
  return (
    <>
      <Cabecera titulo={titulo} vistas={vistas} vista={vista}>
        {(crear || acciones.length > 0) && (
          <>
            {crear && <BotonCabecera etiqueta={crear.texto} Icono={CirclePlus} data-tour={crear.tour} data-testid={crear.testid} onClick={crear.alPulsar} />}
            {acciones.length > 0 && <BotonCabecera etiqueta={`Más de ${tituloAcciones}`} Icono={Ellipsis} aria-haspopup="dialog" onClick={() => setMas(true)} />}
          </>
        )}
      </Cabecera>
      <HojaAcciones abierta={mas} titulo={tituloAcciones} acciones={acciones} alCerrar={() => setMas(false)} />
    </>
  );
}

const SELLO: Record<EstadoDeVenta, { texto: string; tono?: Tono }> = {
  A_LA_VENTA: { texto: 'A la venta', tono: 'verde' }, VENTA_CERRADA: { texto: 'Venta cerrada' }, RETIRADA: { texto: 'No a la venta' }, BORRADOR: { texto: 'Borrador', tono: 'azul' },
};

function SelloVenta({ estado }: { estado: EstadoDeVenta }) {
  const s = SELLO[estado];
  return <span className="mv-lado" data-testid={estado === 'A_LA_VENTA' ? undefined : 'plan-sin-vender'}><Sello tono={s.tono}>{s.texto}</Sello></span>;
}

export interface FilaPlanMovil { plan: PlanTarifa; clientas: number; cobertura: string }
interface ManejadoresPlan {
  mueveDinero: boolean; onEditar: (p: PlanTarifa) => void; onBorrar: (p: PlanTarifa) => void; onPonerALaVenta: (p: PlanTarifa) => void; onVerContratadas?: (p: PlanTarifa) => void;
}

export function CatalogoMovil({ filas, vista, tipo, onTipo, tipos, cuantas, busqueda, onBusqueda, buscarEn, cifras, vacio, ...m }: {
  filas: readonly FilaPlanMovil[]; vista: VistaPaquetes; tipo: FiltroTipo; onTipo: (t: FiltroTipo) => void; tipos: Record<TipoPlan, string>; cuantas: Record<TipoPlan, number>;
  busqueda: string; onBusqueda: (v: string) => void; buscarEn: string; cifras: ReactNode;
  /** No hay ninguna de este tipo todavía. */
  vacio?: ReactNode;
} & ManejadoresPlan) {
  const abierta = useStudio().studio?.bonosCombinadosVentaAbierta;
  const [ver, setVer] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const abierto = filas.find((f) => f.plan.id === ver);
  const conMenu = filas.find((f) => f.plan.id === menu);
  // Con la venta de bonos combinados cerrada no se ofrece: no la vendería.
  const vendible = (p: PlanTarifa) => !p.activo && p.precio > 0 && !ventaCerrada(p, abierta);
  const accionesDe = ({ plan }: FilaPlanMovil): Accion[] => [
    { texto: 'Editar', icono: Pencil, alElegir: () => m.onEditar(plan) },
    ...(m.onVerContratadas ? [{ texto: 'Ver quién la tiene', icono: Users, alElegir: () => m.onVerContratadas?.(plan) }] : []),
    ...(vendible(plan) ? [{ texto: 'Ponerla a la venta', icono: ShoppingBag, nota: 'Sale en la Caja y en la web', alElegir: () => m.onPonerALaVenta(plan) }] : []),
    { texto: 'Eliminar', icono: Trash2, peligro: true, alElegir: () => m.onBorrar(plan) },
  ];
  return (
    <>
      <Buscador valor={busqueda} alCambiar={onBusqueda} etiqueta={`Buscar en ${buscarEn}`} />
      <Chips
        data-tour="paquetes-tipos" etiqueta="Tipo de tarifa" activo={tipo} alElegir={(t) => onTipo(t as FiltroTipo)}
        chips={[{ id: 'TODOS', texto: 'Todas' }, ...(['MENSUAL', 'BONO', 'PUNTUAL'] as const).map((t) => ({ id: t, texto: tipos[t], n: cuantas[t] }))]}
      />
      {cifras}
      <div data-tour="paquetes-lista">
        {vacio ?? (filas.length === 0 ? <Vacio titulo={`Sin resultados para "${busqueda}".`}>Prueba con otro nombre o cambia el tipo.</Vacio> : vista === 'tarjetas' ? (
          <ul>
            {filas.map((f) => (
              <li key={f.plan.id}>
                <Tarjeta etiqueta={f.plan.nombre}>
                  <div className="mv-plan"><b>{f.plan.nombre}</b><div>{nombreDeTipo(f.plan)}</div></div>
                  <DetallePlan f={f} estado={estadoDeVenta(f.plan, abierta)} {...m} />
                  {m.mueveDinero && <div className="mv-botones mv-hueco" data-par><Boton onClick={() => m.onEditar(f.plan)}>Editar</Boton><Boton aria-label={`Acciones de ${f.plan.nombre}`} aria-haspopup="dialog" onClick={() => setMenu(f.plan.id)}>Más</Boton></div>}
                </Tarjeta>
              </li>
            ))}
          </ul>
        ) : (
          <ul>
            {filas.map((f) => {
              const { plan, clientas } = f;
              const Icono = ICONO_TIPO[plan.tipo];
              const estado = estadoDeVenta(plan, abierta);
              return (
                <li key={plan.id}>
                  <FilaConBoton
                    data-testid="fila-plan-movil" mosaico={<Mosaico><Icono size={24} /></Mosaico>} titulo={plan.nombre} alPulsar={() => setVer(plan.id)}
                    datos={[
                      `${precioCorto(plan.precio)}${plan.tipo === 'MENSUAL' ? ` / ${nombrePeriodo(plan)}` : ''}`,
                      datosDeTarjeta(plan).sesiones, clientas > 0 && `${clientas} ${clientas === 1 ? 'la tiene' : 'la tienen'}`,
                      estado === 'VENTA_CERRADA' && 'Venta cerrada',
                    ]}
                    derecha={(
                      <>
                        {estado !== 'VENTA_CERRADA' && <SelloVenta estado={estado} />}
                        {m.mueveDinero && <button type="button" className="mv-mas mv-encima" aria-label={`Acciones de ${plan.nombre}`} aria-haspopup="dialog" onClick={() => setMenu(plan.id)}><Ellipsis size={22} aria-hidden /></button>}
                      </>
                    )}
                  />
                </li>
              );
            })}
          </ul>
        ))}
      </div>
      <Hoja abierta={!!abierto} titulo={abierto?.plan.nombre ?? ''} sub={abierto && nombreDeTipo(abierto.plan)} alCerrar={() => setVer(null)}>
        {abierto && (
          <>
            <Tarjeta><DetallePlan f={abierto} estado={estadoDeVenta(abierto.plan, abierta)} {...m} onVerContratadas={m.onVerContratadas && ((p) => { setVer(null); m.onVerContratadas?.(p); })} /></Tarjeta>
            {m.mueveDinero && (
              <div className="mv-botones mv-hueco">
                <Boton tono="negro" onClick={() => { setVer(null); m.onEditar(abierto.plan); }}>Editar</Boton>
                {vendible(abierto.plan) && <Boton onClick={() => { setVer(null); m.onPonerALaVenta(abierto.plan); }}>Ponerla a la venta</Boton>}
                <Boton tono="rojo" onClick={() => { setVer(null); m.onBorrar(abierto.plan); }}>Eliminar</Boton>
              </div>
            )}
          </>
        )}
      </Hoja>
      <HojaAcciones abierta={!!conMenu} titulo={conMenu?.plan.nombre ?? ''} acciones={conMenu ? accionesDe(conMenu) : []} alCerrar={() => setMenu(null)} />
    </>
  );
}

/** Todo lo que la tabla y la tarjeta del ordenador dicen de una tarifa. */
function DetallePlan({ f: { plan, clientas, cobertura }, estado, onVerContratadas }: { f: FilaPlanMovil; estado: EstadoDeVenta; onVerContratadas?: (p: PlanTarifa) => void }) {
  const d = datosDeTarjeta(plan);
  return (
    <>
      <Renglon texto="Precio" fuerte valor={`${precioCorto(plan.precio)}${plan.tipo === 'MENSUAL' ? ` / ${nombrePeriodo(plan)}` : ''}`} />
      {d.porSesion !== null && <Renglon texto="Por sesión" valor={precioCorto(d.porSesion)} />}
      {(plan.matricula ?? 0) > 0 && <Renglon texto="Matrícula la primera vez" valor={precioCorto(plan.matricula ?? 0)} />}
      <Renglon texto="Sesiones" valor={d.sesiones} />
      <Renglon texto="Caducidad" valor={d.caducidad} />
      <Renglon texto="La tienen ahora" valor={clientas} alPulsar={onVerContratadas && clientas > 0 ? () => onVerContratadas(plan) : undefined} />
      <Renglon texto={SELLO[estado].texto} nota={
        estado === 'VENTA_CERRADA' ? VENTA_CERRADA : estado === 'BORRADOR' ? 'Ponle precio y ponla a la venta' : estado === 'RETIRADA' ? 'No sale en la Caja ni en la web' : 'Sale en la Caja y en la web'
      } />
      <div className="mv-lineas mv-lineas-pie">
        <p data-testid="cobertura-plan">{cobertura}</p>
        {plan.esPrueba && <p>Solo primera visita, en el widget «Clase de prueba»</p>}
        {plan.ofertaHasta && <p>Oferta hasta {formatFechaLarga(plan.ofertaHasta)}</p>}
        {plan.descripcion && <p>{plan.descripcion}</p>}
      </div>
    </>
  );
}

/** El catálogo se puede ver en lista o en tarjetas también aquí. */
export const accionesDeVista = (vista: VistaPaquetes, onVista: (v: VistaPaquetes) => void): Accion[] => [
  vista === 'lista'
    ? { texto: 'Ver en tarjetas', nota: 'Con todo lo de cada tarifa a la vista', icono: LayoutGrid, alElegir: () => onVista('tarjetas') }
    : { texto: 'Ver en lista', icono: List, alElegir: () => onVista('lista') },
];

export function ProductosCajaMovil({ productos, categorias, onAbrir, onNuevo }: { productos: readonly ProductoPOS[]; categorias: Record<string, string>; onAbrir: (p: ProductoPOS) => void; onNuevo?: () => void }) {
  return (
    <>
      <ul>
        {productos.map((p) => {
          const stock = estadoStock(p.stock, p.stockMinimo ?? 0);
          return (
            <li key={p.id}>
              <Fila
                // eslint-disable-next-line @next/next/no-img-element -- foto subida por el estudio, no un asset conocido en build
                mosaico={<Mosaico>{p.imagenUrl ? <img src={p.imagenUrl} alt="" /> : <ShoppingBag size={24} />}</Mosaico>}
                titulo={p.nombre} alPulsar={() => onAbrir(p)}
                datos={[
                  categorias[p.categoria],
                  stock === 'AGOTADO' ? <span data-mal>Agotado</span> : stock === 'BAJO' ? <span data-mal>Quedan {p.stock}</span> : stock !== 'SIN_CONTROL' && `${p.stock} en stock`,
                ]}
                derecha={<span className="mv-lado"><span className="mv-importe">{p.precio.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €</span><Sello tono={p.activo ? 'verde' : undefined}>{p.activo ? 'Activo' : 'Inactivo'}</Sello></span>}
              />
            </li>
          );
        })}
      </ul>
      {onNuevo && <div className="mv-hueco"><Boton onClick={onNuevo}>Añadir producto</Boton></div>}
    </>
  );
}
