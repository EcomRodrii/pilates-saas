'use client';

// «Cambia de plan», desde Founding Studio gratis (todos los estudios nacen ahí). Como en Shopify: en «Plan» se ve el que tienes y un
// botón, y los planes están en una hoja, uno debajo de otro, cada uno con SU botón: se lee y se pulsa, no hay nada que marcar antes.
//
// Aquí no se cobra ni se decide nada: `onElegir` es el mismo camino a Stripe de siempre (`suscribir`, suscripcion-vista.tsx).

import { useState, type ReactNode } from 'react';
import { ArrowLeft, Loader2, XIcon } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ComparativaPlanes } from '@/components/planes/comparativa-planes';
import { NombrePlan } from '@/components/planes/nombre-plan';
import { SelectorIntervalo } from '@/components/planes/selector-intervalo';
import { FILA_TOPE_ALUMNAS, novedadesFrenteAlAnterior } from '@/lib/billing/catalogo-planes';
import { PLAN_ENTITLEMENTS, PLAN_INFO, PLANES, type Plan } from '@/lib/billing/entitlements';
import { euros, importeDe, type IntervaloUi } from '@/lib/billing/intervalo-ui';
import { CONDICIONES_OFERTA, eurosConOferta, OFERTA_FIN_DE_ANO } from '@/lib/billing/oferta-fin-de-ano';
import { LIMITE_RESERVAS_MES } from '@/lib/billing/plan-gratis';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { SOPORTE_WHATSAPP } from '@/lib/soporte';
import { cn } from '@/lib/utils';

const PARA: Record<Plan, string> = {
  BASE: `Cuando pases de ${LIMITE_RESERVAS_MES} reservas al mes`,
  ESTUDIO: 'Con equipo y el horario lleno',
  CADENA: 'Para varios centros',
};

/** Lo que trae cada uno, contado desde el anterior. Sale de lo que el servidor deja hacer (catalogo-planes.ts). */
const TRAE: Record<Plan, readonly string[]> = {
  BASE: [
    'Sin tope de reservas ni de clientes',
    'Reservas, cobros y app para tus clientes',
    `${PLAN_ENTITLEMENTS.BASE.consultasAsistenteMes} preguntas al mes a Tentare`,
    'Oportunidades y Autopilot, sustituciones automáticas y redacción con IA: aparte',
  ],
  ESTUDIO: ['Todo lo de Founding Studio', ...novedadesFrenteAlAnterior('ESTUDIO', 'BASE', [FILA_TOPE_ALUMNAS], true)],
  CADENA: ['Todo lo de Estudio', ...novedadesFrenteAlAnterior('CADENA', 'ESTUDIO', [FILA_TOPE_ALUMNAS], true)],
};

export interface OpcionesCambio {
  /** `null`: el servidor no ofrece el pago anual. */
  intervalo: IntervaloUi | null;
  onIntervalo: (i: IntervaloUi) => void;
  conOferta: boolean;
  /** Una sede de una cadena solo se contrata con Cadena, y esa sí se paga aquí. */
  soloCadena: boolean;
  /** Lo que se cancela al activar Cadena: se dice antes de su botón de pagar. */
  avisoCadena: ReactNode;
  /** El plan que se está llevando a Stripe. */
  yendo: Plan | null;
  bloqueado: boolean;
  /** No se pudo abrir el pago de ese plan. Se dice debajo de su botón, que es donde se está mirando. */
  fallo: { plan: Plan; motivo: string } | null;
  onElegir: (p: Plan) => void;
}

function TarjetaPlan({ plan, o }: { plan: Plan; o: OpcionesCambio }) {
  const cada = o.intervalo ?? 'mensual';
  const importe = importeDe(PLAN_INFO[plan].precioMes, cada);
  const nombre = PLAN_INFO[plan].nombre;
  const hablar = plan === 'CADENA' && !o.soloCadena
    ? enlaceWhatsApp(SOPORTE_WHATSAPP, 'Hola, ya tengo mi estudio en Tentare y quiero el plan Cadena para varios centros.') : null;
  return (
    <article aria-label={nombre} className="flex flex-col rounded-2xl border border-border bg-card p-4 shadow-t-card sm:p-5">
      <h3 className="text-[18px] font-semibold leading-6 text-foreground"><NombrePlan plan={plan} /></h3>
      <p className="mt-0.5 text-[13px] text-muted-foreground">{PARA[plan]}</p>
      <p className="mt-2.5 flex items-baseline gap-1.5 text-[22px] font-semibold leading-7 tabular-nums text-foreground">
        {o.conOferta && !hablar && <s className="font-normal text-muted-foreground"><span className="sr-only">Antes </span>{euros(importe)} €</s>}
        <span>{(o.conOferta && !hablar ? eurosConOferta : euros)(importe)} €<span className="text-[13px] font-normal text-muted-foreground">/{cada === 'anual' ? 'año' : 'mes'} · IVA incluido</span></span>
      </p>
      {plan === 'CADENA' && !hablar && <div className="mt-3 empty:hidden">{o.avisoCadena}</div>}
      {hablar ? (
        <a href={hablar} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ size: 'lg' }), 'mt-3.5 w-full')}>Escribir por WhatsApp</a>
      ) : (
        <Button size="lg" className="mt-3.5 w-full" disabled={o.bloqueado} onClick={() => o.onElegir(plan)}>
          {o.yendo === plan ? <><Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />Abriendo el pago…</> : `Pasarme a ${nombre}`}
        </Button>
      )}
      {o.fallo?.plan === plan && <p role="alert" className="mt-2.5 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">{o.fallo.motivo}</p>}
      <ul className="mt-2.5 divide-y divide-border text-[14px] leading-5 text-foreground">
        {TRAE[plan].map((t) => <li key={t} className="py-2.5 text-pretty">{t}</li>)}
      </ul>
    </article>
  );
}

