'use client';

// Crecimiento F3 · Autopilot: el piloto automático del Centro de Control visto
// desde Crecimiento. No es un segundo motor ni un segundo interruptor: lee y
// guarda la MISMA config (`useAutonomiaConfig` → /api/decisiones/autonomia) y
// enseña las MISMAS propuestas (`useDecisiones`), centrado en lo que escribe a
// las clientas. Lo que consigue se mide en Campañas («Autopilot»).
//
// Solo la propietaria (la API y la RLS de la config ya lo exigen; quien lo monta
// tampoco lo enseña a nadie más). Sin anuncios de pago: no hay integración.

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { useAutonomiaConfig } from '@/components/decision/use-autonomia-config';
import { useDecisiones, type RecomendacionAPI, type ResultadoAccion } from '@/components/decision/use-decisiones';
import { FilaSituacion } from '@/components/decision/fila-situacion';
import { DIAS_ENTRE_MENSAJES_MAX, DIAS_ENTRE_MENSAJES_MIN, type AutonomiaConfig, type TipoAccion } from '@/lib/decision/autonomia';
import { cn } from '@/lib/utils';
import { btnPrimary, btnSecondary, cardCls, inputCls } from '@/components/configuracion/estilos';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { MostrarToast } from '@/components/ui/toast';

const PERMISO_TIPO: Partial<Record<TipoAccion, { titulo: string; detalle: string }>> = {
  ENVIAR_EMAIL: {
    titulo: 'Escribir a clientas por email',
    detalle: 'Recuperar a quien deja de venir, convertir clases de prueba, renovar bonos.',
  },
  CONTACTO_MANUAL: {
    titulo: 'Mensajes de seguimiento',
    detalle: 'Por WhatsApp si lo tienes conectado; si no, por email.',
  },
};

/**
 * Lo que Autopilot propone: mensajes a una clienta concreta para recuperarla,
 * convertirla o renovarla. Fuera los avisos internos y los de dinero: reclamar
 * un recibo pendiente también es un contacto con una clienta, pero no es
 * crecimiento y se gestiona en el Centro de Control.
 */
const TIPOS_DE_COBRO = new Set(['COBRAR_PENDIENTE', 'RECUPERAR_PAGOS']);
function esPropuesta(r: RecomendacionAPI): boolean {
  return !!r.socioId && !TIPOS_DE_COBRO.has(r.tipo)
    && (r.accion.tipo === 'ENVIAR_EMAIL' || r.accion.tipo === 'CONTACTO_MANUAL');
}

const MAX_PROPUESTAS = 5;

