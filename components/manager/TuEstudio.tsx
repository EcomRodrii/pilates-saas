'use client';

// «Tu estudio» en la Configuración de Tentare Manager: lo que se toca de pie y de vez en cuando —los datos del estudio, el
// horario, cerrar unos días y el control de acceso con QR—. Mismas tablas, permisos y textos que la Configuración del panel;
// todo lo demás se configura en el ordenador.

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarOff, ChevronRight, Clock3, QrCode, Store, type LucideIcon } from 'lucide-react';
import { Interruptor } from '@/components/ui/interruptor';
import { consecuenciasDelCierre, diasDeCierre, textoTrasCerrar } from '@/lib/cierres/dias-de-cierre';
import { accionCierre, lineaCierre, repartirCierres, type CierreGuardado } from '@/lib/cierres/quitar-cierre';
import { DIAS_SEMANA, falloDelHorario, formAHorario, horarioAForm, NOMBRES_DIA, type FilaHorario, type FormHorario } from '@/lib/configuracion/horario-semana';
import { rangoDeFechas } from '@/lib/configuracion/resumenes';
import { hrefCanal } from '@/lib/canales-estudio';
import { actualizarFilaStudio } from '@/lib/db/actualizar-studio';
import { guardarHorarioEstudio } from '@/lib/db/horario-estudio';
import { supabase } from '@/lib/db/supabase';
import { mensajeDeFalloAlGuardar } from '@/lib/errores';
import { ErrorGestion, llamar, post } from '@/lib/gestion/cliente';
import { camposTocados } from '@/lib/gestion/clientes-reglas';
import { puedeGestionarSede } from '@/lib/permisos-reglas';
import { hoyEnEstudio } from '@/lib/utils';
import { useManager } from './contexto';
import { HojaAcciones, HojaCompleta } from './hojas';
import { Seccion } from './piezas';

type Cual = 'datos' | 'horario' | 'cierres';

