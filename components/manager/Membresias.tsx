'use client';

// Las tarifas del estudio en Tentare Manager, para el equipo: qué se vende, a cuánto y cuántos la tienen. Quien mueve dinero
// en el panel (la propietaria y recepción) puede además ponerla o quitarla de la venta, y crearlas o editarlas con el
// editor del panel (`/productos`). Nada se guarda en el móvil.

import { useCallback, useState } from 'react';
import { EyeOff, Pencil, Plus, Repeat, Store, Tag, Zap, type LucideIcon } from 'lucide-react';
import { TodasLasOpciones } from './DelPanel';
import { useManager } from './contexto';
import Link, { useRouter } from './enlace';
import { HojaAcciones, type AccionHoja } from './hojas';
import { AvisoLectura, Cabecera, Datos, Esqueleto, Pantalla, Seccion, Vacio } from './piezas';
import { seccionesDelEstudio } from './pestanas';
import { SoloSi } from './SoloSi';
import { Fallo, useRecordado } from './use-servidor';
import { leerMembresias, ponerALaVenta } from '@/lib/gestion/cliente-membresias';
import { ventaDe, type MembresiaGestion } from '@/lib/gestion/membresias-reglas';
import { useLectura } from '@/lib/gestion/use-lectura';
import { puedeMoverDinero, puedeVer } from '@/lib/permisos-reglas';
import { precioCorto } from '@/lib/planes/cifras-paquetes';
import { NOMBRE_TIPO_PLAN } from '@/lib/planes/formulario';
import type { TipoPlan } from '@/lib/types';
import { formatFechaLarga } from '@/lib/utils';

const TIPOS: Array<{ tipo: TipoPlan; chip: string; Icono: LucideIcon }> = [
  { tipo: 'MENSUAL', chip: 'Cuotas', Icono: Repeat },
  { tipo: 'BONO', chip: 'Bonos', Icono: Zap },
  { tipo: 'PUNTUAL', chip: 'Sueltas', Icono: Tag },
];
const iconoDe = Object.fromEntries(TIPOS.map((t) => [t.tipo, t.Icono])) as Record<TipoPlan, LucideIcon>;

const precioDe = (m: MembresiaGestion) => `${precioCorto(m.precio)}${m.periodo ? ` / ${m.periodo}` : ''}`;
const clientesDe = (n: number) => (n === 0 ? 'Nadie la tiene' : n === 1 ? '1 cliente' : `${n} clientes`);

export function Membresias() {
  const { sesion } = useManager();
  return <SoloSi puede={sesion.capacidades.equipo}><Catalogo /></SoloSi>;
}

