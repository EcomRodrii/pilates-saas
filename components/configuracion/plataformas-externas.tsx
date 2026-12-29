'use client';

import { Interruptor } from '@/components/ui/interruptor';
import { supabase } from '@/lib/db/supabase';

import { uscVerificada } from '@/lib/plataformas/usc/proveedor-config';
import { useEffect, useRef, useState, type ComponentType, type FormEvent } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStudio } from '@/lib/studio-context';
import { NOMBRE_PLATAFORMA, PLATAFORMAS, type Plataforma } from '@/lib/plataformas/catalogo';
import { uscPublicaPorApi } from '@/lib/plataformas/usc/horario';
import { porQueSinVentaExterna, type MotivoSinVentaExterna } from '@/lib/plataformas/venta-externa';
import { PLATAFORMAS_QUE_APARTAN } from '@/lib/plataformas/apartadas';
import { esProximamente } from '@/lib/plataformas/pedir-acceso';
import { requisitosDe, tieneRequisitos } from '@/lib/plataformas/requisitos';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { dbGuardarLiberarHorasPlataforma, dbLeerLiberarHorasPlataforma } from '@/lib/supabase-data';
import { resumenPlataformaVenta } from '@/lib/configuracion/resumenes';
import { ClassPassIcon, UrbanSportsClubIcon, WellhubIcon } from '@/components/icons/brand-icons';
import { LogoConexion } from '@/components/configuracion/canales-comunicacion';
import { TituloFila, ValorFila } from '@/components/configuracion/shell/fila-ajuste';
import { FILA } from '@/components/configuracion/shell/fila-herramienta';
import type { MostrarToast } from '@/components/ui/toast';

// Qué plataformas venden plazas de este estudio (ClassPass, Urban Sports Club,
// Wellhub). En modo manual, encenderla deja apuntar sus ventas desde la hoja de
// la clase, para que ocupen plaza y no se venda dos veces el mismo hueco.
// Urban Sports Club tiene además conexión por API: con su ID de proveedor y de
// ubicación guardados en esta misma fila, el cron publica el horario y sus
// reservas entran solas (lib/plataformas/usc/). El formulario solo aparece
// cuando Tentare tiene las credenciales de integrador de USC; mientras no haya
// conexión automática, cada plataforma lo dice con «próximamente» (decisión del
// fundador, 1-oct-2026): el modo manual sigue funcionando igual.
//
// ⚠️ Encender/apagar reescribe la config entera: se reenvía la que ya había,
// o un simple interruptor borraría los IDs de USC.

// Para todo el equipo: recepción y gerencia, que apuntan estas ventas, no leen
// `integraciones` (solo la propietaria) — ver lib/integraciones/activas.ts.
export function usePlataformasActivas(): Plataforma[] {
  const { integracionActiva } = useStudio();
  return PLATAFORMAS.filter(p => integracionActiva(p));
}

const USC: Plataforma = 'URBAN_SPORTS_CLUB';

/** El logo de cada plataforma, en la misma placa que el resto de conexiones. */
const LOGO_PLATAFORMA: Record<Plataforma, ComponentType<{ size?: number }>> = {
  CLASSPASS: ClassPassIcon,
  URBAN_SPORTS_CLUB: UrbanSportsClubIcon,
  WELLHUB: WellhubIcon,
};

function LogoPlataforma({ p }: { p: Plataforma }) {
  const Icono = LOGO_PLATAFORMA[p];
  return <LogoConexion><Icono size={20} /></LogoConexion>;
}

interface EstadoUsc {
  config: Record<string, string>;
  apiDisponible: boolean;
  /** Sin contrato o suspendido: aunque esté conectada, ni publica ni entran reservas. */
  ventaCortada: MotivoSinVentaExterna | null;
}

/**
 * La config de USC y si Tentare tiene sus credenciales de integrador. `usc`
 * null = cargando; si falla la lectura, `error` y se trabaja en manual sin
 * perder nada (el interruptor de USC espera a saber qué config hay para no pisarla).
 */
