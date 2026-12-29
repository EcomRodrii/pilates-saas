'use client';

// La ficha del cliente en el teléfono (piloto). Solo coloca: los datos, los permisos, las acciones y los diálogos son los
// de `FichaClienta`, que llega aquí con cada cosa ya filtrada por rol. Sin reglas propias.
// Orden: quién es → lo que toca hacer ahora → cómo está → bono o cuota → próximas clases → el resto, en secciones.

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, MoreHorizontal, type LucideIcon } from 'lucide-react';
import type { AlertaCabecera, CeldaCabecera } from '@/components/clientas/ficha/piezas-ficha';
import { DashboardSheet } from '@/components/ui/dashboard-sheet';
import type { AccionMenu } from '@/components/ui/menu-acciones';
import { cn } from '@/lib/utils';

const tarjeta = 'overflow-hidden rounded-2xl border border-border bg-card';
const fila = 'flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-muted';
const titulo = 'mb-2 px-1 text-[13px] font-semibold text-muted-foreground';
const circulo = 'flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground active:bg-muted';

export interface GrupoAcciones { titulo: string; acciones: AccionMenu[] }
export interface SeccionFicha { id: string; icono: LucideIcon; nombre: string; detalle?: string | null; alAbrir: () => void }
export interface ContactoFicha { nombre: string; icono: LucideIcon; href?: string | null; alPulsar?: () => void; externo?: boolean }