/** Enteras y ANTES de los botones de pagar. */
function Condiciones({ o }: { o: OpcionesCambio }) {
  if (!o.conOferta) return null;
  return (
    <p data-oferta-fin-de-ano className="text-[12.5px] leading-relaxed text-muted-foreground text-pretty">
      <strong className="font-semibold text-foreground">{OFERTA_FIN_DE_ANO.nombre}: {OFERTA_FIN_DE_ANO.porcentaje} % de por vida.</strong> {CONDICIONES_OFERTA}
    </p>
  );
}

/** `directo`: el plan que ya se sabe (lo eligió en la web, o ha pasado el tope). Va a la vista, y los demás, en la hoja. */
export function CambiarPlan({ directo, ...o }: OpcionesCambio & { directo: Plan | null }) {
  const [abierta, setAbierta] = useState(false);
  const [comparando, setComparando] = useState(false);
  const planes: readonly Plan[] = o.soloCadena ? ['CADENA'] : PLANES;
  const intervalo = o.intervalo && <SelectorIntervalo valor={o.intervalo} onCambio={o.onIntervalo} className="self-center" />;
  return (
    <>
      {directo && (
        <div className="flex max-w-md flex-col gap-3">
          {intervalo}
          <Condiciones o={o} />
          <TarjetaPlan plan={directo} o={o} />
        </div>
      )}
      {!(directo && planes.length === 1) && (
        <Button variant={directo ? 'outline' : 'default'} size="lg" className={directo ? 'mt-3' : undefined} onClick={() => { setComparando(false); setAbierta(true); }}>
          {directo ? 'Ver otros planes' : 'Cambiar plan'}
        </Button>
      )}
      <Dialog open={abierta} onOpenChange={setAbierta}>
        <DialogContent showCloseButton={false} className="hoja-planes flex max-w-none flex-col gap-0 overflow-hidden p-0 max-sm:w-full max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:h-[92dvh] max-sm:max-h-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-t-[26px] max-sm:rounded-b-none sm:max-h-[88vh] sm:w-[calc(100%-3rem)] sm:max-w-5xl sm:rounded-2xl">
          <header className="grid shrink-0 grid-cols-[44px_1fr_44px] items-center px-3 py-2.5 sm:px-4 sm:py-3">
            {comparando
              ? <Button variant="ghost" className="size-11" aria-label="Volver a los planes" onClick={() => setComparando(false)}><ArrowLeft className="size-5" /></Button>
              : <DialogClose render={<Button variant="ghost" className="size-11" aria-label="Cerrar" />}><XIcon className="size-5" /></DialogClose>}
            <DialogTitle className="text-center text-[16px] leading-6 font-semibold">{comparando ? 'Comparar planes' : 'Cambia de plan'}</DialogTitle>
          </header>
          <div key={String(comparando)} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-[max(20px,env(safe-area-inset-bottom))] sm:px-5">
            {comparando ? <ComparativaPlanes todoAbierto foundingGratis /> : (
              <div className="flex flex-col gap-3">
                {intervalo}
                <Condiciones o={o} />
                <div className={cn('grid gap-3', planes.length > 1 && 'lg:grid-cols-3')}>{planes.map((p) => <TarjetaPlan key={p} plan={p} o={o} />)}</div>
                <p className="text-center text-[12.5px] text-muted-foreground">Sin permanencia: cancelas cuando quieras desde «Plan de Tentare». Tus datos y tu app siguen igual.</p>
                <Button variant="outline" size="lg" className="self-center" onClick={() => setComparando(true)}>Comparar planes</Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