export function TabAutopilot({ showToast, onVerCampanas }: { showToast: MostrarToast; onVerCampanas: () => void }) {
  const autonomia = useAutonomiaConfig();
  const { config, carga, tiposDisponibles, maxTope, guardando, error, guardar } = autonomia;
  const { data, loading: cargandoPropuestas, aprobar, rechazar, yaContactada } = useDecisiones();
  const [borrador, setBorrador] = useState<AutonomiaConfig | null>(null);
  const [confirmarActivar, setConfirmarActivar] = useState(false);
  const [procesando, setProcesando] = useState<Set<string>>(new Set());

  const propuestas = useMemo(
    () => [...(data?.prioridades ?? []), ...(data?.masSituaciones ?? [])].filter(esPropuesta),
    [data],
  );

  if (carga === 'cargando') {
    return <div className={`${cardCls} h-40 animate-pulse`} aria-busy="true" aria-label="Cargando Autopilot" />;
  }
  if (carga === 'no-incluido' || carga === 'error' || !config) {
    return (
      <div className={`${cardCls} p-5`}>
        <p className="text-[12.5px] text-muted-foreground text-pretty">
          {carga === 'no-incluido'
            ? 'Autopilot forma parte del Centro de Control, que no está incluido en tu plan.'
            : 'No hemos podido cargar Autopilot. Vuelve a intentarlo en un momento.'}
        </p>
      </div>
    );
  }

  const b = borrador ?? config;
  const cambiado = borrador !== null && JSON.stringify(borrador) !== JSON.stringify(config);
  const editar = (parcial: Partial<AutonomiaConfig>) => setBorrador({ ...b, ...parcial });
  const ponerTipo = (tipo: TipoAccion, auto: boolean) => {
    const set = new Set(b.tiposPermitidos);
    if (auto) set.add(tipo); else set.delete(tipo);
    editar({ tiposPermitidos: [...set] });
  };

  // La pausa es inmediata; encender pide confirmación porque desde ese momento
  // se escribe a clientas sin preguntar.
  const cambiarActiva = async (activa: boolean) => {
    await guardar(config, { ...config, activa });
    showToast(activa ? 'Autopilot activado' : 'Autopilot en pausa: no enviará nada por su cuenta');
  };

  async function accionar(r: RecomendacionAPI, accion: (r: RecomendacionAPI) => Promise<ResultadoAccion>) {
    setProcesando(prev => new Set(prev).add(r.id));
    const res = await accion(r);
    if (!res.ok) showToast(res.error, { variant: 'error' });
    setProcesando(prev => { const sigue = new Set(prev); sigue.delete(r.id); return sigue; });
  }

  const nHoy = data?.nAutonomasHoy ?? 0;
  const nFallidasHoy = data?.nAutonomasFallidasHoy ?? 0;

  return (
    <section aria-labelledby="autopilot-titulo" className="space-y-4">
      <div className="max-w-[62ch]">
        <h4 id="autopilot-titulo" className="text-[15px] font-semibold text-foreground">Autopilot</h4>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground text-pretty">
          Tentare revisa tu estudio cada día y prepara mensajes para recuperar clientas, convertir clases de prueba y renovar bonos. Tú decides qué sale solo y qué espera tu aprobación.
        </p>
      </div>

      {/* Estado */}
      <div className={`${cardCls} flex flex-wrap items-start justify-between gap-4 p-5`}>
        <div className="max-w-[58ch]">
          <div className="flex items-center gap-2">
            <span className={cn('rounded-full px-2 py-0.5 text-[11.5px] font-medium',
              config.activa ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground')}>
              {config.activa ? 'Activo' : 'En pausa'}
            </span>
            {config.activa && (
              <span className="text-[12px] text-muted-foreground">
                Hoy: {nHoy} {nHoy === 1 ? 'mensaje enviado' : 'mensajes enviados'} solo{nFallidasHoy > 0 ? ` · ${nFallidasHoy} no ${nFallidasHoy === 1 ? 'salió' : 'salieron'}` : ''}
              </span>
            )}
          </div>
          <p className="mt-2 text-[12.5px] text-muted-foreground text-pretty">
            {config.activa
              ? `Envía solo lo que permites abajo: como mucho ${config.maxDiario} al día y un mensaje por clienta cada ${config.diasEntreMensajes} días. Solo a quien aceptó recibir comunicaciones, y siempre con enlace de baja.`
              : 'No envía nada por su cuenta. Lo que prepara te espera abajo para que lo apruebes tú.'}
          </p>
        </div>
        {config.activa ? (
          <button type="button" className={btnSecondary} disabled={guardando} onClick={() => cambiarActiva(false)}>
            Pausar Autopilot
          </button>
        ) : (
          <button type="button" className={btnPrimary} disabled={guardando} onClick={() => setConfirmarActivar(true)}>
            Activar Autopilot
          </button>
        )}
        {error && <p role="alert" className="w-full text-[12px] text-destructive">{error}</p>}
      </div>

      {/* Límites y permisos */}
      <div className={`${cardCls} p-5`}>
        <h5 className="text-[14px] font-semibold text-foreground">Límites y permisos</h5>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">Lo que Autopilot puede hacer en tu nombre. Nunca los supera.</p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-[13px] font-medium text-foreground">Mensajes al día, como máximo</span>
            <input type="number" inputMode="numeric" min={0} max={maxTope} className={cn(inputCls, 'mt-1.5 w-28')}
              value={b.maxDiario} disabled={guardando}
              onChange={e => editar({ maxDiario: Math.max(0, Math.min(maxTope, Math.round(Number(e.target.value) || 0))) })} />
          </label>
          <label className="block">
            <span className="text-[13px] font-medium text-foreground">Días entre mensajes a una misma clienta</span>
            <input type="number" inputMode="numeric" min={DIAS_ENTRE_MENSAJES_MIN} max={DIAS_ENTRE_MENSAJES_MAX}
              className={cn(inputCls, 'mt-1.5 w-28')} value={b.diasEntreMensajes} disabled={guardando}
              onChange={e => editar({ diasEntreMensajes: Math.max(DIAS_ENTRE_MENSAJES_MIN, Math.min(DIAS_ENTRE_MENSAJES_MAX, Math.round(Number(e.target.value) || DIAS_ENTRE_MENSAJES_MIN))) })} />
            <span className="mt-1 block text-[11.5px] text-muted-foreground">Cuenta todo lo que Tentare le escribe, lo apruebes tú o salga solo.</span>
          </label>
        </div>

        <ul className="mt-5 divide-y divide-border border-t border-border">
          {tiposDisponibles.filter(t => PERMISO_TIPO[t]).map(tipo => (
            <FilaPermiso key={tipo} titulo={PERMISO_TIPO[tipo]!.titulo} detalle={PERMISO_TIPO[tipo]!.detalle}
              automatico={b.tiposPermitidos.includes(tipo)} disabled={guardando}
              onCambio={auto => ponerTipo(tipo, auto)} />
          ))}
          <FilaPermiso titulo="Ofrecer descuentos"
            detalle="Un mensaje que regala un descuento crea un código de un solo uso. Con tu aprobación, nunca sale solo."
            automatico={b.descuentosAutomaticos} disabled={guardando}
            onCambio={auto => editar({ descuentosAutomaticos: auto })} />
        </ul>

        <div className="mt-4 flex items-start gap-2 rounded-lg bg-muted px-3 py-2">
          <ShieldCheck size={14} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-[12px] text-muted-foreground text-pretty">
            Nunca cobra ni toca tarjetas, y no gestiona anuncios de pago. Todo lo que envía queda en la actividad del Centro de Control.
          </p>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={btnSecondary} disabled={!cambiado || guardando} onClick={() => setBorrador(null)}>Descartar</button>
          <button type="button" className={btnPrimary} disabled={!cambiado || guardando}
            onClick={async () => { await guardar(config, b); setBorrador(null); }}>
            Guardar
          </button>
        </div>
      </div>

      {/* Propuestas */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h5 className="text-[14px] font-semibold text-foreground">Esperan tu aprobación</h5>
          <Link href="/centro-de-control" className="text-[12.5px] font-medium text-brand-medio underline-offset-2 hover:underline">
            Ver todo en el Centro de Control
          </Link>
        </div>
        {cargandoPropuestas && data === null ? (
          <div className={`${cardCls} h-20 animate-pulse`} aria-busy="true" aria-label="Cargando propuestas" />
        ) : data === null ? (
          <div className={`${cardCls} p-5`}>
            <p className="text-[12.5px] text-muted-foreground">No hemos podido leer las propuestas. Vuelve a intentarlo en un momento.</p>
          </div>
        ) : propuestas.length === 0 ? (
          <div className={`${cardCls} p-5`}>
            <p className="text-[12.5px] text-muted-foreground text-pretty">Ahora mismo no hay ningún mensaje que proponer. Tentare vuelve a mirarlo cada día.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {propuestas.slice(0, MAX_PROPUESTAS).map(r => (
              <FilaSituacion key={r.id} variante="completo" recomendacion={r}
                onAprobar={() => accionar(r, aprobar)}
                onYaContactada={() => accionar(r, yaContactada)}
                onRechazar={() => accionar(r, rechazar)}
                procesando={procesando.has(r.id)} />
            ))}
          </div>
        )}
      </div>

      {/* Medición */}
      <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3 p-5`}>
        <p className="max-w-[58ch] text-[12.5px] text-muted-foreground text-pretty">
          Los correos que prepara Autopilot, salgan solos o con tu aprobación, llevan un botón para reservar. Cuántas visitas, reservas y clientas traen se ve en Campañas, como «Autopilot».
        </p>
        <button type="button" className={btnSecondary} onClick={onVerCampanas}>Ver en Campañas</button>
      </div>

      <ConfirmDialog
        open={confirmarActivar}
        onOpenChange={setConfirmarActivar}
        titulo="¿Activar Autopilot?"
        descripcion={`Desde ahora escribirá a tus clientas sin preguntarte lo que tengas en «Automático»: como mucho ${config.maxDiario} mensajes al día y uno por clienta cada ${config.diasEntreMensajes} días, solo a quien aceptó recibir comunicaciones. Puedes pausarlo en cualquier momento.`}
        textoConfirmar="Activar"
        onConfirm={() => { setConfirmarActivar(false); void cambiarActiva(true); }}
      />
    </section>
  );
}

function FilaPermiso({ titulo, detalle, automatico, disabled, onCambio }: {
  titulo: string; detalle: string; automatico: boolean; disabled: boolean; onCambio: (automatico: boolean) => void;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="max-w-[48ch]">
        <p className="text-[13px] font-medium text-foreground">{titulo}</p>
        <p className="text-[12px] text-muted-foreground text-pretty">{detalle}</p>
      </div>
      <div role="radiogroup" aria-label={titulo} className="inline-flex rounded-lg border border-border bg-muted p-0.5">
        {([false, true] as const).map(auto => (
          <button key={String(auto)} type="button" role="radio" aria-checked={automatico === auto} disabled={disabled}
            onClick={() => onCambio(auto)}
            className={cn('min-h-9 rounded-md px-3 text-[12.5px] font-medium transition-colors disabled:opacity-60',
              automatico === auto ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}>
            {auto ? 'Automático' : 'Con mi aprobación'}
          </button>
        ))}
      </div>
    </li>
  );
}
