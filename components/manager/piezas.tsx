'use client';

// Las piezas de Tentare Manager. Una sola jerarquía por pantalla: título, listas de filas y, dentro de una
// ficha, tarjetas muy redondas; nada de tarjetas dentro de tarjetas ni textos de ayuda fijos.
// Colores, sombras y tiempos: los del panel (Polaris 2, `app/estilos/panel-sistema.css`). Las hojas, en hojas.tsx.

import { useParams } from 'next/navigation';
import { useRef, useState, ViewTransition, type CSSProperties, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronLeft, Search, X } from 'lucide-react';
import { horaEnZona } from '@/lib/student/agenda-instructora';
import { etiquetaDia } from '@/lib/student/formato';
import { estadoClase, NOMBRE_ESTADO, type EstadoClase } from '@/lib/gestion/agenda-reglas';
import { iniciales } from '@/lib/mensajeria/presentacion';
import Link, { useRouter } from './enlace';
import { MenuDelTitulo, primerCampo } from './hojas';
import { adelantar, EMPUJE, FUNDIDO, loSabido, vieneDeVuelta, volver } from './recorrido';
import type { Pestana } from './pestanas';
import type { ClaseGestion } from '@/lib/gestion/cliente';

/** Una pantalla. Con `EMPUJE` llega desde la derecha y la de antes se aparta; con `FUNDIDO` aflora en su sitio; lo demás cambia en seco. */
export function Pantalla({ children, clase }: { children: ReactNode; clase?: string }) {
  const [vuelve] = useState(vieneDeVuelta);
  return (
    <ViewTransition
      enter={{ [EMPUJE[0]]: 'gm-entra', [FUNDIDO[0]]: clase === 'gm-menu' ? 'gm-asoma' : 'gm-aflora', default: 'none' }}
      exit={{ [EMPUJE[0]]: 'gm-sale', [FUNDIDO[0]]: 'gm-se-funde', default: 'none' }}
      default="none"
    >
      <main className={clase ? `gm-pantalla ${clase}` : 'gm-pantalla'} data-vuelve={vuelve || undefined}>{children}</main>
    </ViewTransition>
  );
}

/**
 * Título de la pantalla y, a la derecha, sus acciones juntas en una píldora. Con `atras`, la de dentro: flecha y título
 * pequeño. Con `secciones`, el título se pulsa y deja saltar a las otras.
 */
export function Cabecera({ titulo, sub, atras, accion, secciones }: {
  titulo: string; sub?: string | null; atras?: boolean; accion?: ReactNode; secciones?: readonly Pestana[];
}) {
  const router = useRouter();
  return (
    <header className="gm-cabecera" data-sub={atras || undefined}>
      {atras && (
        <button type="button" className="gm-circulo" aria-label="Atrás" onClick={() => volver(router)}>
          <ChevronLeft aria-hidden size={22} strokeWidth={2.2} />
        </button>
      )}
      <div className="gm-cabecera-texto">
        {secciones && secciones.length > 1 ? <TituloConMenu titulo={titulo} secciones={secciones} /> : <h1 className="gm-titulo">{titulo}</h1>}
        {sub && <p className="gm-sub">{sub}</p>}
      </div>
      {accion && <div className="gm-capsula">{accion}</div>}
    </header>
  );
}

function TituloConMenu({ titulo, secciones }: { titulo: string; secciones: readonly Pestana[] }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <h1 className="gm-titulo">
        <button type="button" className="gm-titulo-boton" aria-haspopup="dialog" aria-expanded={abierto} onClick={() => setAbierto(true)}>
          <span>{titulo}</span>
          <span className="gm-titulo-flecha" aria-hidden><ChevronDown size={16} strokeWidth={2.4} /></span>
        </button>
      </h1>
      <MenuDelTitulo abierta={abierto} etiqueta="Cambiar de sección" alCerrar={() => setAbierto(false)}>
        {secciones.map(({ href, texto, Icono }) => (
          <li key={href}>
            {texto === titulo ? (
              <button type="button" className="gm-panel-fila" aria-pressed onClick={() => setAbierto(false)}>
                <Icono aria-hidden size={20} /><span className="gm-fila-centro">{texto}</span><Check aria-hidden size={18} className="gm-check" />
              </button>
            ) : <Link href={href} transitionTypes={FUNDIDO} className="gm-panel-fila"><Icono aria-hidden size={20} /><span className="gm-fila-centro">{texto}</span></Link>}
          </li>
        ))}
      </MenuDelTitulo>
    </>
  );
}

