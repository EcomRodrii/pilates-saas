'use client';

// «Hoy» de Tentare Manager, distinto para cada quien:
// - Propietaria y gerencia: lo que espera una decisión y el día entero con las cifras del negocio (la propietaria,
//   también el dinero).
// - Recepción («Llegadas»): lo que entra por la puerta ahora y después; reservas, no cifras de negocio.
// - Instructora: sus clases de hoy.
// En los tres: las clases primero, con una sola acción principal (la lista de la que toca); luego lo pendiente, y las
// cifras al final.
// Arriba, sobre negro: tu cuenta, el estudio (con sus sedes, si lleva varias) y los avisos.

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, LogOut, QrCode, Search, UserRound } from 'lucide-react';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import Link, { useRouter } from './enlace';
import { useManager } from './contexto';
import { Avisos } from './Avisos';
import { ConfirmarSalida } from './ConfirmarSalida';
import { MiniLinea } from './graficas';
import { Ofertas } from './Ofertas';
import { ParaDecidir } from './ParaDecidir';
import { PanelArriba } from './hojas';
import { useAhora } from './usos';
import { useSedes } from './use-sedes';
import { useSinLeer } from './use-sin-leer';
import { textoPrueba } from './use-bloqueo';
import { AvisoLectura, Esqueleto, FilaClase, Iniciales, Pantalla, Seccion, Vacio } from './piezas';
import { EMPUJE, FUNDIDO } from './recorrido';
import { PUESTA_EN_MARCHA } from '@/lib/gestion/alta-en-panel';
import { leerAvisosDelEstudio } from '@/lib/gestion/avisos-estudio';
import { leerAgenda, type ClaseGestion } from '@/lib/gestion/cliente';
import { pantallaDelAviso } from '@/lib/gestion/destino-aviso';
import { leerPorAprobar } from '@/lib/gestion/cliente-clase';
import { leerPeticiones } from '@/lib/gestion/cliente-decidir';
import { leerPortada } from '@/lib/gestion/cliente-negocio';
import { useLectura } from '@/lib/gestion/use-lectura';
import { partirDia, resumenDia } from '@/lib/gestion/agenda-reglas';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';
import { fechaLarga, hoyISO } from '@/lib/student/formato';
import { formatEuroCorto } from '@/lib/utils';