function useEstadoUsc() {
  const [usc, setUsc] = useState<EstadoUsc | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vivo = true;
    fetch('/api/integrations/config?tipo=URBAN_SPORTS_CLUB')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { config?: Record<string, string>; apiDisponible?: boolean; ventaCortada?: MotivoSinVentaExterna | null }) => {
        if (vivo) setUsc({ config: j.config ?? {}, apiDisponible: j.apiDisponible === true, ventaCortada: j.ventaCortada ?? null });
      })
      .catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
  }, []);
  return { usc, setUsc, errorUsc: error };
}

/** Hoy solo USC se puede conectar, y solo con las credenciales de Tentare. */
function conexionDe(p: Plataforma, usc: EstadoUsc | null): { disponible: boolean; conectada: boolean } {
  const disponible = p === USC && usc?.apiDisponible === true;
  return { disponible, conectada: disponible && !!usc && uscPublicaPorApi(usc.config) };
}

/**
 * Los pasos para pedir la conexión a Wellhub. Es SU trámite, no el nuestro:
 * Wellhub activa la integración de un software cuando sus estudios se la piden
 * desde su portal (su ayuda: «How to set up your CMS integration?»), y mientras
 * no lo hagan Tentare no tiene a quién pedir credenciales para esa sede. Por eso
 * el estudio lo ve aquí, sin buscarlo. No promete plazo: lo que ocurre después
 * lo decide Wellhub.
 */
function PedirConexionWellhub() {
  return (
    <details className="mt-3 rounded-xl bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
      <summary className="cursor-pointer font-semibold text-foreground">
        Cómo pedir la conexión automática a Wellhub
      </summary>
      <ol className="mt-2 list-decimal space-y-1 pl-4">
        <li>Entra en tu <span className="font-semibold text-foreground">Partner Portal</span> de Wellhub.</li>
        <li>En el menú, abre <span className="font-semibold text-foreground">Integraciones</span> y elige tu sede.</li>
        <li>En el sistema de gestión elige <span className="font-semibold text-foreground">«Others»</span> y escribe <span className="font-semibold text-foreground">Tentare</span>.</li>
        <li>Pulsa <span className="font-semibold text-foreground">«Request integration»</span>.</li>
      </ol>
      <p className="mt-2">
        Wellhub se pone en contacto con Tentare para activarla. Hasta entonces, apunta tú sus reservas desde la clase.
        Cuantos más estudios la pidan, antes la abren.
      </p>
    </details>
  );
}

/**
 * Una fila por plataforma en Conexiones, como el resto de conexiones: su logo,
 * su estado y lo que hace el estudio con ella. Las tres abren el mismo cajón.
 * La primera lleva el ancla de siempre (`#plataformas-externas`).
 */
export function FilasPlataformas({ onAbrir, enlace, solo }: {
  /** Abre un cajón (el modo antiguo). */
  onAbrir?: () => void;
  /** Cada fila es un enlace a la ficha de su plataforma. */
  enlace?: (p: Plataforma) => string;
  /** Solo esa plataforma (su ficha). */
  solo?: Plataforma;
}) {
  const activas = usePlataformasActivas();
  const { usc } = useEstadoUsc();
  return (
    <>
      {PLATAFORMAS.filter(p => !solo || p === solo).map(p => {
        const c = conexionDe(p, usc);
        const resumen = resumenPlataformaVenta({
          activa: activas.includes(p), conexionDisponible: c.disponible, conectada: c.conectada,
          ventaCortada: p === USC ? usc?.ventaCortada : null,
          proximamente: esProximamente(p),
        });
        const id = `plataformas-externas-${p.toLowerCase()}`;
        const clase = cn(FILA, 'w-full scroll-mt-32 scroll-mb-32 text-left');
        const contenido = (
          <>
            <LogoPlataforma p={p} />
            <span className="min-w-0 flex-1">
              <TituloFila titulo={NOMBRE_PLATAFORMA[p]} estado={resumen.estado} />
              <ValorFila valor={resumen.valor} descripcion="" entero />
            </span>
            {!solo && <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden />}
          </>
        );
        return (
          <li key={p}>
            {enlace ? (
              <Link id={id} href={enlace(p)} className={clase}>{contenido}</Link>
            ) : onAbrir ? (
              <button id={id} type="button" aria-haspopup="dialog" onClick={onAbrir} className={clase}>{contenido}</button>
            ) : (
              <div id={id} className={clase}>{contenido}</div>
            )}
          </li>
        );
      })}
    </>
  );
}