/** Una línea cuando lo que se ve no está al día. Sin red no es un error: se dice desde cuándo es. */
export function AvisoLectura({ error, leidoEn, sinRed, alReintentar }: {
  error: 'sin-red' | 'servidor' | null; leidoEn: number | null; sinRed?: boolean; alReintentar: () => void;
}) {
  if (!error && !sinRed) return null;
  const desde = leidoEn ? ` · datos de las ${horaEnZona(new Date(leidoEn).toISOString())}` : '';
  return (
    <p className="gm-aviso" role="status" data-tono="aviso">
      {error === 'servidor' ? 'No se ha podido actualizar' : `Sin conexión${desde}`}
      <button type="button" className="gm-enlace" onClick={alReintentar}>Reintentar</button>
    </p>
  );
}

/** Un grupo de filas: en tarjeta o, si es la lista de la pantalla, sueltas (`plana`). */
export function Seccion({ titulo, children, etiqueta, contador, accion, plana, dinero }: {
  titulo?: string; children: ReactNode; etiqueta?: string;
  /** Cuántas hay, junto al título. */
  contador?: string | number;
  accion?: ReactNode;
  plana?: boolean;
  /** El título es un importe: se difumina con «Ocultar cifras». */
  dinero?: boolean;
}) {
  return (
    <section className="gm-seccion" aria-label={titulo ?? etiqueta}>
      {titulo && (
        <div className="gm-seccion-cabecera" data-plana={plana || undefined}>
          <h2 className="gm-seccion-titulo" data-dinero={dinero || undefined}>{titulo}</h2>
          {contador != null && <span className="gm-contador">{contador}</span>}
          {accion}
        </div>
      )}
      <ul className="gm-lista" data-plana={plana || undefined}>{children}</ul>
    </section>
  );
}

export function Vacio({ titulo, texto, icono, children }: { titulo: string; texto?: string; icono?: ReactNode; children?: ReactNode }) {
  return (
    <div className="gm-vacio">
      {icono && <span className="gm-vacio-icono" aria-hidden>{icono}</span>}
      <p className="gm-vacio-titulo">{titulo}</p>
      {texto && <p className="gm-vacio-texto">{texto}</p>}
      {children}
    </div>
  );
}

export function Esqueleto({ filas = 4 }: { filas?: number }) {
  return (
    <ul className="gm-lista gm-esqueleto" data-plana="" aria-hidden>
      {Array.from({ length: filas }, (_, i) => <li key={i} className="gm-fila"><span /><span /></li>)}
    </ul>
  );
}

/** Una ficha o una clase mientras se lee: con el título que ya decía la fila que se ha tocado, para que no cambie al llegar. */
export function Abriendo({ titulo, filas }: { titulo: string; filas?: number }) {
  const { id } = useParams<{ id: string }>();
  return <Pantalla><Cabecera atras {...(loSabido(id) ?? { titulo })} /><Esqueleto filas={filas} /></Pantalla>;
}

/** Las iniciales de una persona (redondas) o de una sede (cuadradas). Adorno: el nombre va siempre al lado. */
export function Iniciales({ nombre, cuadrada }: { nombre: string; cuadrada?: boolean }) {
  return <span className="gm-iniciales" data-cuadrada={cuadrada || undefined} aria-hidden>{iniciales(nombre)}</span>;
}

/** Datos cortos de una fila, separados por una raya fina. Los vacíos no salen. */
export function Datos({ children }: { children: Array<ReactNode> }) {
  return <span className="gm-datos">{children}</span>;
}