export function Hoy() {
  const { sesion, prueba, sinRed, alCaducar } = useManager();
  const ahora = useAhora(5_000);
  const hoy = hoyISO(new Date(ahora));
  const cargar = useCallback(() => leerAgenda(sesion, hoy, hoy), [sesion, hoy]);
  const { datos, leidoEn, error, refrescar } = useLectura<ClaseGestion[]>({ sesion, que: `dia:${hoy}`, cargar, guardar: true, alCaducar });

  // Un enlace a una decisión del Inicio (`/dashboard#decidir-…`, el de los correos): cada una se toma en su pantalla.
  const router = useRouter();
  const enApp = useAppManager();
  useEffect(() => {
    const destino = window.location.hash ? pantallaDelAviso(`/dashboard${window.location.hash}`, sesion, enApp) : null;
    if (destino) router.replace(destino);
  }, [router, sesion, enApp]);

  const { equipo, llegadas } = sesion.capacidades;
  const leerAvisos = useCallback(() => leerAvisosDelEstudio(sesion, enApp), [sesion, enApp]);
  const avisos = useLectura({ sesion, que: 'avisos-estudio', cargar: leerAvisos, alCaducar }).datos;
  const sinLeer = useSinLeer();
  // Lo que el estudio tiene a medias: montarlo (hasta su primera reserva), elegir plan, quien ha escrito y nadie le ha
  // contestado, y lo que ha dejado de funcionar.
  const pendiente = [
    sesion.alta === 'pasos' && { href: PUESTA_EN_MARCHA, texto: 'Pon en marcha tu estudio', detalle: null },
    prueba && { href: '/configuracion?tab=plan', texto: 'Elige tu plan', detalle: textoPrueba(prueba) },
    sinLeer > 0 && { href: '/mensajeria?tab=conversaciones', texto: sinLeer === 1 ? '1 conversación sin leer' : `${sinLeer} conversaciones sin leer`, detalle: null },
    ...(avisos ?? []),
  ].filter((p) => !!p);
  const fila = (c: ClaseGestion) => (
    <FilaClase key={c.id} clase={c} ahoraMs={ahora} conInstructora={equipo} ocupacion={llegadas ? 'reservas' : 'plazas'} />
  );

  let cuerpo: ReactNode;
  let terminadas: ReactNode = null;
  if (!datos) {
    cuerpo = error ? (
      <Vacio titulo={error === 'sin-red' ? 'Sin conexión' : 'No hemos podido cargar el día'}>
        <button type="button" className="gm-boton" onClick={() => void refrescar()}>Reintentar</button>
      </Vacio>
    ) : <Esqueleto />;
  } else if (datos.length === 0) {
    cuerpo = (
      <Vacio titulo={equipo ? 'Hoy no hay clases' : 'Hoy no das clase'}>
        <Link href="/manager/agenda" className="gm-enlace">{equipo ? 'Ver el calendario' : 'Ver la agenda'}</Link>
      </Vacio>
    );
  } else {
    const p = partirDia(datos, ahora);
    // La única acción principal: la lista de la clase que está en marcha o, si no, la de la siguiente.
    const enMarcha = p.ahora[0];
    const toca = enMarcha ?? p.despues.find((c) => !c.cancelada);
    cuerpo = (
      <>
        {p.ahora.length > 0 && <Seccion titulo="Ahora" contador={p.ahora.length}>{p.ahora.map(fila)}</Seccion>}
        {p.despues.length > 0 && <Seccion titulo={p.ahora.length || p.antes.length ? 'Más tarde' : 'Clases de hoy'} contador={p.despues.length}>{p.despues.map(fila)}</Seccion>}
        {toca && (
          <Link href={`/manager/clase/${toca.id}`} transitionTypes={EMPUJE} className="gm-boton gm-principal">
            {enMarcha ? 'Pasar lista' : `Abrir la clase de las ${toca.hora}`}
          </Link>
        )}
      </>
    );
    if (p.antes.length > 0) terminadas = <Seccion titulo="Terminadas" contador={p.antes.length}>{p.antes.map(fila)}</Seccion>;
  }

  return (
    <Pantalla clase="gm-portada">
      <Cima />
      <div className="gm-lamina">
        <div className="gm-titular"><h1>{llegadas ? 'Llegadas de hoy' : 'Hoy'}, {fechaLarga(hoy)}</h1></div>
        <AvisoLectura error={error} leidoEn={leidoEn} sinRed={sinRed && !leidoEn} alReintentar={() => void refrescar()} />
        {cuerpo}
        {pendiente.length > 0 && (
          <Seccion titulo="Tu estudio">
            {pendiente.map(({ href, texto, detalle }) => (
              <li key={href}>
                <Link href={href} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">
                  <span className="gm-marca" aria-hidden />
                  <span className="gm-fila-centro">
                    <span className="gm-decision">{texto}</span>
                    {detalle && <span className="gm-fila-detalle" data-entero="">{detalle}</span>}
                  </span>
                  <ChevronRight aria-hidden className="gm-chevron" size={18} />
                </Link>
              </li>
            ))}
          </Seccion>
        )}
        {sesion.capacidades.personal ? <ParaDecidir /> : equipo && <PorAprobarEnLlegadas />}
        {sesion.rol === 'INSTRUCTOR' && <Ofertas alAceptar={() => void refrescar()} />}
        {terminadas}
        {equipo && !llegadas && (
          <Seccion titulo="Cifras del día" plana>
            <li><Cifras clases={datos} dinero={sesion.capacidades.negocio} hoy={hoy} /></li>
          </Seccion>
        )}
      </div>
    </Pantalla>
  );
}

