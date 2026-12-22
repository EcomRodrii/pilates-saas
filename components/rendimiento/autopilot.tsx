'use client';

// Rendimiento · Autopilot: lo que Tentare escribe a los clientes por su cuenta, con qué
// permiso y con qué límites. Una sola config (`useAutonomiaConfig` → /api/decisiones/autonomia)
// y las mismas propuestas que Oportunidades. Lo que consigue se mide en Campañas («Autopilot»).
//
// Solo la propietaria: la API y la RLS de la config ya lo exigen. Sin anuncios de pago: no
// hay integración. Las invitaciones a clases no tienen modo automático: no existe todavía.
import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { FilaSituacion } from '@/components/decision/fila-situacion';
import { WhileYouSlept } from '@/components/decision/while-you-slept';
import { TentiIcono } from '@/components/tenti/tenti-icono';
import { mensajeParaSocia } from '@/lib/decision/mensajes-socia';
import { DIAS_ENTRE_MENSAJES_MAX, DIAS_ENTRE_MENSAJES_MIN, type AutonomiaConfig, type CategoriaConfigurable, type ModoCategoria, type TipoAccion } from '@/lib/decision/autonomia';
import type { OportunidadesResumen } from '@/lib/crecimiento/resumen-servidor';
import { cn } from '@/lib/utils';
import { btnPrimary, btnSecondary, inputCls } from '@/components/configuracion/estilos';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useStudio } from '@/lib/studio-context';
import type { useToast } from '@/components/ui/toast';
import type { Situaciones } from './usar-situaciones';
import { BOTON_TEXTO, Esqueleto, Insignia, NoSePudo, TARJETA, Tarjeta, type Lectura } from './piezas';
import type { PestanaRendimiento } from './pantalla';

export const NOMBRE_MODO: Record<ModoCategoria, string> = { NO: 'No permitido', APROBACION: 'Con mi aprobación', AUTO: 'Automático' };
const MODOS: readonly ModoCategoria[] = ['NO', 'APROBACION', 'AUTO'];

const CATEGORIAS: readonly { id: Exclude<CategoriaConfigurable, 'INVITAR_CLASES'>; titulo: string; detalle: string }[] = [
  { id: 'SEGUIMIENTOS', titulo: 'Seguimientos', detalle: 'Contactos nuevos, clases de prueba, bonos que se acaban y primeros días.' },
  { id: 'RIESGO', titulo: 'Clientes que dejan de venir', detalle: 'Escribir a quien lleva semanas sin venir o viene mucho menos.' },
  { id: 'OFERTAS', titulo: 'Ofrecer descuentos', detalle: 'Un mensaje que regala un descuento crea un código de un solo uso. Solo a quien aceptó recibir ofertas.' },
];

const CANAL: Partial<Record<TipoAccion, { titulo: string; detalle: string }>> = {
  ENVIAR_EMAIL: { titulo: 'Email', detalle: 'Recuperar a quien deja de venir.' },
  CONTACTO_MANUAL: { titulo: 'WhatsApp', detalle: 'Si lo tienes conectado; si no, por email.' },
};

const MAX_PROPUESTAS = 5;

