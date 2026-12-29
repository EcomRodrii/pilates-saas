'use client';

// «Tu estudio» en la Configuración de Tentare Manager: lo que se toca de pie y de vez en cuando —los datos del estudio, el
// horario, cerrar unos días y el control de acceso con QR—. Mismas tablas, permisos y textos que la Configuración del panel;
// lo demás, en la Configuración del panel, por categorías.

import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarCheck, CalendarOff, CalendarX, ChevronRight, Clock3, DoorOpen, Store, type LucideIcon } from 'lucide-react';
import { Interruptor } from '@/components/ui/interruptor';
import { consecuenciasDelCierre, diasDeCierre, textoTrasCerrar } from '@/lib/cierres/dias-de-cierre';
import { accionCierre, lineaCierre, repartirCierres, type CierreGuardado } from '@/lib/cierres/quitar-cierre';
import { DIAS_SEMANA, falloDelHorario, formAHorario, horarioAForm, NOMBRES_DIA, type FilaHorario, type FormHorario } from '@/lib/configuracion/horario-semana';
import { rangoDeFechas } from '@/lib/configuracion/resumenes';
import { hayEntradaDeAviso, useAvisoAlSalir } from '@/components/editor-web/aviso-al-salir';
import { hrefCanal } from '@/lib/canales-estudio';
import { actualizarFilaStudio } from '@/lib/db/actualizar-studio';
import { guardarHorarioEstudio } from '@/lib/db/horario-estudio';
import { supabase } from '@/lib/db/supabase';
import { mensajeDeFalloAlGuardar } from '@/lib/errores';
import { ErrorGestion, guardar as enviar, guardarEnLaBase, llamarAlGuardar } from '@/lib/gestion/cliente';
import { camposTocados } from '@/lib/gestion/clientes-reglas';
import { puedeGestionarSede } from '@/lib/permisos-reglas';
import { fechaCorta } from '@/lib/student/formato';
import { hrefDeTarjeta } from '@/lib/configuracion/destino';
import type { TarjetaId } from '@/lib/configuracion/secciones';
import { puedeAbrir } from '@/lib/gestion/destino-aviso';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { hoyEnEstudio } from '@/lib/utils';
import { AccesoConQr } from './AccesoConQr';
import { Salas } from './Salas';
import { useManager } from './contexto';
import Link, { useRouter } from './enlace';
import { FilaElegir, FilaTexto, FormularioDeHoja, Grupo, textoFalta } from './formulario';
import { HojaAcciones, HojaCompleta } from './hojas';
import { hayKiosco, KIOSCO } from './pestanas';
import { Seccion } from './piezas';
import { EMPUJE } from './recorrido';

type Cual = 'datos' | 'horario' | 'cierres' | 'salas';

