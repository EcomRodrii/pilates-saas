'use client';

// El equipo en Tentare Manager, para la propietaria y la gerencia: las clases que se han quedado sin quien las dé,
// quién trabaja hoy y la ficha de cada persona (contacto, su semana y sus ausencias).
// Alta, permisos, tarifas y horas, en las pantallas del equipo del panel. Nada se guarda en el móvil.

import { useCallback, useState } from 'react';
import { useParams } from 'next/navigation';
import { ChevronRight, Mail, Phone, Plus } from 'lucide-react';
import Link from './enlace';
import { useManager } from './contexto';
import { Fallo, useServidor } from './use-servidor';
import { AvisoLectura, Cabecera, Datos, Enlaces, Esqueleto, Iniciales, Pantalla, Seccion, Vacio } from './piezas';
import { HojaAcciones } from './hojas';
import { SoloSi } from './SoloSi';
import { seccionesDelEstudio } from './pestanas';
import { EMPUJE } from './recorrido';
import {
  confirmarSustituta, leerAusenciasDe, leerEquipo, leerPorCubrir, type Candidata, type MiembroCompleto, type PorCubrir,
} from '@/lib/gestion/cliente-negocio';
import { textoCubrir } from '@/lib/gestion/cubrir-reglas';
import { vistasDe } from '@/lib/gestion/menu-panel';
import { useLectura } from '@/lib/gestion/use-lectura';
import { DIAS_LARGOS } from '@/lib/equipo-tarjetas';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';
import { AUSENCIA_ETIQUETA } from '@/lib/ausencias';
import { horaEnZona } from '@/lib/student/agenda-instructora';
import { etiquetaDia, fechaCorta, hoyISO } from '@/lib/student/formato';

export function Equipo() {
  const { sesion } = useManager();
  return <SoloSi puede={sesion.capacidades.personal}><ListaEquipo /></SoloSi>;
}

function ListaEquipo() {
  const { sesion, alCaducar } = useManager();
  const cargar = useCallback(async () => {
    // Lo de cubrir no puede dejar sin lista del equipo: si falla, se dice en su sitio.
    const [equipo, porCubrir] = await Promise.all([leerEquipo(), leerPorCubrir(sesion).catch(() => null)]);
    return { equipo, porCubrir };
  }, [sesion]);
  const { datos, leidoEn, error, refrescar } = useLectura({ sesion, que: 'equipo', cargar, alCaducar });
  const reintentar = () => void refrescar();

  return (
    <Pantalla>
      <Cabecera
        titulo="Equipo" secciones={seccionesDelEstudio(sesion)}
        accion={<Link href="/equipo?nuevo=1" transitionTypes={EMPUJE} className="gm-icono" aria-label="Añadir a alguien"><Plus aria-hidden size={22} /></Link>}
      />
      {!datos ? (error ? <Fallo error={error} reintentar={reintentar} /> : <Esqueleto />) : (
        <div className="gm-aparece">
          <AvisoLectura error={error} leidoEn={leidoEn} alReintentar={reintentar} />
          {datos.porCubrir === null ? (
            <p className="gm-aviso" role="status" data-tono="aviso">
              No se han podido leer las clases por cubrir
              <button type="button" className="gm-enlace" onClick={reintentar}>Reintentar</button>
            </p>
          ) : datos.porCubrir.length > 0 && <ClasesPorCubrir clases={datos.porCubrir} releer={refrescar} />}
          {datos.equipo.length === 0 ? <Vacio titulo="Todavía no hay nadie en el equipo" /> : (
            <Seccion titulo={datos.porCubrir?.length ? 'Tu equipo' : undefined} etiqueta="Tu equipo" contador={datos.equipo.length} plana>
              {datos.equipo.map((m) => (
                <li key={m.id}>
                  <Link href={`/manager/equipo/${m.id}`} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">
                    <Cara persona={m} />
                    <span className="gm-fila-centro">
                      <span className="gm-fila-titulo">{m.nombre}</span>
                      <Datos>{[
                        <span key="r">{m.esYo ? 'Tú' : ETIQUETA_ROL[m.rol]?.label}</span>,
                        m.claseHoyLabel && <span key="c">{m.claseHoyLabel}</span>,
                      ]}</Datos>
                    </span>
                    {m.enClaseAhora && <span className="gm-etiqueta" data-tono="exito">En clase</span>}
                  </Link>
                </li>
              ))}
            </Seccion>
          )}
          <Enlaces titulo="Gestionar" a={vistasDe('/equipo', sesion.rol)} />
        </div>
      )}
    </Pantalla>
  );
}