/** El campo de buscar. Al escribir sale una ✕ que lo vacía y lo suelta. */
export function Buscador({ valor, alCambiar, etiqueta, primero }: {
  valor: string; alCambiar: (texto: string) => void; etiqueta: string;
  /** Dentro de una hoja: al abrirla, el foco va al campo. */
  primero?: boolean;
}) {
  const campo = useRef<HTMLInputElement>(null);
  return (
    <div className="gm-buscador" data-lleno={valor ? '' : undefined}>
      <label className="gm-buscar">
        <Search aria-hidden size={18} />
        <input ref={campo} {...primerCampo(primero)} type="search" enterKeyHint="search" value={valor} onChange={(e) => alCambiar(e.target.value)} placeholder="Buscar" aria-label={etiqueta} autoComplete="off" />
      </label>
      <button
        type="button"
        className="gm-circulo gm-buscador-cerrar"
        aria-label="Vaciar la búsqueda"
        onClick={(e) => { alCambiar(''); campo.current?.blur(); e.currentTarget.blur(); }}
      >
        <X aria-hidden size={20} />
      </button>
    </div>
  );
}

/** «Hoy · 18:00–18:55». Lo dice la pantalla de la clase bajo su título. */
export const cuandoEs = (c: Pick<ClaseGestion, 'fecha' | 'hora' | 'horaFin'>): string => `${etiquetaDia(c.fecha)} · ${c.hora}–${c.horaFin}`;

const TONO_ESTADO: Partial<Record<EstadoClase, string>> = { proxima: 'info', 'en-curso': 'exito' };

/** Próxima, en curso, finalizada o cancelada: con palabras, no solo con color. */
export function EtiquetaEstado({ estado }: { estado: EstadoClase }) {
  return <span className="gm-etiqueta" data-tono={TONO_ESTADO[estado]} data-testid="estado-clase">{NOMBRE_ESTADO[estado]}</span>;
}

/**
 * Una clase en una lista: su hora en un mosaico del color de la clase, qué y quién, y a la derecha en qué está.
 * `ocupacion`: «6/8» (quien lleva el negocio y la instructora) o «6 reservas» (recepción, que no mira cifras).
 */
export function FilaClase({ clase, ahoraMs, conInstructora, ocupacion, soloLectura, dia }: {
  clase: ClaseGestion; ahoraMs: number; conInstructora: boolean; ocupacion: 'plazas' | 'reservas';
  /** Qué día es, si en la lista hay varios. */
  dia?: string;
  /** Calendario general del instructor: se ve, pero no se abre (la clase puede no ser suya). */
  soloLectura?: boolean;
}) {
  const quien = [conInstructora ? clase.instructora : null, clase.sala].filter(Boolean).join(' · ');
  const cuantas = ocupacion === 'plazas' ? `${clase.confirmadas}/${clase.aforo}`
    : `${clase.confirmadas} ${clase.confirmadas === 1 ? 'reserva' : 'reservas'}`;
  const completa = ocupacion === 'plazas' && clase.aforo > 0 && clase.confirmadas >= clase.aforo;
  const contenido = (
    <>
      <span className="gm-mosaico" data-neutro={!clase.color || undefined} style={clase.color ? { '--gm-tinte': clase.color } as CSSProperties : undefined}>
        <span className="gm-mosaico-hora">{clase.hora}</span>
        <span className="gm-mosaico-fin">{clase.horaFin}</span>
      </span>
      <span className="gm-fila-centro">
        <span className="gm-fila-titulo">{clase.tipo}</span>
        <Datos>
          {[
            dia && <span key="d" data-fuerte="">{dia}</span>,
            !clase.cancelada && <span key="n" className="gm-num" data-fuerte="">{cuantas}</span>,
            !clase.cancelada && clase.enEspera > 0 && <span key="e" className="gm-num" data-espera="">+{clase.enEspera} en espera</span>,
            !clase.cancelada && completa && <span key="c">Completa</span>,
            quien && <span key="q">{quien}</span>,
          ]}
        </Datos>
      </span>
      <EtiquetaEstado estado={estadoClase(clase, ahoraMs)} />
    </>
  );
  const props = { className: 'gm-fila gm-fila-clase', 'data-cancelada': clase.cancelada || undefined, 'data-testid': 'clase-manager' };
  return (
    <li>
      {soloLectura ? <div {...props}>{contenido}</div> : <Link href={`/manager/clase/${clase.id}`} transitionTypes={EMPUJE} onClick={() => adelantar(clase.id, { titulo: clase.tipo, sub: cuandoEs(clase) })} {...props}>{contenido}</Link>}
    </li>
  );
}