/** Recepción aprueba reservas y clases fijas, pero no tiene «Para decidir» (es del negocio): solo esto, y solo si hay algo. */
function PorAprobarEnLlegadas() {
  const { sesion, alCaducar } = useManager();
  const reservas = useLectura({ sesion, que: 'por-aprobar', cargar: leerPorAprobar, alCaducar }).datos?.length ?? 0;
  const fijas = useLectura({ sesion, que: 'peticiones', cargar: leerPeticiones, alCaducar }).datos?.length ?? 0;
  const lineas = [
    reservas > 0 && (reservas === 1 ? '1 reserva espera tu visto bueno' : `${reservas} reservas esperan tu visto bueno`),
    fijas > 0 && (fijas === 1 ? '1 petición de clase fija' : `${fijas} peticiones de clase fija`),
  ].filter((l): l is string => Boolean(l));
  if (lineas.length === 0) return null;
  return (
    <div className="gm-aparece">
      <Seccion titulo="Por aprobar" contador={reservas + fijas}>
        {lineas.map((texto) => (
          <li key={texto}>
            <Link href="/manager/por-aprobar" transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">
              <span className="gm-marca" aria-hidden />
              <span className="gm-fila-centro"><span className="gm-decision">{texto}</span></span>
              <ChevronRight aria-hidden className="gm-chevron" size={18} />
            </Link>
          </li>
        ))}
      </Seccion>
    </div>
  );
}

/** La línea del negocio. Mientras llega, el hueco está hecho: nada salta. */
function Cifras({ clases, dinero, hoy }: { clases: ClaseGestion[] | null | undefined; dinero: boolean; hoy: string }) {
  const r = clases ? resumenDia(clases) : null;
  const espera = (clases ?? []).reduce((n, c) => n + (c.cancelada ? 0 : c.enEspera), 0);
  const cifras: Array<[string, string]> = [
    ['Clases', r ? String(r.clases) : '–'],
    ['Plazas ocupadas', r ? `${r.ocupadas} de ${r.plazas}` : '–'],
    ['Ocupación', r && r.plazas > 0 ? `${Math.round((r.ocupadas / r.plazas) * 100)} %` : '–'],
    ['En espera', r ? String(espera) : '–'],
  ];
  return (
    <dl className="gm-cifras" data-testid="resumen-dia">
      {dinero && <CifrasDeDinero hoy={hoy} />}
      {cifras.map(([que, cuanto]) => <div key={que} className="gm-cifra"><dt>{que}</dt><dd>{cuanto}</dd></div>)}
    </dl>
  );
}

/** Lo cobrado y lo que se debe, solo para la propietaria. Tocarlas abre Cobros. No se guarda en el dispositivo. */
function CifrasDeDinero({ hoy }: { hoy: string }) {
  const { sesion, alCaducar } = useManager();
  const cargar = useCallback(() => leerPortada(sesion), [sesion]);
  const leido = useLectura({ sesion, que: 'portada', cargar, alCaducar }).datos;
  // Con la app abierta de ayer, lo de ayer no es «Cobrado hoy»: hasta que llega lo nuevo, la raya.
  const datos = leido?.hoy === hoy ? leido : null;
  const cifras: Array<[string, string, (readonly number[])?]> = [
    ['Cobrado hoy', datos ? formatEuroCorto(datos.ingresos.hoy) : '–'],
    ['Este mes', datos ? formatEuroCorto(datos.ingresos.mes) : '–', datos?.porDia],
    ['Te deben', datos ? formatEuroCorto(datos.teDeben) : '–'],
  ];
  return cifras.map(([que, cuanto, linea]) => (
    <div key={que} className="gm-cifra">
      <dt>{que}</dt>
      <dd><Link href="/manager/cobros" transitionTypes={EMPUJE} className="gm-cifra-enlace">{cuanto}</Link>{linea && <MiniLinea valores={linea} ancho={52} alto={20} />}</dd>
    </div>
  ));
}