function Cara({ persona }: { persona: MiembroCompleto }) {
  const foto = persona.fotoUrl;
  // eslint-disable-next-line @next/next/no-img-element -- Miniatura de una foto ya reducida al subirla.
  return foto ? <img src={foto} alt="" className="gm-cara" loading="lazy" /> : <Iniciales nombre={persona.nombre} />;
}

const cuando = (iso: string) => `${etiquetaDia(hoyISO(new Date(iso)))}, ${horaEnZona(iso)}`;

/** Una clase sin quien la dé: se toca, se elige a alguien y se confirma. */
function ClasesPorCubrir({ clases: leidas, releer }: { clases: PorCubrir[]; releer: () => Promise<void> }) {
  const [abierta, setAbierta] = useState<PorCubrir | null>(null);
  const [elegida, setElegida] = useState<{ clase: PorCubrir; quien: Candidata } | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [fallo, setFallo] = useState<{ de: string; error: string } | null>(null);
  // Las que se acaban de cubrir aquí: fuera de la lista aunque la siguiente lectura falle.
  const [hechas, setHechas] = useState<readonly string[]>([]);
  const clases = leidas.filter((c) => !hechas.includes(c.id));

  const confirmar = async ({ clase, quien }: { clase: PorCubrir; quien: Candidata }) => {
    setGuardando(clase.id);
    setFallo(null);
    const r = await confirmarSustituta(clase.id, quien.id);
    if (r.ok) setHechas((h) => [...h, clase.id]); else setFallo({ de: clase.id, error: r.error });
    // También si falla: puede haberse confirmado igual, y entonces ya no estará.
    await releer();
    setGuardando(null);
  };
  if (clases.length === 0) return null;

  return (
    <>
      {fallo && clases.some((c) => c.id === fallo.de) && <p className="gm-aviso" role="alert" data-error>{fallo.error}</p>}
      <Seccion titulo="Por cubrir" contador={clases.length}>
        {clases.map((c) => (
          <li key={c.id}>
            <button type="button" className="gm-fila gm-fila-boton" aria-busy={guardando === c.id || undefined} disabled={guardando !== null} onClick={() => setAbierta(c)}>
              <span className="gm-marca" aria-hidden />
              <span className="gm-fila-centro">
                <span className="gm-fila-titulo">{c.clase?.tipo ?? 'Clase'}</span>
                <Datos>{[
                  <span key="c" data-fuerte="">{cuando(c.inicio)}</span>,
                  <span key="q">{guardando === c.id ? 'Confirmando…' : c.preguntando ? 'Esperando respuesta' : c.clase?.instructora ? `${c.clase.instructora} no puede` : 'Sin instructor'}</span>,
                ]}</Datos>
              </span>
              <ChevronRight aria-hidden className="gm-chevron" size={18} />
            </button>
          </li>
        ))}
      </Seccion>

      <HojaAcciones
        abierta={abierta !== null}
        titulo={abierta ? `${abierta.clase?.tipo ?? 'Clase'} · ${cuando(abierta.inicio)}` : ''}
        sub={abierta ? textoCubrir(abierta) : undefined}
        alCerrar={() => setAbierta(null)}
        acciones={(abierta?.candidatas ?? []).slice(0, 5).map((quien) => ({
          texto: quien.nombre,
          icono: <Iniciales nombre={quien.nombre} />,
          alElegir: () => { if (abierta) setElegida({ clase: abierta, quien }); },
        }))}
      />
      <HojaAcciones
        confirmar
        abierta={elegida !== null}
        titulo={elegida ? `¿La da ${elegida.quien.nombre}?` : ''}
        sub={elegida ? `${elegida.clase.clase?.tipo ?? 'Clase'}, ${cuando(elegida.clase.inicio).toLowerCase()}. La clase queda a su nombre y se lo avisamos. A los clientes apuntados, según tus ajustes.` : undefined}
        alCerrar={() => setElegida(null)}
        acciones={[{ texto: 'Confirmar', alElegir: () => { if (elegida) void confirmar(elegida); } }]}
      />
    </>
  );
}