export function TuEstudio() {
  const { sesion } = useManager();
  const [hoja, setHoja] = useState<{ cual: Cual | null; vez: number }>({ cual: null, vez: 0 });
  const [hecho, setHecho] = useState<string | null>(null);
  // Cada vez que se abre, el formulario empieza de cero y vuelve a leer: lo puede haber cambiado otra persona.
  const abrir = (cual: Cual) => { setHecho(null); setHoja((h) => ({ cual, vez: h.vez + 1 })); };
  const cerrar = useCallback(() => setHoja((h) => ({ ...h, cual: null })), []);
  const guardado = useCallback((texto: string) => { setHecho(texto); cerrar(); }, [cerrar]);

  const propietaria = sesion.rol === 'PROPIETARIO';
  const sede = puedeGestionarSede(sesion.rol);
  if (!propietaria && !sede) return null;
  return (
    <>
      <Seccion titulo="Tu estudio" plana>
        {propietaria && <Fila Icono={Store} texto="Datos del estudio" alPulsar={() => abrir('datos')} />}
        {sede && <Fila Icono={Clock3} texto="Horario" alPulsar={() => abrir('horario')} />}
        {sede && <Fila Icono={CalendarOff} texto="Cerrar el centro" alPulsar={() => abrir('cierres')} />}
        {propietaria && <AccesoConQr />}
      </Seccion>
      {hecho && <p role="status" className="gm-nota">{hecho}</p>}
      <HojaCompleta abierta={hoja.cual === 'datos'} titulo="Datos del estudio" alCerrar={cerrar}>
        {hoja.cual === 'datos' && <DatosDelEstudio key={hoja.vez} alGuardar={guardado} />}
      </HojaCompleta>
      <HojaCompleta abierta={hoja.cual === 'horario'} titulo="Horario" alCerrar={cerrar}>
        {hoja.cual === 'horario' && <Horario key={hoja.vez} alGuardar={guardado} />}
      </HojaCompleta>
      <HojaCompleta abierta={hoja.cual === 'cierres'} titulo="Cerrar el centro" alCerrar={cerrar} textoCerrar="Cerrar">
        {hoja.cual === 'cierres' && <Cierres key={hoja.vez} />}
      </HojaCompleta>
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

/** El mismo ajuste que «Control de acceso con QR» en la Configuración del panel: sin él no se escanea en ningún sitio. */
function AccesoConQr() {
  const { sesion, cambiarSesion } = useManager();
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState(false);

  const cambiar = async (qrAcceso: boolean) => {
    if (guardando) return;
    setGuardando(true);
    setFallo(false);
    // Solo se mueve cuando ya está guardado: con cero filas cambiadas, la base no lo ha dejado.
    const r = await actualizarFilaStudio(supabase, sesion.studioId, { control_acceso_qr: qrAcceso }).catch(() => ({ ok: false }));
    if (r.ok) cambiarSesion({ qrAcceso }); else setFallo(true);
    setGuardando(false);
  };

  return (
    <li className="gm-fila gm-fila-ajuste">
      <QrCode aria-hidden size={20} />
      <span className="gm-fila-centro">
        <span className="gm-fila-titulo">Control de acceso con QR</span>
        {fallo && <span role="alert" className="gm-fila-detalle" data-entero data-error>No se ha guardado. Vuelve a intentarlo.</span>}
      </span>
      <Interruptor on={sesion.qrAcceso} ocupado={guardando} ariaLabel="Control de acceso con QR" onChange={(v) => void cambiar(v)} />
    </li>
  );
}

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

function Formulario({ children, error, listo, guardando, texto = 'Guardar', alEnviar }: {
  children: ReactNode; error: string | null; listo: boolean; guardando: boolean; texto?: string; alEnviar: () => void;
}) {
  return (
    <form className="gm-formulario" onSubmit={(e) => { e.preventDefault(); if (listo && !guardando) alEnviar(); }}>
      {children}
      {error && <p className="gm-nota" role="alert" data-error>{error}</p>}
      <div className="gm-formulario-pie">
        <button type="submit" className="gm-boton" disabled={!listo || guardando} aria-busy={guardando || undefined}>{guardando ? 'Guardando…' : texto}</button>
      </div>
    </form>
  );
}

// ── Datos del estudio ────────────────────────────────────────────────────────

const COLUMNAS = ['nombre', 'direccion', 'ciudad', 'codigo_postal', 'telefono', 'email', 'sitio_web'] as const;
type Datos = Record<(typeof COLUMNAS)[number], string>;

function DatosDelEstudio({ alGuardar }: { alGuardar: (texto: string) => void }) {
  const { studioId } = useManager().sesion;
  const leer = useCallback(async () => {
    const { data, error } = await supabase.from('studios').select(COLUMNAS.join(',')).eq('id', studioId).single();
    if (error) throw error;
    const fila = data as unknown as Record<string, string | null>;
    return Object.fromEntries(COLUMNAS.map((c) => [c, fila[c] ?? ''])) as Datos;
  }, [studioId]);
  const { datos, fallo, releer } = useGuardado(leer);
  return datos ? <FormDatos guardados={datos} alGuardar={alGuardar} /> : <Esperando fallo={fallo} releer={releer} />;
}

function FormDatos({ guardados, alGuardar }: { guardados: Datos; alGuardar: (texto: string) => void }) {
  const { sesion, cambiarSesion } = useManager();
  const [campos, setCampos] = useState(guardados);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tocados = camposTocados(guardados, campos);

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    // Solo lo tocado. En blanco, la web se guarda como «no la ha puesto» (igual que en el panel).
    const columnas = { ...tocados, ...('sitio_web' in tocados ? { sitio_web: campos.sitio_web.trim() || null } : {}) };
    const r = await actualizarFilaStudio(supabase, sesion.studioId, columnas).catch((e: unknown) => ({ ok: false as const, error: e }));
    setGuardando(false);
    if (!r.ok) { setError(mensajeDeFalloAlGuardar(r.error)); return; }
    if (tocados.nombre) cambiarSesion({ estudio: campos.nombre });
    alGuardar('Datos guardados');
  };
  const campo = (c: keyof Datos) => ({
    value: campos[c], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setCampos((d) => ({ ...d, [c]: e.target.value })),
  });

  return (
    <Formulario error={error} listo={Boolean(campos.nombre.trim()) && Object.keys(tocados).length > 0} guardando={guardando} alEnviar={() => void guardar()}>
      <div className="gm-campos">
        <label className="gm-campo">Nombre del estudio<input {...campo('nombre')} maxLength={120} enterKeyHint="next" /></label>
        <label className="gm-campo">Dirección<input {...campo('direccion')} autoComplete="street-address" enterKeyHint="next" /></label>
        <div className="gm-campos-fila">
          <label className="gm-campo">Ciudad<input {...campo('ciudad')} autoComplete="address-level2" enterKeyHint="next" /></label>
          <label className="gm-campo">Código postal<input {...campo('codigo_postal')} inputMode="numeric" autoComplete="postal-code" enterKeyHint="next" /></label>
        </div>
        <label className="gm-campo">Teléfono<input {...campo('telefono')} type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" /></label>
        <label className="gm-campo">Correo de contacto<input {...campo('email')} type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" autoComplete="email" enterKeyHint="next" /></label>
        <label className="gm-campo">Página web<input {...campo('sitio_web')} inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="url" enterKeyHint="done" /></label>
      </div>
      {campos.sitio_web.trim() && !hrefCanal('web', campos.sitio_web) && <p className="gm-nota" role="status">No parece una dirección web: no se verá en tu página ni en tus correos.</p>}
      {!campos.nombre.trim() && <p className="gm-nota" role="status">Ponle un nombre a tu estudio.</p>}
    </Formulario>
  );
}

// ── Horario ──────────────────────────────────────────────────────────────────

function Horario({ alGuardar }: { alGuardar: (texto: string) => void }) {
  const { studioId } = useManager().sesion;
  const leer = useCallback(async () => {
    const { data, error } = await supabase.from('studio_horario').select('dia_semana, abierto, hora_apertura, hora_cierre').eq('studio_id', studioId);
    if (error) throw error;
    return horarioAForm(data.map((d) => ({ diaSemana: d.dia_semana, abierto: d.abierto, horaApertura: d.hora_apertura, horaCierre: d.hora_cierre })));
  }, [studioId]);
  const { datos, fallo, releer } = useGuardado(leer);
  return datos ? <SemanaDelEstudio guardada={datos} alGuardar={alGuardar} /> : <Esperando fallo={fallo} releer={releer} />;
}

function SemanaDelEstudio({ guardada, alGuardar }: { guardada: FormHorario; alGuardar: (texto: string) => void }) {
  const { studioId } = useManager().sesion;
  const [semana, setSemana] = useState(guardada);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bloqueo = falloDelHorario(semana);
  const cambiar = (dia: number, cambios: Partial<FilaHorario>) => setSemana((s) => ({ ...s, [dia]: { ...s[String(dia)], ...cambios } }));

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    const r = await guardarHorarioEstudio(supabase, studioId, formAHorario(semana)).catch((e: unknown) => ({ ok: false as const, error: e }));
    setGuardando(false);
    if (r.ok) alGuardar('Horario guardado'); else setError(mensajeDeFalloAlGuardar(r.error));
  };

  return (
    <Formulario error={error ?? bloqueo} listo={!bloqueo} guardando={guardando} alEnviar={() => void guardar()}>
      <ul className="gm-lista" data-plana="">
        {DIAS_SEMANA.map((dia) => {
          const { abierto, horaApertura, horaCierre } = semana[String(dia)];
          const nombre = NOMBRES_DIA[dia];
          return (
            <li key={dia} className="gm-fila gm-dia-horario">
              <span className="gm-fila-titulo">{nombre}</span>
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
    </Formulario>
  );
}

// ── Cerrar el centro ─────────────────────────────────────────────────────────

const SIN_SABER = 'Se ha cortado antes de saber si se ha hecho. Mira los cierres de esta pantalla antes de repetirlo.';

function Cierres() {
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
  const [quitar, setQuitar] = useState<CierreGuardado | null>(null);
  const [preguntando, setPreguntando] = useState(false);
  const [enMarcha, setEnMarcha] = useState<'cerrar' | string | null>(null);
  const [resultado, setResultado] = useState<{ mal: boolean; texto: string } | null>(null);

  if (!datos) return <Esperando fallo={fallo} releer={releer} />;

  const alReves = Boolean(desde && hasta && hasta < desde);
  const listo = Boolean(desde && hasta) && !alReves;
  const rango = listo ? rangoDeFechas(desde, hasta) : '';
  const accion = quitar && accionCierre(quitar, hoy);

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

  const cerrarCentro = () => pedir('cerrar', () => post('/api/cierres', { desde, hasta, motivo, studioId: sesion.studioId }), (d) => {
    setDesde(''); setHasta(''); setMotivo('');
    return d ? textoTrasCerrar(d) : 'Centro cerrado esos días';
  });
  const quitarCierre = (c: CierreGuardado, hecho: string) => pedir(c.id, () => llamar('/api/cierres', {
    method: 'DELETE', body: JSON.stringify({ id: c.id, desde: c.desde, hasta: c.hasta }),
  }), () => hecho);

  return (
    <form className="gm-formulario" onSubmit={(e) => { e.preventDefault(); if (listo && !enMarcha) setPreguntando(true); }}>
      {fallo && (
        <p className="gm-nota" role="alert" data-error>
          Esta lista puede no estar al día. <button type="button" className="gm-enlace" onClick={() => void releer()}>Volver a cargar</button>
        </p>
      )}
      {datos.cierres.length > 0 && (
        <ul className="gm-lista" data-plana="" aria-label="Cierres que vienen">
          {repartirCierres(datos.cierres, hoy).proximos.map((c) => {
            const { fechas, detalle } = lineaCierre(c, hoy, null);
            const a = accionCierre(c, hoy);
            return (
              <li key={c.id} className="gm-fila">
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
      <div className="gm-campos">
        <div className="gm-campos-fila">
          <label className="gm-campo">Primer día<input type="date" value={desde} onChange={(e) => { setDesde(e.target.value); if (!hasta) setHasta(e.target.value); }} /></label>
          <label className="gm-campo">Último día<input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} /></label>
        </div>
        <label className="gm-campo">Motivo (opcional)<input value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} enterKeyHint="done" /></label>
      </div>
      {alReves && <p className="gm-nota" role="alert" data-error>El último día no puede ser anterior al primero.</p>}
      {listo && (
        <p className="gm-nota">
          {consecuenciasDelCierre({ cuando: `Del ${rango}`, dias: diasDeCierre(desde, hasta), devuelveSesion: datos.devuelveSesion, notaSolapes: true })}
        </p>
      )}
      {resultado && <p className="gm-nota" role={resultado.mal ? 'alert' : 'status'} data-error={resultado.mal || undefined}>{resultado.texto}</p>}
      <div className="gm-formulario-pie">
        <button type="submit" className="gm-boton" disabled={!listo || enMarcha != null} aria-busy={enMarcha === 'cerrar' || undefined}>
          {enMarcha === 'cerrar' ? 'Cerrando…' : 'Cerrar esos días'}
        </button>
      </div>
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
    </form>
  );
}