function Cima() {
  const { sesion, salir } = useManager();
  const { sedes, cambiando, error, elegir } = useSedes();
  const [panel, setPanel] = useState<'cuenta' | 'sede' | null>(null);
  const [saliendo, setSaliendo] = useState(false);
  const cerrar = () => setPanel(null);
  const otraSede = (id: string) => (id === sesion.studioId ? null : sedes.find((s) => s.id === id)?.nombre ?? 'Otra sede');

  return (
    <>
      <header className="gm-portada-fila">
        <button type="button" className="gm-portada-boton" aria-label="Tu cuenta" aria-haspopup="dialog" onClick={() => setPanel('cuenta')}>
          <Iniciales nombre={sesion.nombre || sesion.estudio} />
        </button>
        {sedes.length > 1 ? (
          <button type="button" className="gm-portada-estudio" aria-label={`Cambiar de sede. Estás en ${sesion.estudio}`} aria-haspopup="dialog" onClick={() => setPanel('sede')}>
            <span>{sesion.estudio}</span>
            <ChevronDown aria-hidden size={18} />
          </button>
        ) : <p className="gm-portada-estudio"><span>{sesion.estudio}</span></p>}
        <div className="gm-portada-acciones">
          <Link href="/manager/buscar" transitionTypes={FUNDIDO} className="gm-portada-boton" aria-label="Buscar"><Search aria-hidden size={21} /></Link>
          {sesion.qrAcceso && <Link href="/manager/escanear" transitionTypes={FUNDIDO} className="gm-portada-boton" aria-label="Escanear QR"><QrCode aria-hidden size={21} /></Link>}
          <Avisos otraSede={otraSede} />
        </div>
      </header>

      <PanelArriba abierta={panel === 'cuenta'} etiqueta="Tu cuenta" alCerrar={cerrar}>
        <li className="gm-panel-fila" data-elegida="">
          <Iniciales nombre={sesion.nombre || sesion.estudio} cuadrada />
          <span className="gm-fila-centro">
            <span className="gm-fila-titulo">{sesion.nombre || 'Tu cuenta'}</span>
            <span className="gm-fila-detalle">{[ETIQUETA_ROL[sesion.rol]?.label, sesion.estudio].filter(Boolean).join(' · ')}</span>
          </span>
        </li>
        {sesion.rol === 'INSTRUCTOR' && (
          <li><Link href="/manager/perfil" transitionTypes={EMPUJE} className="gm-panel-fila"><span className="gm-panel-icono"><UserRound aria-hidden size={20} /></span>Editar perfil</Link></li>
        )}
        <li>
          <button type="button" className="gm-panel-fila" data-peligro onClick={() => { cerrar(); setSaliendo(true); }}>
            <span className="gm-panel-icono"><LogOut aria-hidden size={20} /></span>Cerrar sesión
          </button>
        </li>
      </PanelArriba>

      <PanelArriba abierta={panel === 'sede'} etiqueta="Cambiar de sede" alCerrar={cerrar}>
        {sedes.map((s) => (
          <li key={s.id}>
            <button type="button" className="gm-panel-fila" aria-pressed={s.id === sesion.studioId} aria-busy={cambiando === s.id || undefined} disabled={cambiando != null} onClick={() => void elegir(s)}>
              <Iniciales nombre={s.nombre} cuadrada />
              <span className="gm-fila-centro"><span className="gm-fila-titulo">{s.nombre}</span></span>
              {s.id === sesion.studioId && <Check aria-hidden size={20} className="gm-check" />}
            </button>
          </li>
        ))}
        {error && <li><p role="alert" className="gm-nota" data-error>{error}</p></li>}
      </PanelArriba>
      <ConfirmarSalida abierta={saliendo} alCerrar={() => setSaliendo(false)} salir={salir} />
    </>
  );
}