export function DetallePlataformasExternas({ showToast, solo }: { showToast: MostrarToast; solo?: Plataforma }) {
  const { upsertIntegracion } = useStudio();
  const activas = usePlataformasActivas();
  const [guardando, setGuardando] = useState<Plataforma | null>(null);
  // La que se acaba de encender: si aparta plazas, su pregunta sale con el foco.
  const [recienActivada, setRecienActivada] = useState<Plataforma | null>(null);
  // El cuadro de requisitos: al conectar Wellhub o USC sale solo (y manda el correo); desde la fila se reabre sin mandarlo.
  const [verRequisitos, setVerRequisitos] = useState<{ p: Plataforma; enviar: boolean } | null>(null);
  const { usc, setUsc, errorUsc } = useEstadoUsc();

  async function cambiar(p: Plataforma, activo: boolean) {
    const anterior = p === USC ? usc?.config ?? null : { modo: 'manual' };
    if (!anterior) return;
    const config = Object.keys(anterior).length > 0 ? anterior : { modo: 'manual' };
    setGuardando(p);
    const res = await upsertIntegracion(p, activo, config, anterior);
    setGuardando(null);
    if (!res.ok) { showToast(res.error, { variant: 'error' }); return; }
    setRecienActivada(activo ? p : null);
    if (activo && tieneRequisitos(p)) setVerRequisitos({ p, enviar: true });
    showToast(activo
      ? `${NOMBRE_PLATAFORMA[p]} activada: ya puedes apuntar sus reservas desde la clase`
      : `${NOMBRE_PLATAFORMA[p]} desactivada`);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {solo ? `Actívala si vendes plazas en ${NOMBRE_PLATAFORMA[solo]}.` : 'Marca las plataformas en las que vendes plazas.'}{' '}
        Cuando alguien reserve allí, apúntalo en la clase
        (<span className="font-semibold text-foreground">Añadir → {NOMBRE_PLATAFORMA[solo ?? 'CLASSPASS']}</span>): ocupa su plaza,
        no gasta bonos ni pasa por tus cobros, y sale en la lista con la etiqueta de la plataforma.
      </p>
      <ul className="divide-y divide-border rounded-2xl border border-border">
        {PLATAFORMAS.filter(p => !solo || p === solo).map(p => {
          const activa = activas.includes(p);
          const { conectada: porApi } = conexionDe(p, usc);
          const esperandoUsc = p === USC && !usc && !errorUsc;
          const cortada = p === USC ? usc?.ventaCortada ?? null : null;
          return (
            <li key={p} className="px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <LogoPlataforma p={p} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-foreground">
                  {NOMBRE_PLATAFORMA[p]}
                  {esProximamente(p) && <ChapaProximamente texto="Próximamente" />}
                  {p === USC && usc?.apiDisponible && !porApi && <ChapaProximamente texto="Beta" />}
                </p>
                <p className="text-xs text-muted-foreground">
                  {!activa ? 'No vendo aquí'
                    : porApi && cortada ? `Vendo aquí · en pausa: ${porQueSinVentaExterna(cortada)}`
                    : porApi ? 'Vendo aquí · conectada: el horario y las reservas van solos'
                    : 'Vendo aquí · apunto yo las reservas'}
                </p>
              </div>
              <Interruptor
                on={activa}
                ariaLabel={`Vendo en ${NOMBRE_PLATAFORMA[p]}`}
                disabled={guardando !== null || esperandoUsc || (p === USC && errorUsc)}
                onChange={() => cambiar(p, !activa)}
              />
            </div>
            {activa && !porApi && (PLATAFORMAS_QUE_APARTAN as readonly Plataforma[]).includes(p) && (
              <LiberarApartadas plataforma={p} preguntar={recienActivada === p} showToast={showToast} />
            )}
            {p === USC && usc?.apiDisponible && (
              <ConexionUsc
                config={usc.config}
                ventaCortada={usc.ventaCortada}
                onGuardada={config => setUsc({ ...usc, config })}
                showToast={showToast}
              />
            )}
            {tieneRequisitos(p) && !porApi && (
              <button
                type="button"
                onClick={() => setVerRequisitos({ p, enviar: false })}
                className="mt-3 text-xs font-semibold text-foreground underline underline-offset-2"
                data-testid={`ver-requisitos-${p.toLowerCase()}`}
              >
                Qué necesito para empezar con {NOMBRE_PLATAFORMA[p]}
              </button>
            )}
            {p === 'WELLHUB' && !porApi && <PedirConexionWellhub />}
            {esProximamente(p) && (
              <PedirAcceso
                plataforma={p}
                titulo={`Todavía no hay conexión automática con ${NOMBRE_PLATAFORMA[p]}`}
                texto="Mientras tanto puedes apuntar sus reservas a mano desde la clase. Pide acceso y te avisamos en cuanto esté lista: cuantos más estudios la piden, antes la abrimos."
                boton="Pedir acceso"
                showToast={showToast}
              />
            )}
            {p === USC && !porApi && (
              <PedirAcceso
                plataforma={p}
                titulo="Buscamos estudios para la beta de Urban Sports Club"
                texto="La integración técnica y las pruebas de reserva ya están aprobadas por USC. Ahora buscamos estudios partner para probarla antes del lanzamiento. Durante la beta, Tentare coordina contigo y presta el soporte inicial."
                boton="Quiero probar la beta"
                pasos={[
                  'Si tu estudio ya es partner de USC y quieres participar, solicita aquí acceso a la beta. Seleccionaremos los estudios participantes y coordinaremos contigo los siguientes pasos.',
                  'Tentare comunicará a USC los estudios elegidos. USC compartirá por una hoja de Google el ID de proveedor y los IDs de ubicación; la activación se programa para el día siguiente.',
                  'Antes de la activación coordinaremos el uso de las credenciales de producción y te indicaremos cómo configurar las plazas de USC por tipo de clase. El horario se publica con hasta 14 días de antelación.',
                  'La beta dura como máximo una semana completa desde la activación y debe terminar sin errores reportados. USC puede acordar acortarla si todo va bien.',
                  'Hasta que USC confirme el lanzamiento, la integración no está activa para el resto de estudios: no la anuncies ni programes migraciones. Tras el go-live, USC asumirá la incorporación de futuros partners.',
                ]}
                showToast={showToast}
              />
            )}
            </li>
          );
        })}
      </ul>
      {verRequisitos && (
        <DialogoRequisitos
          plataforma={verRequisitos.p}
          enviar={verRequisitos.enviar}
          onCerrar={() => setVerRequisitos(null)}
        />
      )}
    </div>
  );
}