export function TuEstudio() {
  const { sesion } = useManager();
  const [hoja, setHoja] = useState<{ cual: Cual | null; vez: number }>({ cual: null, vez: 0 });
  const [hecho, setHecho] = useState<string | null>(null);
  /** Lo escrito en la hoja abierta aún no está guardado: salir a la del panel pregunta. */
  const [sucio, setSucio] = useState(false);
  // Cada vez que se abre, el formulario empieza de cero y vuelve a leer: lo puede haber cambiado otra persona.
  const abrir = (cual: Cual) => { setHecho(null); setSucio(false); setHoja((h) => ({ cual, vez: h.vez + 1 })); };
  const cerrar = useCallback(() => setHoja((h) => ({ ...h, cual: null })), []);
  /** Qué hacer si confirma que sale sin guardar; con valor, se está preguntando. */
  const [salida, setSalida] = useState<(() => void) | null>(null);
  // «Atrás» con cambios en la hoja abierta: pregunta y, si se va, cierra la hoja sin moverse de Configuración.
  useAvisoAlSalir(hoja.cual !== null && sucio, (soltar) => setSalida(() => () => { cerrar(); soltar(); }));
  /** La ✕, deslizar, Escape o tocar fuera: con algo escrito, la misma pregunta que «atrás». */
  const pedirCerrar = useCallback(() => { if (sucio) setSalida(() => cerrar); else cerrar(); }, [sucio, cerrar]);
  /** `null`: no había nada que guardar. */
  const guardado = useCallback((texto: string | null) => { setHecho(texto); cerrar(); }, [cerrar]);

  const propietaria = sesion.rol === 'PROPIETARIO';
  const sede = puedeGestionarSede(sesion.rol);
  if (!propietaria && !sede) return null;
  return (
    <>
      <Seccion titulo="Tu estudio" plana>
        {propietaria && <Fila Icono={Store} texto="Datos del estudio" alPulsar={() => abrir('datos')} />}
        {sede && <Fila Icono={Clock3} texto="Horario" alPulsar={() => abrir('horario')} />}
        {sede && <Fila Icono={DoorOpen} texto="Salas" alPulsar={() => abrir('salas')} />}
        {sede && <Fila Icono={CalendarOff} texto="Cerrar el centro" alPulsar={() => abrir('cierres')} />}
        {propietaria && <AccesoConQr />}
        {hayKiosco(sesion) && (
          <li>
            <Link href={KIOSCO.href} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton gm-fila-ajuste">
              <KIOSCO.Icono aria-hidden size={20} />
              <span className="gm-fila-centro"><span className="gm-fila-titulo">{KIOSCO.texto}</span></span>
              <ChevronRight aria-hidden size={18} className="gm-chevron" />
            </Link>
          </li>
        )}
      </Seccion>
      {hecho && <p role="status" className="gm-nota">{hecho}</p>}
      <HojaCompleta abierta={hoja.cual === 'datos'} titulo="Datos del estudio" alCerrar={pedirCerrar}>
        {hoja.cual === 'datos' && <DatosDelEstudio key={hoja.vez} alGuardar={guardado} alEnsuciar={setSucio} />}
      </HojaCompleta>
      <HojaCompleta abierta={hoja.cual === 'horario'} titulo="Horario" alCerrar={pedirCerrar}>
        {hoja.cual === 'horario' && <><EnElPanel tarjeta="horario" texto="Todas las opciones del horario" sucio={sucio} preguntar={setSalida} /><Horario key={hoja.vez} alGuardar={guardado} alEnsuciar={setSucio} /></>}
      </HojaCompleta>
      <HojaCompleta abierta={hoja.cual === 'salas'} titulo="Salas" alCerrar={pedirCerrar} textoCerrar="Cerrar">
        {hoja.cual === 'salas' && <><EnElPanel tarjeta="salas" texto="Todas las opciones de salas" sucio={sucio} preguntar={setSalida} /><Salas key={hoja.vez} alGuardar={guardado} alEnsuciar={setSucio} /></>}
      </HojaCompleta>
      <HojaCompleta abierta={hoja.cual === 'cierres'} titulo="Cerrar el centro" alCerrar={pedirCerrar} textoCerrar="Cerrar">
        {hoja.cual === 'cierres' && <><EnElPanel tarjeta="cerrar-el-centro" texto="Todas las opciones de cierres" sucio={sucio} preguntar={setSalida} /><Cierres key={hoja.vez} alEnsuciar={setSucio} /></>}
      </HojaCompleta>
      <HojaAcciones
        confirmar
        abierta={salida !== null}
        titulo="¿Salir sin guardar?"
        sub="Lo que has cambiado aquí se perderá."
        acciones={[{ texto: 'Salir sin guardar', peligro: true, alElegir: () => salida?.() }]}
        textoCerrar="Seguir editando"
        alCerrar={() => setSalida(null)}
      />
    </>
  );
}

function Fila({ Icono, texto, alPulsar }: { Icono: LucideIcon; texto: string; alPulsar: () => void }) {
  return (
    <li>
      <button type="button" className="gm-fila gm-fila-boton gm-fila-ajuste" onClick={alPulsar}>
        <Icono aria-hidden size={20} />
        <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span></span>
        <ChevronRight aria-hidden size={18} className="gm-chevron" />
      </button>
    </li>
  );
}