export function PersonaEquipo() {
  const { sesion } = useManager();
  const { id } = useParams<{ id: string }>();
  return <SoloSi puede={sesion.capacidades.personal}><Persona id={id} /></SoloSi>;
}

function Persona({ id }: { id: string }) {
  const cargar = useCallback(async () => {
    const [equipo, ausencias] = await Promise.all([leerEquipo(), leerAusenciasDe(id)]);
    return { persona: equipo.find((m) => m.id === id) ?? null, ausencias };
  }, [id]);
  const { datos, error, reintentar } = useServidor(cargar, `persona:${id}`);
  const p = datos?.persona;
  const dias = (p?.horasDia ?? []).flatMap((horas, i) => (horas ? [{ dia: DIAS_LARGOS[i], horas }] : []));

  return (
    <Pantalla>
      <Cabecera atras titulo={p?.nombre ?? 'Equipo'} sub={p ? ETIQUETA_ROL[p.rol]?.label : undefined} />
      {error ? <Fallo error={error} reintentar={reintentar} /> : !datos ? <Esqueleto /> : !p ? <Vacio titulo="Ya no está en el equipo" /> : (
        <div className="gm-aparece">
          {(p.telefono || p.email) && (
            <Seccion etiqueta="Contacto">
              {p.telefono && <Contacto Icono={Phone} texto="Llamar" detalle={p.telefono} href={`tel:${p.telefono}`} />}
              {p.email && <Contacto Icono={Mail} texto="Escribir" detalle={p.email} href={`mailto:${p.email}`} />}
            </Seccion>
          )}
          {(p.horasMes !== null || p.ocupacionPct !== null || p.valoracion) && (
            <dl className="gm-datos-persona">
              {p.horasMes !== null && <div><dt>Horas este mes</dt><dd>{p.horasMes.toLocaleString('es-ES', { maximumFractionDigits: 1 })}</dd></div>}
              {p.ocupacionPct !== null && <div><dt>Ocupación</dt><dd>{p.ocupacionPct} %</dd></div>}
              {p.valoracion && <div><dt>Valoración</dt><dd>{p.valoracion.media.toLocaleString('es-ES', { maximumFractionDigits: 1 })}</dd></div>}
            </dl>
          )}
          {dias.length > 0 ? (
            <Seccion titulo="Esta semana" contador={dias.length}>
              {dias.map(({ dia, horas }) => (
                <li key={dia} className="gm-fila"><span className="gm-fila-centro"><span className="gm-fila-titulo">{dia}</span></span><span className="gm-fila-dato gm-num">{horas}</span></li>
              ))}
            </Seccion>
          ) : <p className="gm-pie">Esta semana no tiene clases</p>}
          {datos.ausencias.length > 0 && (
            <Seccion titulo="Ausencias" contador={datos.ausencias.length}>
              {datos.ausencias.map((a) => (
                <li key={a.id} className="gm-fila">
                  <span className="gm-fila-centro"><span className="gm-fila-titulo">{AUSENCIA_ETIQUETA[a.tipo]}</span></span>
                  <span className="gm-fila-dato">{a.desde === a.hasta ? fechaCorta(a.desde) : `${fechaCorta(a.desde)} – ${fechaCorta(a.hasta)}`}</span>
                </li>
              ))}
            </Seccion>
          )}
          <Enlaces titulo="Gestionar" a={[{ href: `/equipo?persona=${p.id}`, texto: 'Editar, permisos y tarifas' }]} />
        </div>
      )}
    </Pantalla>
  );
}

function Contacto({ Icono, texto, detalle, href }: { Icono: typeof Phone; texto: string; detalle: string; href: string }) {
  return (
    <li>
      <a href={href} className="gm-fila gm-fila-boton">
        <Icono aria-hidden size={20} />
        <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span><span className="gm-fila-detalle">{detalle}</span></span>
      </a>
    </li>
  );
}
