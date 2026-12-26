'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, BadgeCheck } from 'lucide-react';
import { PLANES, PLAN_INFO, type Plan } from '@/lib/billing/entitlements';
import { novedadesFrenteAlAnterior, resumenCorto } from '@/lib/billing/catalogo-planes';
import { euros, importeDe, textoAhorro, type IntervaloUi } from '@/lib/billing/intervalo-ui';
import { CTA_ALTA, FRASE_FOUNDING, SI_PASAS_CON_COMPLEMENTOS, TOPE_GRATIS } from '@/lib/landing/founding-gratis';
import { NombrePlan } from '@/components/planes/nombre-plan';
import { SelectorIntervalo } from '@/components/planes/selector-intervalo';
import { rutaAlta } from '@/lib/alta/intencion-plan';

// Las tres tarjetas de /precios, con el dibujo de los planes de la home (`lf-plan`), y el selector Mensual / Anual. Es cliente solo
// por el selector: los precios, lo que añade cada plan y el ahorro salen de las
// mismas fuentes que lo que el producto cobra (entitlements y catálogo), nunca
// escritos aquí. El selector SOLO se pinta si el pago anual está disponible de
// verdad (los tres Price anuales en Stripe): ofrecer un precio que luego no se
// puede contratar sería peor que no ofrecerlo.

const RESUMEN: Record<Plan, { gancho: string; para: string; cta: string }> = {
  BASE: { gancho: 'Para empezar', para: 'Para estudios pequeños que quieren tener todo organizado.', cta: CTA_ALTA },
  ESTUDIO: { gancho: 'Recomendado', para: 'Para llenar tus clases con menos trabajo.', cta: 'Elegir Estudio' },
  CADENA: { gancho: 'Varias sedes', para: 'Para negocios con varios centros que necesitan control centralizado.', cta: 'Hablar con nosotros' },
};

// Lo que cada plan añade, DERIVADO del catálogo (que a su vez sale de
// PLAN_ENTITLEMENTS): nada escrito a mano que pueda prometer lo que el
// servidor no deja hacer. Base enseña lo esencial; Estudio y Cadena, solo lo
// que suman frente al plan de al lado.
/** Lo más vendible primero: las filas del catálogo salen en su orden de categorías, no en el de venta. */
function ordenar(items: string[], prioridad: RegExp[]): string[] {
  const peso = (t: string) => { const i = prioridad.findIndex((r) => r.test(t)); return i === -1 ? prioridad.length : i; };
  return [...items].sort((a, b) => peso(a) - peso(b));
}

const INCLUYE: Record<Plan, { intro: string | null; items: string[] }> = {
  BASE: {
    intro: null,
    items: [...resumenCorto('BASE', null), 'Sustituciones con tu visto bueno'],
  },
  ESTUDIO: { intro: `Todo lo de ${PLAN_INFO.BASE.nombre}, y además:`, items: ordenar(novedadesFrenteAlAnterior('ESTUDIO', 'BASE', [], true), [/Sustituciones/, /llenar/, /deja de venir/, /vuelva/, /IA/, /Asistente/]) },
  CADENA: { intro: `Todo lo de ${PLAN_INFO.ESTUDIO.nombre}, y además:`, items: ordenar(novedadesFrenteAlAnterior('CADENA', 'ESTUDIO', [], true), [/Varias sedes/, /suscripción/, /Menú/, /instructora/, /Asistente/]) },
};