/** Lo que la hoja corta no tiene (p. ej. las averías de una sala), en la del panel: una sola fila por tarea en Ajustes. */
function EnElPanel({ tarjeta, texto, sucio, preguntar }: { tarjeta: TarjetaId; texto: string; sucio: boolean; preguntar: (salir: () => () => void) => void }) {
  const { sesion } = useManager();
  const enApp = useAppManager();
  const router = useRouter();
  const href = hrefDeTarjeta(tarjeta);
  if (!puedeAbrir(href, sesion, enApp)) return null;
  // `replace`: la entrada de más que puso el aviso no se queda en el historial.
  const ir = () => router.replace(href, { transitionTypes: EMPUJE });
  return (
    <Link
      href={href}
      transitionTypes={EMPUJE}
      className="gm-fila gm-fila-boton"
      onClick={(e) => {
        if (!sucio && !hayEntradaDeAviso()) return;
        e.preventDefault();
        if (sucio) preguntar(() => ir);
        else ir();
      }}
    >
      <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span></span>
      <ChevronRight aria-hidden size={18} className="gm-chevron" />
    </Link>
  );
}

type AlEnsuciar = (sucio: boolean) => void;

/** Lo que hay guardado, leído al montar. `releer` tras escribir. */
function useGuardado<T>(leer: () => Promise<T>) {
  const { alCaducar } = useManager();
  const [estado, setEstado] = useState<{ datos: T | null; fallo: boolean }>({ datos: null, fallo: false });
  const vivo = useRef(true);
  const releer = useCallback(async () => {
    setEstado((e) => ({ ...e, fallo: false }));
    try {
      const datos = await leer();
      if (vivo.current) setEstado({ datos, fallo: false });
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      if (vivo.current) setEstado((s) => ({ ...s, fallo: true }));
    }
  }, [leer, alCaducar]);
  useEffect(() => {
    vivo.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Lectura de la red: el estado llega después del `await`.
    void releer();
    return () => { vivo.current = false; };
  }, [releer]);
  return { ...estado, releer };
}

/** Mientras llega lo guardado no hay formulario: escribir encima de campos vacíos lo borraría. */
function Esperando({ fallo, releer }: { fallo: boolean; releer: () => Promise<void> }) {
  if (!fallo) return <p className="gm-nota" role="status">Cargando…</p>;
  return (
    <div className="gm-formulario">
      <p className="gm-nota" role="alert" data-error>No hemos podido cargarlo.</p>
      <div className="gm-formulario-pie"><button type="button" className="gm-boton-secundario" onClick={() => void releer()}>Reintentar</button></div>
    </div>
  );
}

// ── Datos del estudio ────────────────────────────────────────────────────────

const COLUMNAS = ['nombre', 'direccion', 'ciudad', 'codigo_postal', 'telefono', 'email', 'sitio_web'] as const;
type Datos = Record<(typeof COLUMNAS)[number], string>;

function DatosDelEstudio({ alGuardar, alEnsuciar }: { alGuardar: (texto: string | null) => void; alEnsuciar: AlEnsuciar }) {
  const { studioId } = useManager().sesion;
  const leer = useCallback(async () => {
    const { data, error } = await supabase.from('studios').select(COLUMNAS.join(',')).eq('id', studioId).single();
    if (error) throw error;
    const fila = data as unknown as Record<string, string | null>;
    return Object.fromEntries(COLUMNAS.map((c) => [c, fila[c] ?? ''])) as Datos;
  }, [studioId]);
  const { datos, fallo, releer } = useGuardado(leer);
  return datos ? <FormDatos guardados={datos} alGuardar={alGuardar} alEnsuciar={alEnsuciar} /> : <Esperando fallo={fallo} releer={releer} />;
}

