'use client';

// Festivos en el teléfono (diseño aprobado): los días en lista, con su hoja de calendario a la izquierda, y todo lo que se puede
// hacer con cada uno en la hoja que sube al tocarlo. Los datos, las decisiones y los diálogos son los de `pantalla-festivos.tsx`.

import { useState } from 'react';
import { CalendarCheck2, CalendarDays, CalendarX2, DoorOpen, Ellipsis, ExternalLink, PenLine, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  Aviso, BarraSeleccion, Boton, BotonCabecera, Buscador, Cabecera, Chips, Cifra, Cifras, Fila, Hoja, HojaAcciones, Mosaico, Pantalla, Renglon,
  RenglonInterruptor, Seccion, Sello, Tarjeta, Vacio, type Accion,
} from '@/components/movil/piezas';
import { hojaDeCalendario, TEXTO_AMBITO, type FestivoDeLaLista } from '@/lib/festivos/lista';
import type { ListaDelEstudio } from '@/lib/festivos/modulo-cliente';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const diaDe = (fecha: string) => Number(fecha.slice(8));
const mesDe = (fecha: string) => MESES[Number(fecha.slice(5, 7)) - 1];

export interface FilaConfiguracion { titulo: string; texto: string; valor: string; href: string | null }

export function FestivosMovil(p: {
  estado: 'cargando' | 'listo' | 'error' | 'no_disponible';
  datos: ListaDelEstudio | null;
  hoy: string;
  grupos: ReadonlyArray<{ anio: number; festivos: FestivoDeLaLista[] }>;
  anios: readonly number[]; anio: number | 'todos'; alElegirAnio: (a: number | 'todos') => void;
  cifras: { proximo: Pick<FestivoDeLaLista, 'fecha' | 'nombre'> | null; diasHastaProximo: number | null; esteAnio: number; siguiente: number };
  vista: 'lista' | 'config'; alElegirVista: (v: 'lista' | 'config') => void;
  busqueda: string; alBuscar: (v: string) => void;
  ocultarPasados: boolean; alOcultarPasados: (v: boolean) => void;
  seleccion: ReadonlySet<string>; alSeleccionar: (s: Set<string>) => void;
  /** Lo marcado que se ve con los filtros puestos. */
  seleccionados: FestivoDeLaLista[];
  faltanLocales: boolean; ocupado: boolean;
  alAnadir: (modo: 'buscar' | 'manual') => void; alComprobar: () => void; alReintentar: () => void;
  alAbrir: (f: FestivoDeLaLista) => void; alCerrar: (f: FestivoDeLaLista) => void; alQuitar: (l: FestivoDeLaLista[]) => void;
  configuracion: readonly FilaConfiguracion[]; cerrarElCentro: string | null;
}) {
  const { datos, hoy, cifras, ocupado } = p;
  const [mas, setMas] = useState(false);
  const [filtros, setFiltros] = useState(false);
  const [marcando, setMarcando] = useState(false);
  const [tocado, setTocado] = useState<{ festivo: FestivoDeLaLista; abierta: boolean } | null>(null);
  const listo = p.estado === 'listo' && !!datos;
  const hay = listo && datos.festivos.length > 0;
  const quitables = p.grupos.some(g => g.festivos.some(f => f.id));
  const dejarDeMarcar = () => { setMarcando(false); p.alSeleccionar(new Set()); };
  const alternar = (f: FestivoDeLaLista) => {
    if (!f.id) return;
    const otra = new Set(p.seleccion);
    if (!otra.delete(f.id)) otra.add(f.id);
    p.alSeleccionar(otra);
  };
  const { proximo, diasHastaProximo: dias } = cifras;

  return (
    <Pantalla data-testid="pantalla-festivos">
      <Cabecera
        titulo="Festivos" vista={p.vista}
        vistas={hay ? [
          { id: 'lista', texto: 'Listado', alElegir: () => p.alElegirVista('lista') },
          { id: 'config', texto: 'Configuración', alElegir: () => p.alElegirVista('config') },
        ] : undefined}
      >
        {listo && (
          <>
            <BotonCabecera etiqueta="Más acciones" Icono={Ellipsis} aria-haspopup="dialog" onClick={() => setMas(true)} />
            <BotonCabecera etiqueta="Añadir festivos" Icono={Plus} aria-haspopup="dialog" onClick={() => p.alAnadir('buscar')} />
          </>
        )}
      </Cabecera>

      {p.estado === 'cargando' && <div className="mv-esperando" aria-hidden>{[0, 1, 2, 3, 4].map(i => <i key={i} className="animate-pulse" />)}</div>}
      {p.estado === 'no_disponible' && <div data-testid="festivos-no-disponible"><Vacio titulo="Festivos aún no está disponible para tu estudio" /></div>}
      {p.estado === 'error' && <Aviso accion={{ texto: 'Reintentar', alPulsar: p.alReintentar }}>No se han podido leer tus festivos.</Aviso>}

      {listo && !hay && (
        <Vacio
          titulo="Pon los festivos de tu estudio"
          accion={<><Boton tono="negro" onClick={() => p.alAnadir('buscar')}>Buscar los de mi localidad</Boton><Boton onClick={() => p.alAnadir('manual')}>Añadir uno a mano</Boton></>}
        >
          {datos.comunidad ? '' : 'No sabemos tu comunidad por la dirección del estudio, así que aún no tienes los oficiales. '}
          Te enseñamos todos, los del boletín oficial y las fiestas locales, y añades los que quieras.
        </Vacio>
      )}

      {hay && p.vista === 'lista' && (
        <>
          <Cifras>
            <Cifra
              que="Próximo festivo" cuanto={proximo ? `${diaDe(proximo.fecha)} ${mesDe(proximo.fecha)}` : '—'} neutra
              variacion={dias === null ? 'No queda ninguno' : dias === 0 ? 'es hoy' : dias === 1 ? 'mañana' : `en ${dias} días`}
            />
            <Cifra que={`Quedan en ${hoy.slice(0, 4)}`} cuanto={cifras.esteAnio} />
            <Cifra que={`En ${Number(hoy.slice(0, 4)) + 1}`} cuanto={cifras.siguiente} />
          </Cifras>
          {p.faltanLocales && (
            <Aviso data-testid="festivos-faltan-locales" accion={{ texto: 'Buscar con IA', alPulsar: () => p.alAnadir('buscar') }}>
              <b>Faltan las fiestas locales{datos.localidad ? ` de ${datos.localidad}` : ''}</b>
              <p>Son dos al año y no vienen en el boletín de tu comunidad. La IA te las propone con su fuente y tú eliges.</p>
            </Aviso>
          )}
          <Buscador
            valor={p.busqueda} alCambiar={p.alBuscar} etiqueta="Buscar un festivo" seleccionando={marcando} alFiltrar={() => setFiltros(true)}
            alSeleccionar={quitables || marcando ? () => (marcando ? dejarDeMarcar() : setMarcando(true)) : undefined}
          />
          {p.anios.length > 1 && (
            <Chips
              etiqueta="Año" activo={String(p.anio)} alElegir={id => p.alElegirAnio(id === 'todos' ? 'todos' : Number(id))}
              chips={[{ id: 'todos', texto: 'Todos' }, ...p.anios.map(a => ({ id: String(a), texto: String(a) }))]}
            />
          )}
          {marcando && <div className="mv-pie-lista"><span>Marca los que quieras quitar. Los oficiales no se quitan.</span></div>}
          {p.grupos.length === 0 ? (
            <Vacio titulo={p.busqueda ? 'Ningún festivo se llama así' : 'No te quedan festivos en estas fechas'} />
          ) : p.grupos.map(g => (
            <section key={g.anio} aria-label={`Festivos de ${g.anio}`}>
              <Seccion titulo={String(g.anio)} n={g.festivos.length} />
              {g.festivos.map(f => {
                const marcada = !!f.id && p.seleccion.has(f.id);
                return (
                  <Fila
                    key={`${f.origen}-${f.fecha}`} data-testid="festivo-fila" data-fecha={f.fecha} data-pasado={f.fecha < hoy ? '' : undefined}
                    mosaico={<Mosaico marcado={marcada}><small>{mesDe(f.fecha)}</small><b>{diaDe(f.fecha)}</b></Mosaico>}
                    titulo={f.nombre} aria-pressed={marcando ? marcada : undefined} disabled={marcando && !f.id}
                    datos={[hojaDeCalendario(f.fecha).semana, TEXTO_AMBITO[f.ambito], f.origen === 'ia' && 'Con IA']}
                    derecha={f.estado === 'cerrado' ? <Sello>Cerrado</Sello> : f.estado === 'abierto' ? <Sello tono="verde">Abres</Sello> : undefined}
                    alPulsar={() => (marcando ? alternar(f) : setTocado({ festivo: f, abierta: true }))}
                  />
                );
              })}
            </section>
          ))}
          <p className="mv-gris mv-pie-texto">
            {datos.comunidad
              ? `Los oficiales de ${datos.comunidad} salen del boletín (el BOE y el de la comunidad) y no se quitan: si un día abres, dilo con «Abrimos igualmente». `
              : 'No sabemos tu comunidad por la dirección del estudio: los de la lista son los que has añadido. '}
            Añadir o quitar un festivo no cancela ninguna clase.
          </p>
        </>
      )}

      {hay && p.vista === 'config' && (
        <>
          <Seccion titulo="Si cierras un festivo" />
          <p className="mv-texto-largo">Lo que pasa con sus clases. Cerrar siempre te lo pregunta antes.</p>
          <Tarjeta rayas etiqueta="Configuración de festivos">
            {p.configuracion.map(f => <Renglon key={f.titulo} texto={f.titulo} nota={f.texto} valor={f.valor} href={f.href ?? undefined} />)}
          </Tarjeta>
          <Seccion titulo="¿Cierras varios días seguidos?" />
          <Tarjeta>
            <Renglon Icono={CalendarX2} texto="Cerrar el centro" nota="Vacaciones, un puente largo o una reforma." href={p.cerrarElCentro ?? undefined} />
          </Tarjeta>
        </>
      )}

      <HojaAcciones
        abierta={mas} titulo="Festivos" alCerrar={() => setMas(false)}
        acciones={[
          { texto: 'Comprobar clases', icono: CalendarCheck2, nota: 'Qué clases caen en festivo, y decidir', alElegir: p.alComprobar },
          { texto: 'Buscar los de mi localidad', icono: Sparkles, nota: 'Los oficiales y las fiestas locales', alElegir: () => p.alAnadir('buscar') },
          { texto: 'Añadir uno a mano', icono: PenLine, alElegir: () => p.alAnadir('manual') },
        ]}
      />
      <Hoja abierta={filtros} titulo="Filtrar" alCerrar={() => setFiltros(false)}>
        <Tarjeta><RenglonInterruptor texto="Ocultar pasados" valor={p.ocultarPasados} alCambiar={p.alOcultarPasados} /></Tarjeta>
      </Hoja>
      <HojaAcciones
        abierta={!!tocado?.abierta} titulo={tocado?.festivo.nombre ?? ''} alCerrar={() => setTocado(t => t && { ...t, abierta: false })}
        sub={tocado && `${hojaDeCalendario(tocado.festivo.fecha).semana} ${diaDe(tocado.festivo.fecha)} ${mesDe(tocado.festivo.fecha)} ${tocado.festivo.fecha.slice(0, 4)} · ${TEXTO_AMBITO[tocado.festivo.ambito]}`}
        acciones={tocado ? accionesDe(tocado.festivo) : []}
      />
      {marcando && p.seleccionados.length > 0 && (
        <BarraSeleccion etiqueta="Festivos seleccionados" texto={p.seleccionados.length === 1 ? '1 seleccionado' : `${p.seleccionados.length} seleccionados`}>
          <button type="button" disabled={ocupado} onClick={() => p.alQuitar(p.seleccionados)}>Quitar</button>
        </BarraSeleccion>
      )}
    </Pantalla>
  );

  function accionesDe(f: FestivoDeLaLista): Accion[] {
    const futuro = f.fecha > hoy;
    return [
      ...(futuro && f.estado === null ? [
        { texto: 'Abrimos igualmente', icono: DoorOpen, nota: 'Se apunta y no te lo volvemos a preguntar', apagada: ocupado, alElegir: () => p.alAbrir(f) },
        { texto: 'Cerrar ese día', icono: CalendarX2, nota: 'Se cancelan sus clases avisando a quien tenía reserva', apagada: ocupado, alElegir: () => p.alCerrar(f) },
      ] : []),
      ...(futuro ? [{ texto: 'Ver ese día', icono: CalendarDays, href: `/calendario?fecha=${f.fecha}` }] : []),
      ...(f.fuenteUrl ? [{ texto: 'Ver la fuente', icono: ExternalLink, nota: (f.origen === 'oficial' ? f.fuente?.split(',')[0] : f.fuente) ?? undefined, href: f.fuenteUrl, externo: true }] : []),
      ...(f.id ? [{ texto: 'Quitar de la lista', icono: Trash2, peligro: true, apagada: ocupado, alElegir: () => p.alQuitar([f]) }] : []),
    ];
  }
}