export function Autopilot({ s, lectura, onIr, toast }: {
  s: Situaciones; lectura: Lectura<OportunidadesResumen>; onIr: (p: PestanaRendimiento) => void; toast: ReturnType<typeof useToast>;
}) {
  const { studio } = useStudio();
  const { config, carga, tiposDisponibles, maxTope, guardando, error, guardar } = s.autonomia;
  const [borrador, setBorrador] = useState<AutonomiaConfig | null>(null);
  const [confirmar, setConfirmar] = useState<'activar' | 'guardar' | null>(null);
  const [verTodas, setVerTodas] = useState(false);

  if (carga === 'cargando') return <Esqueleto etiqueta="Cargando Autopilot" />;
  if (!config) return <Tarjeta sinRelleno><NoSePudo texto="No hemos podido cargar Autopilot. Vuelve a intentarlo en un momento." onReintentar={() => window.location.reload()} /></Tarjeta>;

  const b = borrador ?? config;
  const cambiado = borrador !== null && JSON.stringify(borrador) !== JSON.stringify(config);
  const editar = (parcial: Partial<AutonomiaConfig>) => setBorrador({ ...b, ...parcial });
  const ponerModo = (c: CategoriaConfigurable, modo: ModoCategoria) =>
    editar({ modos: { ...b.modos, [c]: modo }, ...(c === 'OFERTAS' && { descuentosAutomaticos: modo === 'AUTO' }) });
  const ponerCanal = (tipo: TipoAccion, si: boolean) =>
    editar({ tiposPermitidos: si ? [...new Set([...b.tiposPermitidos, tipo])] : b.tiposPermitidos.filter(t => t !== tipo) });

  // La pausa es inmediata; encender pide confirmación porque desde ese momento
  // se escribe a clientes sin preguntar. Y solo se dice que está hecho si se guardó.
  const cambiarActiva = async (activa: boolean) => {
    if (await guardar(config, { ...config, activa })) toast.show(activa ? 'Autopilot activado' : 'Autopilot en pausa: no enviará nada por su cuenta');
    else toast.showError(activa ? 'No se ha podido activar Autopilot.' : 'No se ha podido pausar Autopilot. Sigue activo: vuelve a intentarlo.');
  };
  const guardarBorrador = async () => {
    if (await guardar(config, b)) { setBorrador(null); toast.show('Guardado'); }
    else toast.showError('No se han podido guardar los cambios.');
  };
  /** Pasa algo a «Automático» con Autopilot encendido: empieza a enviarse solo, y se pregunta. */
  const abreAlgo = config.activa && CATEGORIAS.some(c => b.modos[c.id] === 'AUTO' && config.modos[c.id] !== 'AUTO');

  const { data } = s;
  const nHoy = data?.nAutonomasHoy ?? 0;
  const nFallidas = data?.nAutonomasFallidasHoy ?? 0;
  const mes = lectura.datos?.autopilotEsteMes;
  const propuestas = verTodas ? s.propuestas : s.propuestas.slice(0, MAX_PROPUESTAS);
  const nadaSolo = CATEGORIAS.every(c => config.modos[c.id] !== 'AUTO') || config.tiposPermitidos.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Estado de Autopilot" className={cn(TARJETA, 'flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5')}>
        <div className="flex min-w-0 flex-1 basis-72 items-start gap-3">
          {/* Tenti: aquí Tentare actúa por su cuenta. Quieto siempre: si va o no lo dice la etiqueta. */}
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted"><TentiIcono ancho={22} /></span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
              {config.activa ? <Insignia tono="exito" punto>Activo</Insignia> : <Insignia punto>En pausa</Insignia>}
              {config.activa && <span>Hoy: {nHoy} {nHoy === 1 ? 'enviado' : 'enviados'}{nFallidas > 0 && ` · ${nFallidas} no ${nFallidas === 1 ? 'salió' : 'salieron'}`}</span>}
              {mes && <span>Este mes: {mes.mensajes} {mes.mensajes === 1 ? 'mensaje' : 'mensajes'} · {mes.clientasRecuperadas} {mes.clientasRecuperadas === 1 ? 'cliente ha vuelto' : 'clientes han vuelto'}</span>}
            </p>
            <p className="mt-1.5 max-w-[70ch] text-[13px] text-foreground text-pretty">
              {config.activa
                ? nadaSolo ? 'Ahora mismo no tiene nada en automático: lo prepara y espera tu aprobación.' : 'Envía solo lo que tienes en «Automático», siempre a quien aceptó recibir comunicaciones y con enlace de baja.'
                : 'No envía nada por su cuenta. Lo que prepara te espera aquí para que lo apruebes tú.'}
            </p>
          </div>
        </div>
        {config.activa
          ? <button type="button" className={btnSecondary} disabled={guardando} onClick={() => cambiarActiva(false)}>Pausar Autopilot</button>
          : <button type="button" className={btnPrimary} disabled={guardando} onClick={() => setConfirmar('activar')}>Activar Autopilot</button>}
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Tarjeta sinRelleno titulo={<span className="inline-flex items-center gap-2">Esperan tu aprobación{s.propuestas.length > 0 && <Insignia>{s.propuestas.length}</Insignia>}</span>} id="propuestas-titulo" sub="Los cobros pendientes no están aquí: van en Oportunidades.">
            {!data ? <p className="px-4 pb-5 text-[13px] text-muted-foreground sm:px-5">No hemos podido leer las propuestas. Vuelve a intentarlo en un momento.</p>
              : s.propuestas.length === 0 ? <p className="px-4 pb-5 text-[13px] text-muted-foreground sm:px-5">Ahora mismo no hay ningún mensaje que proponer. Se vuelve a mirar cada día.</p>
                : (
                  <div className="divide-y divide-border border-t border-border">
                    {propuestas.map(r => (
                      <FilaSituacion key={r.id} variante="completo" recomendacion={r} saldraSola={s.saldranSolas.has(r.id)} mensaje={r.sinPermisoOfertas ? null : mensajeParaSocia(r.tipo, r.datosUsados, studio?.nombre ?? '')} {...s.accionesDe(r)} />
                    ))}
                    {s.propuestas.length > propuestas.length && (
                      <div className="px-5 py-3"><button type="button" className={BOTON_TEXTO} onClick={() => setVerTodas(true)}>Ver {s.propuestas.length - propuestas.length} más</button></div>
                    )}
                  </div>
                )}
          </Tarjeta>

          <Tarjeta sinRelleno titulo="Qué puede hacer solo" id="permisos-titulo" sub="Lo que Autopilot puede hacer en tu nombre. Nunca lo supera.">
            <ul className="divide-y divide-border border-t border-border">
              {CATEGORIAS.map(c => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                  <div className="min-w-0 flex-1 basis-60">
                    <p id={`modo-${c.id}`} className="text-[13.5px] font-semibold text-foreground">{c.titulo}</p>
                    <p className="text-[12.5px] text-muted-foreground text-pretty">{c.detalle}</p>
                  </div>
                  <div role="group" aria-labelledby={`modo-${c.id}`} className="inline-flex max-w-full flex-wrap rounded-lg border border-border bg-muted p-0.5">
                    {MODOS.map(m => (
                      <button key={m} type="button" aria-pressed={b.modos[c.id] === m} disabled={guardando} onClick={() => ponerModo(c.id, m)}
                        className={cn('zona-tactil min-h-8 rounded-md px-3 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60',
                          b.modos[c.id] === m ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}>
                        {NOMBRE_MODO[m]}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
              <FilaFija titulo="Invitar a clases por llenar" detalle="Eliges tú a quién, clase a clase, en Oportunidades." valor="Siempre con tu aprobación" />
              <FilaFija titulo="Cobros y avisos de deuda" detalle="Nunca cobra ni toca tarjetas, y no gestiona anuncios de pago." valor="Nunca" />
            </ul>
            <fieldset className="border-t border-border px-4 py-4 sm:px-5">
              <legend className="float-left mb-2 w-full text-[13.5px] font-semibold text-foreground">Por dónde puede escribir solo</legend>
              <div className="clear-both grid gap-3 sm:grid-cols-2">
                {tiposDisponibles.filter(t => CANAL[t]).map(t => (
                  <label key={t} className="flex cursor-pointer items-start gap-2.5">
                    <input type="checkbox" className="mt-0.5 size-4 accent-[var(--foreground)]" checked={b.tiposPermitidos.includes(t)} disabled={guardando} onChange={e => ponerCanal(t, e.target.checked)} />
                    <span className="text-[13px] text-foreground">{CANAL[t]!.titulo}<span className="block text-[12.5px] text-muted-foreground">{CANAL[t]!.detalle}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="border-t border-border px-4 py-4 sm:px-5">
              <legend className="float-left mb-2 w-full text-[13.5px] font-semibold text-foreground">Límites de seguridad</legend>
              <div className="clear-both grid gap-4 sm:grid-cols-2">
                <label className="block text-[13px] text-foreground">Mensajes al día, como máximo
                  <input type="number" inputMode="numeric" min={0} max={maxTope} className={cn(inputCls, 'mt-1.5 block max-w-28')} value={b.maxDiario} disabled={guardando}
                    onChange={e => editar({ maxDiario: Math.max(0, Math.min(maxTope, Math.round(Number(e.target.value) || 0))) })} />
                </label>
                <label className="block text-[13px] text-foreground">Días entre mensajes a un mismo cliente
                  <input type="number" inputMode="numeric" min={DIAS_ENTRE_MENSAJES_MIN} max={DIAS_ENTRE_MENSAJES_MAX} className={cn(inputCls, 'mt-1.5 block max-w-28')} value={b.diasEntreMensajes} disabled={guardando}
                    onChange={e => editar({ diasEntreMensajes: Math.max(DIAS_ENTRE_MENSAJES_MIN, Math.min(DIAS_ENTRE_MENSAJES_MAX, Math.round(Number(e.target.value) || DIAS_ENTRE_MENSAJES_MIN))) })} />
                  <span className="mt-1 block text-[12px] text-muted-foreground">Cuenta todo lo que Tentare le escribe, lo apruebes tú o salga solo.</span>
                </label>
              </div>
            </fieldset>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
              {error && <p role="alert" className="mr-auto text-[12.5px] text-destructive">{error}</p>}
              <button type="button" className={btnSecondary} disabled={!cambiado || guardando} onClick={() => setBorrador(null)}>Descartar</button>
              <button type="button" className={btnPrimary} disabled={!cambiado || guardando} onClick={() => (abreAlgo ? setConfirmar('guardar') : void guardarBorrador())}>Guardar</button>
            </div>
          </Tarjeta>
        </div>

        <aside aria-label="Lo que ha hecho" className="flex min-w-0 flex-col gap-4">
          {data?.resumen && <WhileYouSlept items={data.resumen.mientrasDormias} />}
          <Tarjeta titulo="Lo que consigue" id="medicion-titulo">
            <p className="text-[13px] text-muted-foreground text-pretty">Sus correos llevan un botón para reservar. Las visitas, reservas y clientes que traen se ven en Campañas, como «Autopilot».</p>
            <button type="button" className={cn(BOTON_TEXTO, 'mt-3')} onClick={() => onIr('campanas')}>Ver en Campañas</button>
          </Tarjeta>
          <p className="flex items-start gap-2 px-1 text-[12.5px] text-muted-foreground">
            <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />Todo lo que envía queda en la Actividad, en Oportunidades.
          </p>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmar !== null}
        onOpenChange={v => { if (!v) setConfirmar(null); }}
        titulo={confirmar === 'guardar' ? '¿Dejar que lo envíe solo?' : '¿Activar Autopilot?'}
        descripcion={`Desde ahora escribirá a tus clientes sin preguntarte lo que tengas en «Automático»: como mucho ${b.maxDiario} mensajes al día y uno por cliente cada ${b.diasEntreMensajes} días, solo a quien aceptó recibir comunicaciones. Puedes pausarlo en cualquier momento.`}
        textoConfirmar={confirmar === 'guardar' ? 'Sí, guardar' : 'Activar'}
        onConfirm={() => { const que = confirmar; setConfirmar(null); void (que === 'guardar' ? guardarBorrador() : cambiarActiva(true)); }}
      />
    </div>
  );
}

function FilaFija({ titulo, detalle, valor }: { titulo: string; detalle: string; valor: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-[13.5px] font-semibold text-foreground">{titulo}</p>
        <p className="text-[12.5px] text-muted-foreground">{detalle}</p>
      </div>
      <Insignia>{valor}</Insignia>
    </li>
  );
}