function FormDatos({ guardados, alGuardar, alEnsuciar }: { guardados: Datos; alGuardar: (texto: string | null) => void; alEnsuciar: AlEnsuciar }) {
  const { sesion, cambiarSesion } = useManager();
  const [campos, setCampos] = useState(guardados);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tocados = camposTocados(guardados, campos);
  const sucio = Object.keys(tocados).length > 0;
  useEffect(() => { alEnsuciar(sucio); }, [sucio, alEnsuciar]);

  const sinNombre = !campos.nombre.trim();

  const guardar = async () => {
    if (sinNombre) return;
    if (Object.keys(tocados).length === 0) { alGuardar(null); return; }
    setGuardando(true);
    setError(null);
    // Solo lo tocado. En blanco, la web se guarda como «no la ha puesto» (igual que en el panel).
    const columnas = { ...tocados, ...('sitio_web' in tocados ? { sitio_web: campos.sitio_web.trim() || null } : {}) };
    const r = await guardarEnLaBase(() => actualizarFilaStudio(supabase, sesion.studioId, columnas));
    setGuardando(false);
    if (!r.ok) { setError(mensajeDeFalloAlGuardar(r.error)); return; }
    if (tocados.nombre) cambiarSesion({ estudio: campos.nombre });
    alGuardar('Datos guardados');
  };
  const campo = (c: keyof Datos) => ({ value: campos[c], alCambiar: (valor: string) => setCampos((d) => ({ ...d, [c]: valor })) });

  return (
    <FormularioDeHoja boton="Guardar" guardando={guardando} error={error ?? (sinNombre ? 'Ponle un nombre a tu estudio.' : null)} alEnviar={() => void guardar()}>
      <Grupo>
        <FilaTexto nombre="Nombre" {...campo('nombre')} falta={sinNombre} maxLength={120} enterKeyHint="next" />
        <FilaTexto nombre="Dirección" {...campo('direccion')} autoComplete="street-address" enterKeyHint="next" />
        <FilaTexto nombre="Ciudad" {...campo('ciudad')} autoComplete="address-level2" enterKeyHint="next" />
        <FilaTexto nombre="C. postal" aria-label="Código postal" {...campo('codigo_postal')} inputMode="numeric" autoComplete="postal-code" enterKeyHint="next" />
      </Grupo>
      <Grupo>
        <FilaTexto nombre="Teléfono" {...campo('telefono')} type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" />
        <FilaTexto nombre="Correo" {...campo('email')} type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" autoComplete="email" enterKeyHint="next" />
        <FilaTexto nombre="Web" {...campo('sitio_web')} inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="url" enterKeyHint="done" />
      </Grupo>
      {campos.sitio_web.trim() && !hrefCanal('web', campos.sitio_web) && <p className="gm-nota" role="status">No parece una dirección web: no se verá en tu página ni en tus correos.</p>}
    </FormularioDeHoja>
  );
}

// ── Horario ──────────────────────────────────────────────────────────────────

function Horario({ alGuardar, alEnsuciar }: { alGuardar: (texto: string) => void; alEnsuciar: AlEnsuciar }) {
  const { studioId } = useManager().sesion;
  const leer = useCallback(async () => {
    const { data, error } = await supabase.from('studio_horario').select('dia_semana, abierto, hora_apertura, hora_cierre').eq('studio_id', studioId);
    if (error) throw error;
    return horarioAForm(data.map((d) => ({ diaSemana: d.dia_semana, abierto: d.abierto, horaApertura: d.hora_apertura, horaCierre: d.hora_cierre })));
  }, [studioId]);
  const { datos, fallo, releer } = useGuardado(leer);
  return datos ? <SemanaDelEstudio guardada={datos} alGuardar={alGuardar} alEnsuciar={alEnsuciar} /> : <Esperando fallo={fallo} releer={releer} />;
}

