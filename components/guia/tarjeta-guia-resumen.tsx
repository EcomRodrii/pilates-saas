'use client';

// La tarjeta del Resumen con la guía paso a paso: el paso que toca, explicado en una frase, con su
// botón. «Se marca solo cuando lo haces». Terminada, «Tu estudio está en marcha» (solo el primer mes).

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, ChevronDown, ChevronUp, Flag } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { hrefPaso, RUTA_GUIA } from '@/lib/guia/ruta-puesta-en-marcha';
import { BOTON_DESTACADO, Baldosa, fondoTenido } from '@/components/dashboard/vivo';
import { cn } from '@/lib/utils';
import { useGuiaPasoAPaso } from './use-guia-paso-a-paso';
import { BarraTramos, ICONOS_PASO, TONO_PASO } from './guia-paso-a-paso-vista';

/** `siempre`: el Inicio del panel nuevo la enseña aunque la propietaria la cerrara alguna vez (como la guía de arranque de Shopify, no se esconde mientras quede algo). */
export function TarjetaGuiaResumen({ siempre = false }: { siempre?: boolean } = {}) {
  const { studio, updateStudio } = useStudio();
  const { ruta, ocultada, saltar } = useGuiaPasoAPaso();
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState(false);
  if (!studio || !ruta) return null;

  // Minimizar y recuperar: la guía NO se descarta nunca. `onboardingDescartadoEn` (del estudio, vale en
  // cualquier dispositivo) solo dice «la tengo plegada»; recuperarla lo borra. El progreso no se toca.
  const minimizada = ocultada && !siempre;
  async function plegar(plegada: boolean) {
    if (guardando) return;
    setGuardando(true);
    setFallo(false);
    const res = await Promise.resolve(updateStudio({ onboardingDescartadoEn: plegada ? new Date().toISOString() : null })).catch(() => ({ ok: false }));
    if ((res as { ok?: boolean } | undefined)?.ok === false) setFallo(true);
    setGuardando(false);
  }
  const botonPlegar = (
    <button type="button" onClick={() => plegar(!minimizada)} disabled={guardando}
      aria-expanded={!minimizada} aria-controls="guia-resumen-cuerpo"
      aria-label={minimizada ? 'Mostrar la guía' : 'Minimizar la guía'}
      className="-m-1.5 flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50">
      {minimizada ? <ChevronDown size={16} aria-hidden /> : <ChevronUp size={16} aria-hidden />}
    </button>
  );
  const error = fallo && <p role="alert" className="mt-2 text-[12px] text-destructive">No se ha podido guardar. Inténtalo otra vez.</p>;

  if (minimizada) {
    return (
      <section aria-labelledby="guia-resumen-titulo" data-testid="pon-en-marcha" data-minimizada="" className="rounded-t-card border px-5 py-3 shadow-t-card">
        <div className="flex items-center gap-3">
          <Baldosa tono={ruta.terminada ? 'verde' : 'magenta'} Icono={ruta.terminada ? Check : Flag} tamano="sm" />
          <h2 id="guia-resumen-titulo" className="min-w-0 flex-1 truncate text-[14px] font-semibold text-foreground">
            Guía de configuración <span className="font-normal text-muted-foreground">· {ruta.hechos} de {ruta.total}</span>
          </h2>
          {botonPlegar}
        </div>
        {error}
      </section>
    );
  }

  if (ruta.terminada) {
    return (
      <section aria-labelledby="guia-resumen-titulo" data-testid="pon-en-marcha" data-terminada="" className="rounded-t-card border p-5 shadow-t-card sm:p-6" style={fondoTenido('verde', 18)}>
        <div className="flex items-start gap-3">
          <Baldosa tono="verde" Icono={Check} tamano="sm" />
          <div className="min-w-0 flex-1">
            <h2 id="guia-resumen-titulo" className="text-[16px] font-semibold leading-tight text-foreground">Tu estudio está preparado para operar</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">{ruta.hechos} de {ruta.total} hechos. Aquí tienes la guía cuando quieras repasarla.</p>
          </div>
          {botonPlegar}
        </div>
        <div id="guia-resumen-cuerpo" className="mt-3">
          <div className="mt-1"><BarraTramos ruta={ruta} actual="" /></div>
          <Link href={RUTA_GUIA} className="zona-tactil mt-2 inline-flex rounded-full px-2.5 py-1.5 text-[13px] font-medium text-[color:var(--t-text-link)] hover:bg-muted">
            Repasar los {ruta.pasos.length} pasos
          </Link>
        </div>
        {error}
      </section>
    );
  }

  const t = ruta.ahora;
  if (!t) return null;
  const Icono = ICONOS_PASO[t.icono];
  return (
    <section
      aria-labelledby="guia-resumen-titulo"
      data-testid="pon-en-marcha"
      data-guia=""
      className="rounded-t-card border p-5 shadow-t-card sm:p-6"
      style={{
        backgroundImage: 'linear-gradient(135deg, var(--card) 45%, color-mix(in srgb, var(--t-blue-500) 7%, var(--card)) 100%)',
        borderColor: 'color-mix(in srgb, var(--t-blue-500) 12%, var(--border))',
      }}
    >
      <div className="flex items-start gap-3">
        <Baldosa tono="magenta" Icono={Flag} tamano="sm" />
        <div className="min-w-0 flex-1">
          <h2 id="guia-resumen-titulo" className="text-[16px] font-semibold leading-tight text-foreground">
            <span data-recorrido="lista" className="inline-block">Pon en marcha tu estudio</span>
          </h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Te llevamos por todo, paso a paso. Se marca solo cuando lo haces.</p>
        </div>
        {botonPlegar}
      </div>
      <div id="guia-resumen-cuerpo" className="mt-4 flex items-baseline justify-between gap-3 text-[13px] text-muted-foreground">
        <b className="text-[15px] font-semibold text-foreground" data-testid="paso-de-cinco">{ruta.etiqueta}</b>
        <span>{ruta.hechos} de {ruta.total} hechos</span>
      </div>
      <div className="mt-1"><BarraTramos ruta={ruta} actual={t.id} /></div>

      <div className="mt-4 flex items-start gap-3 rounded-2xl bg-card p-3.5 shadow-t-card ring-1 ring-border">
        <Baldosa tono={TONO_PASO[t.icono]} Icono={Icono} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-5 text-foreground">{t.titulo}</p>
          <p className="mt-1 text-[13.5px] leading-[19px] text-muted-foreground text-pretty">{t.que}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link href={hrefPaso(t.id)} className={cn(BOTON_DESTACADO, 'h-10 px-4 text-[13.5px]')}>
              Seguir con la guía<ArrowRight size={15} aria-hidden />
            </Link>
            {t.saltable && (
              <button type="button" onClick={() => saltar(t.id)} className="zona-tactil rounded-full px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
                Saltar
              </button>
            )}
            <Link href={RUTA_GUIA} className="zona-tactil rounded-full px-2.5 py-1.5 text-[13px] font-medium text-[color:var(--t-text-link)] hover:bg-muted">
              Ver los {ruta.pasos.length} pasos
            </Link>
          </div>
        </div>
      </div>
      {error}
    </section>
  );
}
