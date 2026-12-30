'use client';

// Citas en el teléfono con el diseño aprobado (30-dic-2026). Solo presentación: qué se puede hacer con cada cita, los permisos y el
// cobro los decide la página, los mismos que en el ordenador.

import { useState, type ReactNode } from 'react';
import { CheckCircle2, CirclePlus, Ellipsis, Euro, ListFilter, Upload, UserRound, XCircle } from 'lucide-react';
import { Aviso, Boton, BotonCabecera, Cabecera, Chips, Cifra, Cifras, FilaConBoton, HojaAcciones, HojaElegir, Mosaico, Pantalla, Seccion, Sello, Vacio, type Accion, type Tono } from '@/components/movil/piezas';
import type { Cita, EstadoCita } from '@/lib/types';
import { capitalizarPrimera, formatEuro, formatHoraCorta } from '@/lib/utils';

export interface CitaMovil {
  cita: Cita; cliente: string; correo: string; clienteId: string | null; instructor: string; tipo: string; estado: string; esNuevo: boolean; minutos: number;
  /** El recibo ya existe aunque la cita siga sin marcarse cobrada: no se ofrece cobrar otra vez. */
  yaGenerado: boolean;
}
type Pestana = 'proximas' | 'historial';

const TONO: Record<EstadoCita, Tono | undefined> = { PENDIENTE: 'amarillo', CONFIRMADA: 'azul', COMPLETADA: 'verde', CANCELADA: undefined, NO_ASISTIO: 'rosa' };
const DIA = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const DIA_CON_ANO = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