export function TarjetasPrecios({ anualDisponible }: { anualDisponible: boolean }) {
  const [elegido, setElegido] = useState<IntervaloUi>('mensual');
  const intervalo: IntervaloUi = anualDisponible ? elegido : 'mensual';
  const anual = intervalo === 'anual';
  return (
    <>
      {anualDisponible && (
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <SelectorIntervalo valor={elegido} onCambio={setElegido} etiquetaAnual="Anual · 2 meses gratis" />
        </div>
      )}
      <div className="lf-planes pre-grid">
        {PLANES.map((p) => {
          const destacado = p === 'ESTUDIO';
          const inc = INCLUYE[p];
          return (
            <article key={p} className={destacado ? 'lf-plan lf-plan--destacado' : 'lf-plan'}>
              {destacado && <p className="lf-plan-cinta">{RESUMEN[p].gancho}</p>}
              <div className="lf-plan-cuerpo">
                <h3>{p === 'BASE' ? <NombrePlan plan={p} tamano={26} /> : PLAN_INFO[p].nombre}</h3>
                {/* Para quién es: lo primero que se lee. */}
                <p>{RESUMEN[p].para}</p>
                <p className="lf-plan-precio">
                  <b>{p === 'BASE' ? 'Gratis' : `${euros(importeDe(PLAN_INFO[p].precioMes, intervalo))} €`}</b>
                  {p !== 'BASE' && <span>/ {anual ? 'año' : 'mes'}</span>}
                </p>
                {/* «IVA incluido» pegado a la cifra, no en una nota al pie de la
                    página: el precio de un SaaS español se lee para compararlo
                    con otro, y "29 €" sin decir nada admite dos lecturas que se
                    llevan un 21%. Misma frase que ya se ve en /suscripcion, que
                    la pidió una clienta con estas palabras (P2-20). */}
                {p === 'BASE' ? (
                  <>
                    {/* Lo gratis tiene un límite de cobros; pasado, el mismo plan a su precio. */}
                    <p className="pre-condicion">{TOPE_GRATIS} · {SI_PASAS_CON_COMPLEMENTOS}</p>
                    {anual && (
                      <p className="pre-condicion">
                        <b>Pagando el año: {euros(importeDe(PLAN_INFO.BASE.precioMes, 'anual'))} € en vez de {euros(PLAN_INFO.BASE.precioMes * 12)} €. {textoAhorro(PLAN_INFO.BASE.precioMes)}.</b>
                      </p>
                    )}
                    {/* La frase del fundador, junto a Founding Studio. En la
                        cursiva de su nombre (NombrePlan): es una promesa, no un dato. */}
                    <p className="nombre-plan-founding pre-frase">{FRASE_FOUNDING}</p>
                  </>
                ) : (
                  <>
                    <p className="pre-condicion">{anual ? `Facturado ${euros(importeDe(PLAN_INFO[p].precioMes, 'anual'))} € al año · IVA incluido` : 'IVA incluido'}</p>
                    {anual && <p className="pre-condicion"><b>{textoAhorro(PLAN_INFO[p].precioMes)} · 2 meses gratis</b></p>}
                  </>
                )}
                <Link
                  href={p === 'CADENA' ? 'mailto:soporte@tentare.app?subject=Plan%20Cadena' : rutaAlta(p, intervalo)}
                  className={destacado ? 'lf-plan-boton lf-plan-boton--verde' : 'lf-plan-boton'}
                >
                  {RESUMEN[p].cta} <ArrowUpRight size={17} strokeWidth={1.8} aria-hidden="true" />
                </Link>
                <p className="pre-pie">Sin permanencia · Cancela cuando quieras</p>
                {anual && p === 'BASE' && <p className="pre-pie">Empiezas gratis; el pago anual lo eliges al contratar.</p>}
              </div>
              {inc.intro && <p className="pre-suma">{inc.intro}</p>}
              <ul className="lf-plan-lista">
                {inc.items.map((t) => (
                  <li key={t}>
                    {destacado ? <BadgeCheck size={18} fill="currentColor" stroke="#fff" aria-hidden="true" /> : <BadgeCheck size={18} strokeWidth={1.4} aria-hidden="true" />}
                    {t}
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
      <p className="pre-seguro">Pagos seguros con Stripe · Configuración guiada · Precios con IVA incluido</p>
    </>
  );
}