/**
 * Lo que necesita el estudio y lo que tiene que hacer para empezar con Wellhub o con Urban Sports Club
 * (`lib/plataformas/requisitos.ts`). Sale al conectarla y manda el mismo texto al correo de la propietaria; se enseña lo que
 * CONTESTA el servidor: «te lo hemos mandado» solo si el correo salió.
 */
function DialogoRequisitos({ plataforma, enviar, onCerrar }: { plataforma: Plataforma; enviar: boolean; onCerrar: () => void }) {
  const r = requisitosDe(plataforma);
  type Envio = 'no' | 'enviando' | 'enviado' | 'ya' | 'sin-correo' | 'fallo';
  const [envio, setEnvio] = useState<Envio>(enviar ? 'enviando' : 'no');
  const empezado = useRef(false);

  async function mandar() {
    setEnvio('enviando');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) { setEnvio('fallo'); return; }
      const res = await fetch('/api/plataformas/enviar-requisitos', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ plataforma }),
      });
      const j = (await res.json().catch(() => ({}))) as { enviado?: boolean; yaEnviado?: boolean };
      setEnvio(res.ok && j.enviado ? 'enviado' : j.yaEnviado ? 'ya' : res.ok ? 'sin-correo' : 'fallo');
    } catch {
      setEnvio('fallo');
    }
  }

  useEffect(() => {
    if (!enviar || empezado.current) return;
    empezado.current = true;
    void mandar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!r) return null;
  const aviso: Record<Envio, string | null> = {
    no: null,
    enviando: 'Mandándotelo también por correo…',
    enviado: 'Te lo hemos mandado también por correo.',
    ya: 'Ya te lo mandamos hoy: revisa tu correo.',
    'sin-correo': 'No hemos podido mandártelo por correo. Lo tienes aquí.',
    fallo: 'No hemos podido mandártelo por correo. Lo tienes aquí.',
  };

  return (
    <Dialog open onOpenChange={abierto => { if (!abierto) onCerrar(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" data-testid={`requisitos-${plataforma.toLowerCase()}`}>
        <DialogHeader>
          <DialogTitle>{r.titulo}</DialogTitle>
          <DialogDescription>{r.situacion}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <div>
            <p className="font-semibold text-foreground">Lo que necesitas</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
              {r.necesitas.map(n => <li key={n}>{n}</li>)}
            </ul>
          </div>
          <div>
            <p className="font-semibold text-foreground">Qué tienes que hacer</p>
            <ol className="mt-1 list-decimal space-y-1.5 pl-5 text-muted-foreground">
              {r.pasos.map(paso => (
                <li key={paso.texto}>
                  {paso.texto}
                  {paso.enlace && (
                    <>{' '}<a href={paso.enlace.href} target="_blank" rel="noopener noreferrer" className="font-semibold text-foreground underline underline-offset-2">{paso.enlace.texto}</a></>
                  )}
                </li>
              ))}
            </ol>
          </div>
          {r.avisos.map(a => (
            <p key={a} className="rounded-xl bg-muted/60 px-3 py-2 text-xs text-foreground">{a}</p>
          ))}
          {aviso[envio] && <p role="status" className="text-xs text-muted-foreground">{aviso[envio]}</p>}
        </div>
        <DialogFooter>
          {envio !== 'enviando' && envio !== 'enviado' && envio !== 'ya' && (
            <button type="button" onClick={() => void mandar()} className="max-md:min-h-11 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground">
              Mandármelo por correo
            </button>
          )}
          <button type="button" onClick={onCerrar} className="max-md:min-h-11 rounded-lg px-3 py-1.5 text-xs font-semibold text-brand-foreground" style={{ background: 'var(--brand)' }}>
            Entendido
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * ClassPass vende a mano: las plazas que se le ceden quedan APARTADAS (tus
 * alumnas no pueden cogerlas mientras ClassPass no las venda) y las que no venda
 * se liberan X horas antes de la clase. Se pregunta al encenderla (decisión del
 * fundador, 7-oct-2026); sin respuesta, quedan apartadas hasta que empieza la
 * clase: nunca sobreventa. La regla la aplica la base de datos (`plazas_apartadas`).
 */
function LiberarApartadas({ plataforma, preguntar, showToast }: {
  plataforma: Plataforma; preguntar: boolean; showToast: MostrarToast;
}) {
  const nombre = NOMBRE_PLATAFORMA[plataforma];
  // `undefined`: cargando o sin poder leer; `null`: sin configurar.
  const [horas, setHoras] = useState<number | null | undefined>(undefined);
  const [cargado, setCargado] = useState(false);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    void dbLeerLiberarHorasPlataforma(plataforma).then(h => {
      if (!vivo) return;
      setHoras(h);
      setTexto(h == null ? '' : String(h));
      setCargado(true);
    });
    return () => { vivo = false; };
  }, [plataforma]);

  const valor = Number(texto);
  const valido = texto.trim() !== '' && Number.isInteger(valor) && valor >= 0 && valor <= 72;

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (!valido || guardando) return;
    setGuardando(true);
    const res = await dbGuardarLiberarHorasPlataforma(plataforma, valor);
    setGuardando(false);
    if (!res.ok) { showToast(res.error, { variant: 'error' }); return; }
    setHoras(valor);
    setEditando(false);
    showToast(valor === 0
      ? `Las plazas de ${nombre} se quedan apartadas hasta que empieza la clase`
      : `Las plazas que ${nombre} no venda se liberarán ${valor} ${valor === 1 ? 'hora' : 'horas'} antes de la clase`);
  }

  if (!cargado) return null;
  const sinConfigurar = horas === null;

  return (
    <div className="mt-3 space-y-2 rounded-xl bg-muted/60 px-3 py-3" data-testid={`liberar-apartadas-${plataforma.toLowerCase()}`}>
      <p className="text-xs text-muted-foreground">
        Las plazas que cedes a {nombre} quedan apartadas: tus clientes no pueden reservarlas mientras {nombre} no las venda.
      </p>
      {horas === undefined ? (
        <p className="text-xs text-warning">No hemos podido leer cuándo se liberan. Vuelve a abrir esta pantalla en un momento.</p>
      ) : !sinConfigurar && !editando ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-foreground">
            {horas === 0
              ? 'Se quedan apartadas hasta que empieza la clase.'
              : `Las que no venda se liberan ${horas} ${horas === 1 ? 'hora' : 'horas'} antes de la clase.`}
          </p>
          <button type="button" onClick={() => setEditando(true)} className="text-xs font-semibold text-brand-medio underline-offset-2 hover:underline">
            Cambiar
          </button>
        </div>
      ) : (
        <form onSubmit={guardar} className="space-y-2">
          <label className="block text-sm font-semibold text-foreground" htmlFor={`liberar-horas-${plataforma}`}>
            ¿Hasta cuántas horas antes de la clase se puede reservar en {nombre}?
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`liberar-horas-${plataforma}`}
              inputMode="numeric"
              autoFocus={preguntar || editando}
              value={texto}
              onChange={e => setTexto(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
              className="h-10 w-20 rounded-lg border border-foreground/30 bg-background px-3 text-base text-foreground focus:outline-none pointer-fine:text-sm"
              aria-describedby={`liberar-horas-ayuda-${plataforma}`}
            />
            <span className="text-sm text-muted-foreground">horas</span>
            <button
              type="submit"
              disabled={!valido || guardando}
              aria-busy={guardando}
              className="ml-auto min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              Guardar
            </button>
          </div>
          <p id={`liberar-horas-ayuda-${plataforma}`} className="text-xs text-muted-foreground">
            Pon las mismas que tengas en {nombre}: a esa hora, las plazas que no haya vendido pasan a tus clientes (entre 0 y 72).
            {sinConfigurar && ' Mientras no lo pongas, se quedan apartadas hasta que empieza la clase.'}
          </p>
        </form>
      )}
    </div>
  );
}

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ConexionUsc({ config, ventaCortada, onGuardada, showToast }: {
  config: Record<string, string>;
  ventaCortada: MotivoSinVentaExterna | null;
  onGuardada: (config: Record<string, string>) => void;
  showToast: MostrarToast;
}) {
  const { upsertIntegracion } = useStudio();
  const conectada = uscPublicaPorApi(config);
  const [providerId, setProviderId] = useState(conectada ? config.providerId ?? '' : '');
  const [locationId, setLocationId] = useState(conectada ? config.locationId ?? '' : '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    const prov = providerId.trim();
    const loc = locationId.trim();
    if ((prov || loc) && !(RE_UUID.test(prov) && RE_UUID.test(loc))) {
      setError('Los dos IDs tienen este formato: 8-4-4-4-12 letras y números, separados por guiones.');
      return;
    }
    setError(null);
    // Vaciar los dos campos vuelve a manual SIN borrar los IDs: el cron los
    // necesita para cancelar en USC lo que ya estaba publicado.
    const nueva: Record<string, string> = prov
      ? { ...config, modo: 'api', providerId: prov.toLowerCase(), locationId: loc.toLowerCase() }
      : { ...config, modo: 'manual' };
    setGuardando(true);
    const res = await upsertIntegracion('URBAN_SPORTS_CLUB', true, nueva, config);
    if (!res.ok) { setGuardando(false); setError(res.error); return; }
    // El servidor decide si los IDs quedan verificados: se vuelve a leer la config.
    const leida = await fetch('/api/integrations/config?tipo=URBAN_SPORTS_CLUB')
      .then(r => (r.ok ? r.json() : null)).catch(() => null) as { config?: Record<string, string> } | null;
    setGuardando(false);
    onGuardada(leida?.config ?? nueva);
    showToast(prov ? 'Conexión con Urban Sports Club guardada' : 'Urban Sports Club vuelve a modo manual');
  }

  return (
    <form onSubmit={guardar} className="mt-3 space-y-2 rounded-xl bg-muted/50 p-3" data-testid="conexion-usc">
      <p className="text-xs text-muted-foreground">
        {conectada && !uscVerificada(config)
          ? 'Guardada, pero sin verificar con Urban Sports Club: de momento no se publica nada ni entran sus reservas. Se verifica al volver a guardar cuando la conexión esté activada por nuestra parte.'
          : conectada && ventaCortada
          ? `En pausa: ${porQueSinVentaExterna(ventaCortada)}. Mientras tanto no se publica nada en Urban Sports Club ni entran sus reservas, y lo que estaba publicado se retira.`
          : conectada
          ? 'Conectada. Las clases cuyo tipo tiene plazas cedidas a Urban Sports Club se publican solas en su app (dos semanas vista), y sus reservas entran solas en la clase.'
          : 'Para activarlo: 1) pídele a Urban Sports Club que active Tentare como tu software de reservas (lo hace su equipo de soporte, no es automático); 2) te enviarán dos IDs, el de proveedor y el de ubicación; 3) pégalos aquí. Después, en cada tipo de clase, elige cuántas plazas cedes a Urban Sports Club: solo esas clases se publican en su app.'}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-xs font-medium text-foreground">
          ID de proveedor
          <input
            value={providerId}
            onChange={e => setProviderId(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs"
          />
        </label>
        <label className="block text-xs font-medium text-foreground">
          ID de ubicación
          <input
            value={locationId}
            onChange={e => setLocationId(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs"
          />
        </label>
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <button
        type="submit"
        disabled={guardando}
        className="max-md:min-h-11 rounded-lg px-3 py-1.5 text-xs font-semibold text-brand-foreground disabled:opacity-50"
        style={{ background: 'var(--brand)' }}
      >
        {guardando ? 'Guardando…' : 'Guardar conexión'}
      </button>
    </form>
  );
}

function ChapaProximamente({ texto }: { texto: string }) {
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{texto}</span>
  );
}

/**
 * «Pedir acceso» (ClassPass, Wellhub) o «Quiero probar la beta» (Urban Sports
 * Club): le dice a Tentare que el estudio la quiere. Se enseña lo que CONTESTA el
 * servidor: «enviada» solo si el correo salió; si ya la había pedido hoy, lo dice.
 */
function PedirAcceso({ plataforma, titulo, texto, boton, pasos, showToast }: {
  plataforma: Plataforma; titulo: string; texto: string; boton: string; pasos?: string[]; showToast: MostrarToast;
}) {
  const [estado, setEstado] = useState<'inicial' | 'enviando' | 'enviada'>('inicial');
  const nombre = NOMBRE_PLATAFORMA[plataforma];

  async function pedir() {
    if (estado !== 'inicial') return;
    setEstado('enviando');
    try {
      // Las rutas de staff autentican con el JWT explícito, no con cookies.
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setEstado('inicial');
        showToast('Tu sesión ha caducado. Inicia sesión de nuevo.', { variant: 'error' });
        return;
      }
      const r = await fetch('/api/plataformas/pedir-acceso', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ plataforma }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; yaPedida?: boolean };
      if (r.ok || j.yaPedida) {
        setEstado('enviada');
        showToast(r.ok ? `Petición enviada: te avisamos cuando haya novedades de ${nombre}` : `Ya nos pediste ${nombre} hoy`);
        return;
      }
      setEstado('inicial');
      showToast(r.status === 401 ? 'Tu sesión ha caducado. Inicia sesión de nuevo.' : j.error ?? 'No hemos podido enviar la petición', { variant: 'error' });
    } catch {
      setEstado('inicial');
      showToast('No hemos podido enviar la petición. Revisa tu conexión.', { variant: 'error' });
    }
  }

  return (
    <div className="mt-3 space-y-2 rounded-xl bg-muted/50 px-3 py-3" data-testid={`pedir-acceso-${plataforma.toLowerCase()}`}>
      <p className="text-xs font-semibold text-foreground">{titulo}</p>
      <p className="text-xs text-muted-foreground">{texto}</p>
      {pasos && (
        <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-muted-foreground">
          {pasos.map(paso => <li key={paso}>{paso}</li>)}
        </ol>
      )}
      {estado === 'enviada' ? (
        <p role="status" className="text-xs font-semibold text-foreground">Petición enviada. Te avisamos por correo.</p>
      ) : (
        <button
          type="button"
          onClick={() => void pedir()}
          disabled={estado === 'enviando'}
          aria-busy={estado === 'enviando'}
          className="max-md:min-h-11 rounded-lg px-3 py-1.5 text-xs font-semibold text-brand-foreground disabled:opacity-50"
          style={{ background: 'var(--brand)' }}
        >
          {estado === 'enviando' ? 'Enviando…' : boton}
        </button>
      )}
    </div>
  );
}