function SemanaDelEstudio({ guardada, alGuardar, alEnsuciar }: { guardada: FormHorario; alGuardar: (texto: string) => void; alEnsuciar: AlEnsuciar }) {
  const { studioId } = useManager().sesion;
  const [semana, setSemana] = useState(guardada);
  const sucio = JSON.stringify(semana) !== JSON.stringify(guardada);
  useEffect(() => { alEnsuciar(sucio); }, [sucio, alEnsuciar]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bloqueo = falloDelHorario(semana);
  const cambiar = (dia: number, cambios: Partial<FilaHorario>) => setSemana((s) => ({ ...s, [dia]: { ...s[String(dia)], ...cambios } }));

  const guardar = async () => {
    if (bloqueo) return;
    setGuardando(true);
    setError(null);
    const r = await guardarEnLaBase(() => guardarHorarioEstudio(supabase, studioId, formAHorario(semana)));
    setGuardando(false);
    if (r.ok) alGuardar('Horario guardado'); else setError(mensajeDeFalloAlGuardar(r.error));
  };

  return (
    <FormularioDeHoja boton="Guardar" guardando={guardando} error={error ?? bloqueo} alEnviar={() => void guardar()}>
      <ul className="gm-grupo gm-horario">
        {DIAS_SEMANA.map((dia) => {
          const { abierto, horaApertura, horaCierre } = semana[String(dia)];
          const nombre = NOMBRES_DIA[dia];
          return (
            <li key={dia} className="gm-renglon">
              <span className="gm-renglon-nombre" data-entero="">{nombre}</span>
              {abierto ? (
                <span className="gm-horas">
                  <input type="time" required aria-label={`${nombre}: abre a las`} value={horaApertura} onChange={(e) => cambiar(dia, { horaApertura: e.target.value })} />
                  <span aria-hidden>–</span>
                  <input type="time" required aria-label={`${nombre}: cierra a las`} value={horaCierre} onChange={(e) => cambiar(dia, { horaCierre: e.target.value })} />
                </span>
              ) : <span className="gm-horas">Cerrado</span>}
              <Interruptor on={abierto} ariaLabel={`Abierto el ${nombre.toLowerCase()}`} onChange={(v) => cambiar(dia, { abierto: v })} />
            </li>
          );
        })}
      </ul>
    </FormularioDeHoja>
  );
}

// ── Cerrar el centro ─────────────────────────────────────────────────────────

const SIN_SABER = 'Se ha cortado antes de saber si se ha hecho. Mira los cierres de esta pantalla antes de repetirlo.';

function Cierres({ alEnsuciar }: { alEnsuciar: AlEnsuciar }) {
  const { sesion, alCaducar } = useManager();
  const [hoy] = useState(() => hoyEnEstudio());
  const leer = useCallback(async () => {
    const [cierres, estudio] = await Promise.all([
      supabase.from('cierres_estudio').select('id, desde, hasta, motivo').eq('studio_id', sesion.studioId).gte('hasta', hoy).order('desde'),
      supabase.from('studios').select('cancelacion_clase_devuelve_bono').eq('id', sesion.studioId).single(),
    ]);
    if (cierres.error) throw cierres.error;
    if (estudio.error) throw estudio.error;
    return { cierres: cierres.data as CierreGuardado[], devuelveSesion: estudio.data.cancelacion_clase_devuelve_bono ?? true };
  }, [sesion.studioId, hoy]);
  const { datos, fallo, releer } = useGuardado(leer);

  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [motivo, setMotivo] = useState('');
  const sucio = Boolean(desde || hasta || motivo.trim());
  useEffect(() => { alEnsuciar(sucio); }, [sucio, alEnsuciar]);
  /** Ya se ha pulsado el botón: desde entonces se marca lo que falta. */
  const [intentado, setIntentado] = useState(false);
  const [quitar, setQuitar] = useState<CierreGuardado | null>(null);
  const [preguntando, setPreguntando] = useState(false);
  const [enMarcha, setEnMarcha] = useState<'cerrar' | string | null>(null);
  const [resultado, setResultado] = useState<{ mal: boolean; texto: string } | null>(null);

  if (!datos) return <Esperando fallo={fallo} releer={releer} />;

  const alReves = Boolean(desde && hasta && hasta < desde);
  const listo = Boolean(desde && hasta) && !alReves;
  const rango = listo ? rangoDeFechas(desde, hasta) : '';
  const accion = quitar && accionCierre(quitar, hoy);
  const faltan = [!desde && 'el primer día', !hasta && 'el último día'].filter((x): x is string => Boolean(x));
  const error = alReves ? 'El último día no puede ser anterior al primero.'
    : intentado && faltan.length > 0 ? textoFalta(faltan) : resultado?.mal ? resultado.texto : null;

  /** Las dos escrituras responden igual: hecho, un motivo, o cortado a medias (y entonces no se sabe). */
  const pedir = async (que: string, peticion: () => Promise<Response>, alAcabar: (d: Record<string, unknown> | null) => string) => {
    if (enMarcha) return;
    setEnMarcha(que);
    setResultado(null);
    try {
      const res = await peticion();
      if (res.status === 401) { alCaducar(); return; }
      const d = await res.json().catch(() => null) as Record<string, unknown> | null;
      setResultado(res.ok ? { mal: false, texto: alAcabar(d) } : { mal: true, texto: typeof d?.error === 'string' ? d.error : 'No se ha podido. Vuelve a intentarlo.' });
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      setResultado({ mal: true, texto: SIN_SABER });
    }
    // También si ha fallado: puede que ya no estuviera como se veía.
    await releer();
    setEnMarcha(null);
  };

  const cerrarCentro = () => pedir('cerrar', () => enviar('/api/cierres', { desde, hasta, motivo, studioId: sesion.studioId }), (d) => {
    setDesde(''); setHasta(''); setMotivo(''); setIntentado(false);
    return d ? textoTrasCerrar(d) : 'Centro cerrado esos días';
  });
  const quitarCierre = (c: CierreGuardado, hecho: string) => pedir(c.id, () => llamarAlGuardar('/api/cierres', {
    method: 'DELETE', body: JSON.stringify({ id: c.id, desde: c.desde, hasta: c.hasta }),
  }), () => hecho);

  return (
    <FormularioDeHoja
      abajo
      boton={enMarcha === 'cerrar' ? 'Cerrando…' : 'Cerrar esos días'}
      guardando={enMarcha != null}
      error={error}
      alEnviar={() => { setIntentado(true); if (listo) setPreguntando(true); }}
    >
      {fallo && (
        <p className="gm-nota" role="alert" data-error>
          Esta lista puede no estar al día. <button type="button" className="gm-enlace" onClick={() => void releer()}>Volver a cargar</button>
        </p>
      )}
      {datos.cierres.length > 0 && (
        <ul className="gm-grupo" aria-label="Cierres que vienen">
          {repartirCierres(datos.cierres, hoy).proximos.map((c) => {
            const { fechas, detalle } = lineaCierre(c, hoy, null);
            const a = accionCierre(c, hoy);
            return (
              <li key={c.id} className="gm-renglon">
                <span className="gm-fila-centro">
                  <span className="gm-fila-titulo">{fechas}</span>
                  {(detalle || a?.momento === 'en_curso') && <span className="gm-fila-detalle">{[a?.momento === 'en_curso' && 'Cerrado ahora', detalle].filter(Boolean).join(' · ')}</span>}
                </span>
                {a && (
                  <button type="button" className="gm-enlace" aria-label={`${a.boton}: ${fechas}`} aria-busy={enMarcha === c.id || undefined} disabled={enMarcha != null} onClick={() => setQuitar(c)}>
                    {a.momento === 'en_curso' ? 'Reabrir' : 'Quitar'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Grupo>
        <FilaElegir
          Icono={CalendarX} nombre="Primer día" valor={desde ? fechaCorta(desde) : null} falta={intentado && !desde}
          control={{ tipo: 'date', value: desde, alCambiar: (dia) => { setDesde(dia); if (!hasta) setHasta(dia); } }}
        />
        <FilaElegir
          Icono={CalendarCheck} nombre="Último día" valor={hasta ? fechaCorta(hasta) : null} falta={alReves || (intentado && !hasta)}
          control={{ tipo: 'date', min: desde || undefined, value: hasta, alCambiar: setHasta }}
        />
        <FilaTexto nombre="Motivo" value={motivo} alCambiar={setMotivo} placeholder="Opcional" maxLength={200} enterKeyHint="done" />
      </Grupo>
      {listo && (
        <p className="gm-nota">
          {consecuenciasDelCierre({ cuando: `Del ${rango}`, dias: diasDeCierre(desde, hasta), devuelveSesion: datos.devuelveSesion, notaSolapes: true })}
        </p>
      )}
      {resultado && !resultado.mal && <p className="gm-nota" role="status">{resultado.texto}</p>}
      <HojaAcciones
        confirmar
        abierta={preguntando}
        titulo={`¿Cerrar el centro del ${rango}?`}
        sub="Se cancelan las clases de esos días y se avisa a quien tenía reserva. Esto no se deshace solo."
        acciones={[{ texto: 'Sí, cerrar esos días', peligro: true, alElegir: () => { void cerrarCentro(); } }]}
        alCerrar={() => setPreguntando(false)}
      />
      <HojaAcciones
        confirmar
        abierta={accion != null}
        titulo={accion?.titulo ?? ''}
        sub={accion?.descripcion}
        acciones={accion ? [{ texto: accion.textoConfirmar, alElegir: () => { void quitarCierre(quitar!, accion.hecho); } }] : []}
        alCerrar={() => setQuitar(null)}
      />
    </FormularioDeHoja>
  );
}