function Catalogo() {
  const { sesion, alCaducar } = useManager();
  const router = useRouter();
  const cargar = useCallback(() => leerMembresias(sesion), [sesion]);
  const { datos, leidoEn, error, refrescar } = useLectura({ sesion, que: 'membresias', cargar, alCaducar });
  const [tipo, setTipo] = useRecordado<TipoPlan | 'todas'>('membresias', 'todas');
  const [abierta, setAbierta] = useState<MembresiaGestion | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  const hay = TIPOS.filter((t) => datos?.some((m) => m.tipo === t.tipo));
  // El filtro que se recuerda puede ser de un tipo que ya no hay.
  const elegido = hay.some((t) => t.tipo === tipo) ? tipo : 'todas';
  const visibles = (datos ?? []).filter((m) => elegido === 'todas' || m.tipo === elegido);

  const cambiar = async (m: MembresiaGestion) => {
    if (guardando) return;
    setGuardando(m.id);
    setFallo(null);
    const r = await ponerALaVenta(sesion, m, !m.activo);
    if (!r.ok) setFallo(r.error);
    await refrescar();
    setGuardando(null);
  };
  // Crear y editar es el editor del panel, con quien ya podía usarlo allí.
  const edita = puedeMoverDinero(sesion.rol) && puedeVer(sesion.rol, '/productos');
  const acciones: AccionHoja[] = !abierta || !puedeMoverDinero(sesion.rol) ? [] : [
    ...(edita ? [{ texto: 'Editar', icono: <Pencil aria-hidden size={20} />, alElegir: () => router.push(`/productos?tab=planes&editar=${encodeURIComponent(abierta.id)}`) }] : []),
    ...(abierta.activo ? [{ texto: 'Quitar de la venta', icono: <EyeOff aria-hidden size={20} />, alElegir: () => { void cambiar(abierta); } }]
      : abierta.precio > 0 && !abierta.ventaCerrada ? [{ texto: 'Poner a la venta', icono: <Store aria-hidden size={20} />, alElegir: () => { void cambiar(abierta); } }] : []),
  ];

  return (
    <Pantalla>
      <Cabecera titulo="Membresías" secciones={seccionesDelEstudio(sesion)} />
      {edita && (
        <Link href="/productos?tab=planes&nueva=1" className="gm-boton gm-principal" data-testid="crear-tarifa"><Plus aria-hidden size={18} />Crear cuota o bono</Link>
      )}
      {hay.length > 1 && (
        <div className="gm-chips" role="group" aria-label="Qué se ve">
          {[{ tipo: 'todas' as const, chip: 'Todas' }, ...hay].map((t) => (
            <button key={t.tipo} type="button" className="gm-chip" aria-pressed={elegido === t.tipo} onClick={() => setTipo(t.tipo)}>{t.chip}</button>
          ))}
        </div>
      )}
      {!datos ? (error ? <Fallo error={error} reintentar={() => void refrescar()} /> : <Esqueleto />) : (
        <div className="gm-aparece">
          <AvisoLectura error={error} leidoEn={leidoEn} alReintentar={() => void refrescar()} />
          {fallo && <p role="alert" className="gm-nota" data-error>{fallo}</p>}
          {datos.length === 0 ? <Vacio titulo="Todavía no hay tarifas" texto={edita ? 'Crea la primera con el botón de arriba.' : 'Las crea la propietaria.'} /> : (
            <Seccion etiqueta="Tus tarifas" plana>
              {visibles.map((m) => {
                const Icono = iconoDe[m.tipo];
                const venta = ventaDe(m);
                return (
                  <li key={m.id}>
                    <button type="button" className="gm-fila gm-fila-boton" data-testid="membresia-manager" aria-busy={guardando === m.id || undefined} onClick={() => setAbierta(m)}>
                      <span className="gm-mosaico" data-neutro="" aria-hidden><Icono size={20} /></span>
                      <span className="gm-fila-centro">
                        <span className="gm-fila-cabeza">
                          <span className="gm-fila-titulo">{m.nombre}</span>
                          <span className="gm-etiqueta" data-tono={venta.tono}>{venta.texto}</span>
                        </span>
                        <Datos>{[
                          m.precio > 0 ? <span key="p" className="gm-num" data-fuerte="">{precioDe(m)}</span> : <span key="p">Sin precio</span>,
                          <span key="i">{m.incluye}</span>,
                        ]}</Datos>
                      </span>
                    </button>
                  </li>
                );
              })}
            </Seccion>
          )}
        </div>
      )}

      <HojaAcciones
        abierta={abierta !== null}
        titulo={abierta?.nombre ?? ''}
        sub={abierta ? [NOMBRE_TIPO_PLAN[abierta.tipo], ventaDe(abierta).texto].join(' · ') : undefined}
        textoCerrar="Cerrar"
        alCerrar={() => setAbierta(null)}
        acciones={acciones}
      >
        {abierta && (
          <dl className="gm-ficha">
            <Dato que="Precio">{abierta.precio > 0 ? precioDe(abierta) : 'Sin precio'}</Dato>
            {abierta.matricula > 0 && <Dato que="Matrícula">{precioCorto(abierta.matricula)} la primera vez</Dato>}
            <Dato que="Incluye">{abierta.incluye}</Dato>
            <Dato que="Clases">{abierta.clases.length ? abierta.clases.join(' · ') : 'Todas'}</Dato>
            {abierta.porSesion !== null && <Dato que="Por sesión">{precioCorto(abierta.porSesion)}</Dato>}
            <Dato que={abierta.tipo === 'MENSUAL' ? 'Renovación' : 'Caducidad'}>{abierta.caducidad}</Dato>
            <Dato que="La tienen">{clientesDe(abierta.clientes)}</Dato>
            {abierta.ofertaHasta && <Dato que="Oferta hasta">{formatFechaLarga(abierta.ofertaHasta)}</Dato>}
            {abierta.ventaCerrada && <Dato que="Venta">La de bonos combinados está cerrada: no sale en la Caja ni en la web</Dato>}
            {abierta.esPrueba && <Dato que="Para">Solo primera visita</Dato>}
          </dl>
        )}
      </HojaAcciones>
      <TodasLasOpciones ruta="/productos" texto="Todas las opciones de cuotas y bonos" />
    </Pantalla>
  );
}

function Dato({ que, children }: { que: string; children: React.ReactNode }) {
  return <div><dt>{que}</dt><dd>{children}</dd></div>;
}