/** Arriba: atrás y, si hay algo más que hacer, «Más» (una hoja por grupos). Sirve también dentro de una sección. */
export function BarraFichaMovil({ titulo: texto, sub, volver, grupos = [] }: {
  titulo?: string; sub?: string; volver: ReactNode; grupos?: GrupoAcciones[];
}) {
  const [abierta, setAbierta] = useState(false);
  return (
    <header className="flex min-h-11 items-center gap-3">
      {volver}
      <div className="min-w-0 flex-1">
        {texto && <h1 className="truncate text-[17px] font-semibold text-foreground">{texto}</h1>}
        {sub && <p className="truncate text-[12.5px] text-muted-foreground">{sub}</p>}
      </div>
      {grupos.length > 0 && (
        <button type="button" className={circulo} aria-label="Más acciones" aria-haspopup="dialog" onClick={() => setAbierta(true)}>
          <MoreHorizontal size={20} aria-hidden />
        </button>
      )}
      <DashboardSheet
        open={abierta}
        onClose={() => setAbierta(false)}
        label="Más acciones"
        backdropClassName="fixed inset-0 z-50 flex items-end justify-center bg-black/40"
        sheetClassName="bg-background w-full max-w-[560px] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-3xl p-4 shadow-2xl"
        sheetStyle={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}
      >
        {grupos.map(g => (
          <section key={g.titulo} className="mb-4">
            <h2 className={titulo}>{g.titulo}</h2>
            <div className={cn(tarjeta, 'divide-y divide-border')}>
              {g.acciones.map(a => (
                <button key={a.texto} type="button" className={cn(fila, 'min-h-12', a.peligro && 'text-destructive')} onClick={() => { setAbierta(false); a.onClick(); }}>
                  <a.icono size={18} aria-hidden className="shrink-0" />
                  <span className="min-w-0 text-[15px] font-medium">{a.texto}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        <button type="button" onClick={() => setAbierta(false)} className="flex min-h-12 w-full items-center justify-center text-[14px] font-semibold text-muted-foreground">Cerrar</button>
      </DashboardSheet>
    </header>
  );
}

export const botonAtrasFicha = circulo;

export function VolverFicha({ alPulsar, etiqueta }: { alPulsar: () => void; etiqueta: string }) {
  return <button type="button" className={circulo} aria-label={etiqueta} onClick={alPulsar}><ArrowLeft size={20} aria-hidden /></button>;
}

export function FichaMovil({ avatar, nombre, pastillas, contactoLinea, principal, contactos, avisos, alertas, resumen, plan, gestionar, avisosPlan, proximas, secciones, datos, seguimiento }: {
  avatar: ReactNode;
  nombre: string;
  pastillas: ReactNode;
  contactoLinea: string | null;
  principal: { texto: string; icono: LucideIcon; alPulsar: () => void } | null;
  contactos: ContactoFicha[];
  avisos: ReactNode;
  alertas: AlertaCabecera[];
  resumen: CeldaCabecera[];
  plan: { nombre: string; lineas: ReactNode[] } | null;
  /** A la pantalla del bono o la cuota; solo para quien puede mover dinero. */
  gestionar: string | null;
  avisosPlan: ReactNode;
  proximas: { id: string; clase: string; cuando: string; enEspera: boolean; extra: ReactNode }[];
  secciones: SeccionFicha[];
  /** Contacto, etiquetas, notas y datos: plegado, para no empujar lo de cada día. */
  datos: ReactNode;
  seguimiento: ReactNode;
}) {
  const [verDatos, setVerDatos] = useState(false);
  return (
    <div className="space-y-5" data-testid="ficha-movil">
      <div className="flex items-center gap-3">
        {avatar}
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-semibold leading-tight text-foreground text-balance">{nombre}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{pastillas}</div>
          {contactoLinea && <p className="mt-1.5 truncate text-[12.5px] text-muted-foreground">{contactoLinea}</p>}
        </div>
      </div>

      {(principal || contactos.length > 0) && (
        <div className="space-y-2" data-testid="acciones-ficha-movil">
          {principal && (
            <button type="button" onClick={principal.alPulsar} className="flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-transform active:scale-[0.99] motion-reduce:transition-none">
              <principal.icono size={18} aria-hidden />{principal.texto}
            </button>
          )}
          {contactos.length > 0 && (
            <div className="grid auto-cols-fr grid-flow-col gap-2">
              {contactos.map(c => {
                const clase = 'flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-muted px-2 text-[13px] font-semibold text-foreground';
                const dentro = <><c.icono size={15} aria-hidden className="shrink-0" />{c.nombre}</>;
                return c.href
                  ? <a key={c.nombre} href={c.href} target={c.externo ? '_blank' : undefined} rel={c.externo ? 'noopener noreferrer' : undefined} onClick={c.alPulsar} className={clase}>{dentro}</a>
                  : <button key={c.nombre} type="button" onClick={c.alPulsar} className={clase}>{dentro}</button>;
              })}
            </div>
          )}
        </div>
      )}

      {avisos}

      {alertas.length > 0 && (
        <ul className={cn(tarjeta, 'divide-y divide-border')}>
          {alertas.map((a, i) => {
            const dentro = <><a.icono size={16} aria-hidden className={cn('shrink-0', a.tono === 'problema' && 'text-destructive')} /><span className="min-w-0 flex-1 text-[13.5px] text-pretty">{a.texto}</span></>;
            return <li key={i}>{a.onClick ? <button type="button" onClick={a.onClick} className={cn(fila, 'min-h-12')}>{dentro}<ChevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground" /></button> : <div className={cn(fila, 'min-h-12')}>{dentro}</div>}</li>;
          })}
        </ul>
      )}

      <dl className={cn(tarjeta, 'divide-y divide-border')} data-testid="resumen-ficha-movil">
        {resumen.map(c => {
          const dentro = (
            <>
              <dt className="shrink-0 text-[13.5px] text-muted-foreground">{c.etiqueta}</dt>
              <dd className={cn('min-w-0 flex-1 text-right text-[14px] font-semibold text-pretty', c.tono === 'problema' && 'text-destructive')}>
                {c.valor}
                {c.detalle && <span className="block text-[12px] font-normal text-muted-foreground">{c.detalle}</span>}
              </dd>
            </>
          );
          return c.onClick
            ? <button key={c.etiqueta} type="button" onClick={c.onClick} className={cn(fila, 'min-h-12')}>{dentro}<ChevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground" /></button>
            : <div key={c.etiqueta} className={cn(fila, 'min-h-12')}>{dentro}</div>;
        })}
      </dl>

      <section aria-label="Bono o cuota">
        <h2 className={titulo}>Bono o cuota</h2>
        <div className={tarjeta}>
          <div className="px-4 py-3">
            {plan ? (
              <>
                <p className="text-[16px] font-semibold text-foreground">{plan.nombre}</p>
                {plan.lineas.map((l, i) => <div key={i} className="mt-1 text-[13.5px] text-muted-foreground text-pretty">{l}</div>)}
              </>
            ) : <p className="text-[14px] text-muted-foreground">Sin bono ni cuota.</p>}
            {avisosPlan}
          </div>
          {gestionar && (
            <Link href={gestionar} className={cn(fila, 'min-h-12 border-t border-border text-[14px] font-semibold text-foreground')}>
              <span className="flex-1">Gestionar bono o cuota</span><ChevronRight size={16} aria-hidden className="text-muted-foreground" />
            </Link>
          )}
        </div>
      </section>

      <section aria-label="Próximas clases">
        <h2 className={titulo}>Próximas clases</h2>
        <ul className={cn(tarjeta, 'divide-y divide-border')}>
          {proximas.length === 0 && (
            <li><Link href="/calendario" className={cn(fila, 'min-h-12')}><span className="flex-1 text-[14px] text-muted-foreground">Ninguna reservada</span><span className="text-[13.5px] font-semibold">Ver calendario</span></Link></li>
          )}
          {proximas.map(p => (
            <li key={p.id} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-semibold text-foreground">{p.clase}</p>
                <p className="text-[12.5px] text-muted-foreground">{p.cuando}{p.enEspera ? ' · en lista de espera' : ''}</p>
              </div>
              {p.extra}
            </li>
          ))}
        </ul>
      </section>

      {seguimiento}

      <nav aria-label="Secciones de la ficha" className={cn(tarjeta, 'divide-y divide-border')}>
        {secciones.map(s => (
          <button key={s.id} type="button" onClick={s.alAbrir} className={fila}>
            <s.icono size={18} aria-hidden className="shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium text-foreground">{s.nombre}</span>
              {s.detalle && <span className="block text-[12.5px] text-muted-foreground">{s.detalle}</span>}
            </span>
            <ChevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground" />
          </button>
        ))}
      </nav>

      <section>
        <button type="button" aria-expanded={verDatos} onClick={() => setVerDatos(v => !v)} className={cn(tarjeta, fila, 'min-h-14')}>
          <span className="flex-1 text-[15px] font-medium text-foreground">Contacto, etiquetas y notas</span>
          <ChevronDown size={16} aria-hidden className={cn('text-muted-foreground transition-transform motion-reduce:transition-none', verDatos && 'rotate-180')} />
        </button>
        {verDatos && <div className="mt-2 animate-in fade-in slide-in-from-top-1 motion-reduce:animate-none">{datos}</div>}
      </section>
    </div>
  );
}