export function CitasMovil(p: {
  citas: CitaMovil[]; hayCitas: boolean; resumen: string; metricas: ReadonlyArray<{ label: string; value: string; title?: string }>;
  pestana: Pestana; onPestana: (t: Pestana) => void;
  instructores: ReadonlyArray<{ id: string; nombre: string }>; instructor: string; onInstructor: (id: string) => void;
  gestiona: boolean; verPrecio: boolean; puedeCobrar: boolean;
  onNueva: () => void; onCompletar: (id: string) => void; onCancelar: (id: string) => void; onCobrar: (id: string) => void; onToggleFisio: (id: string) => void;
  error: ReactNode;
}) {
  const [hoja, setHoja] = useState<'mas' | 'filtrar' | null>(null);
  const [abiertaId, setAbiertaId] = useState<string | null>(null);
  const cerrar = () => setHoja(null);
  const abierta = p.citas.find(c => c.cita.id === abiertaId);

  const accionesDe = ({ cita, clienteId, yaGenerado }: CitaMovil): Accion[] => {
    const viva = cita.estado === 'PENDIENTE' || cita.estado === 'CONFIRMADA';
    const conPrecio = p.verPrecio && cita.precio != null;
    const fisio = cita.tipo === 'FISIOTERAPIA';
    return [
      ...(viva && p.gestiona ? [{ texto: 'Completar', icono: CheckCircle2, alElegir: () => p.onCompletar(cita.id) }] : []),
      ...(conPrecio && !cita.pagada && !fisio && p.puedeCobrar && !yaGenerado ? [{ texto: 'Registrar cobro', nota: formatEuro(cita.precio!), icono: Euro, alElegir: () => p.onCobrar(cita.id) }] : []),
      ...(conPrecio && fisio ? [{ texto: cita.pagada ? 'Desmarcar el pago' : 'Marcar como pagada', nota: 'Marca simple, sin factura', icono: Euro, alElegir: () => p.onToggleFisio(cita.id) }] : []),
      ...(clienteId && p.gestiona ? [{ texto: 'Ver su ficha', icono: UserRound, href: `/clientas/${clienteId}` }] : []),
      ...(viva && p.gestiona ? [{ texto: 'Cancelar la cita', icono: XCircle, peligro: true, alElegir: () => p.onCancelar(cita.id) }] : []),
    ];
  };

  const porDia = new Map<string, CitaMovil[]>();
  for (const c of p.citas) {
    const d = new Date(c.cita.inicio);
    const clave = capitalizarPrimera((d.getFullYear() === new Date().getFullYear() ? DIA : DIA_CON_ANO).format(d));
    porDia.set(clave, [...(porDia.get(clave) ?? []), c]);
  }

  return (
    <Pantalla data-tour="citas-vista">
      <Cabecera titulo="Citas" sub={p.resumen}>
        {p.instructores.length > 1 && <BotonCabecera etiqueta="Filtrar por instructor" Icono={ListFilter} aria-haspopup="dialog" data-puestos={p.instructor === 'all' ? undefined : 1} onClick={() => setHoja('filtrar')} />}
        {p.gestiona && <BotonCabecera etiqueta="Nueva cita" Icono={CirclePlus} onClick={p.onNueva} />}
        {p.gestiona && <BotonCabecera etiqueta="Más" Icono={Ellipsis} aria-haspopup="dialog" onClick={() => setHoja('mas')} />}
      </Cabecera>
      <HojaAcciones abierta={hoja === 'mas'} titulo="Citas" alCerrar={cerrar} acciones={[{ texto: 'Importar citas', nota: 'De tu programa anterior', icono: Upload, href: '/citas/importar' }]} />
      <HojaElegir
        abierta={hoja === 'filtrar'} titulo="Instructor" alCerrar={cerrar} valor={p.instructor} alElegir={p.onInstructor}
        opciones={[{ id: 'all', texto: 'Todos' }, ...p.instructores.map(i => ({ id: i.id, texto: i.nombre }))]}
      />
      {p.error && <div role="alert"><Aviso tono="amarillo">{p.error}</Aviso></div>}
      <Cifras>
        {p.metricas.map(m => <Cifra key={m.label} que={m.label} cuanto={<span title={m.title}>{m.value}</span>} />)}
      </Cifras>
      <Chips etiqueta="Qué citas ver" activo={p.pestana} alElegir={id => p.onPestana(id as Pestana)} chips={[{ id: 'proximas', texto: 'Próximas' }, { id: 'historial', texto: 'Historial' }]} />
      {p.citas.length === 0 && (p.hayCitas ? (
        <Vacio titulo="No hay citas que mostrar" accion={p.instructor !== 'all' && <Boton onClick={() => p.onInstructor('all')}>Quitar el filtro</Boton>}>
          {p.pestana === 'proximas' ? 'No queda ninguna por delante.' : 'Aquí salen las que ya han pasado.'}
        </Vacio>
      ) : (
        <Vacio titulo="Reserva tu primera cita" accion={p.gestiona && <Boton tono="negro" onClick={p.onNueva}>Reservar una cita</Boton>}>
          Las sesiones de una en una, con su hueco en la agenda y su precio, aparte de las clases de grupo.
        </Vacio>
      ))}
      {[...porDia.entries()].map(([dia, citas]) => (
        <section key={dia} aria-label={dia}>
          <Seccion titulo={dia} />
          <ul>
            {citas.map(c => {
              const { cita } = c;
              const conPrecio = p.verPrecio && cita.precio != null;
              const cobro = cita.pagada ? 'Cobrada' : c.yaGenerado && cita.tipo !== 'FISIOTERAPIA' ? 'Por confirmar' : 'Sin cobrar';
              const conAcciones = accionesDe(c).length > 0;
              return (
                <li key={cita.id} data-testid="fila-cita">
                  <FilaConBoton
                    mosaico={<Mosaico><span className="mv-hora"><b>{formatHoraCorta(cita.inicio)}</b><small>{formatHoraCorta(cita.fin)}</small></span></Mosaico>}
                    titulo={c.cliente} lee={conAcciones ? `Acciones de la cita de ${c.cliente}` : undefined}
                    sello={<Sello tono={TONO[cita.estado]}>{c.estado}</Sello>}
                    datos={[c.tipo, c.instructor, `${c.minutos} min`, c.esNuevo && 'Nuevo', conPrecio && <b key="p">{formatEuro(cita.precio!)}</b>, conPrecio && cobro]}
                    alPulsar={conAcciones ? () => setAbiertaId(cita.id) : undefined}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <HojaAcciones
        abierta={!!abierta} titulo={abierta?.cliente ?? ''} alCerrar={() => setAbiertaId(null)} acciones={abierta ? accionesDe(abierta) : []}
        sub={abierta && <>{abierta.tipo} con {abierta.instructor}{abierta.correo && <><br />{abierta.correo}</>}{abierta.cita.notas && <><br />{abierta.cita.notas}</>}</>}
      />
    </Pantalla>
  );
}
