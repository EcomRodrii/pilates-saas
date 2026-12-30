'use client';

// La ficha del cliente en el teléfono (piloto). Solo coloca: los datos, los permisos, las acciones y los diálogos son los
// de `FichaClienta`, que llega aquí con cada cosa ya filtrada por rol. Sin reglas propias.
// Orden: quién es → lo que toca hacer ahora → cómo está → bono o cuota → próximas clases → el resto, en secciones.

import { Fragment, useState, type ReactNode } from 'react';
import { ChevronRight, Ellipsis, type LucideIcon } from 'lucide-react';
import type { AlertaCabecera, CeldaCabecera } from '@/components/clientas/ficha/piezas-ficha';
import { Boton, BotonCabecera, Cabecera, Cifra, Cifras, HojaAcciones, Renglon, Seccion, Tarjeta } from '@/components/movil/piezas';
import type { AccionMenu } from '@/components/ui/menu-acciones';

export interface GrupoAcciones { titulo: string; acciones: AccionMenu[] }
export interface SeccionFicha { id: string; icono: LucideIcon; nombre: string; detalle?: string | null; alAbrir: () => void }
export interface ContactoFicha { nombre: string; icono: LucideIcon; href?: string | null; alPulsar?: () => void; externo?: boolean }

/** Arriba: atrás y, si hay algo más que hacer, «Más» (una hoja por grupos). Sirve también dentro de una sección. */
export function BarraFichaMovil({ titulo, sub, volver, grupos = [] }: { titulo: string; sub?: string; volver: (e: React.MouseEvent) => void; grupos?: GrupoAcciones[] }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <div className="mv">
      <Cabecera titulo={titulo} sub={sub} atras={volver}>
        {grupos.length > 0 && <BotonCabecera etiqueta="Más acciones" Icono={Ellipsis} aria-haspopup="dialog" onClick={() => setAbierta(true)} />}
      </Cabecera>
      <HojaAcciones
        abierta={abierta} titulo={titulo} alCerrar={() => setAbierta(false)}
        acciones={grupos.flatMap(g => g.acciones.map((a, i) => ({ texto: a.texto, icono: a.icono as LucideIcon, peligro: a.peligro, alElegir: a.onClick, grupo: i === 0 ? g.titulo : undefined })))}
      />
    </div>
  );
}

export function FichaMovil({ avatar, pastillas, contactoLinea, principal, contactos, avisos, alertas, resumen, plan, gestionar, avisosPlan, proximas, secciones, datos, seguimiento }: {
  avatar: ReactNode;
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
  return (
    <div className="mv" data-testid="ficha-movil">
      <div className="mv-persona">
        {avatar}
        <div className="mv-pastillas">{pastillas}</div>
        {contactoLinea && <p>{contactoLinea}</p>}
      </div>

      {(principal || contactos.length > 0) && (
        <div data-testid="acciones-ficha-movil">
          {principal && <Boton tono="negro" onClick={principal.alPulsar}><principal.icono size={18} aria-hidden />{principal.texto}</Boton>}
          {contactos.length > 0 && (
            <div className="mv-contactos">
              {contactos.map(c => {
                const dentro = <><c.icono size={21} aria-hidden />{c.nombre}</>;
                return c.href
                  ? <a key={c.nombre} href={c.href} target={c.externo ? '_blank' : undefined} rel={c.externo ? 'noopener noreferrer' : undefined} onClick={c.alPulsar}>{dentro}</a>
                  : <button key={c.nombre} type="button" onClick={c.alPulsar}>{dentro}</button>;
              })}
            </div>
          )}
        </div>
      )}

      {avisos && <div className="mv-hueco">{avisos}</div>}

      {alertas.length > 0 && (
        <Tarjeta rayas>
          {alertas.map((a, i) => <Renglon key={i} Icono={a.icono} texto={a.tono === 'problema' ? <span className="mv-mal">{a.texto}</span> : a.texto} alPulsar={a.onClick} />)}
        </Tarjeta>
      )}

      <div data-testid="resumen-ficha-movil">
        <Cifras>
          {resumen.map(c => <Cifra key={c.etiqueta} que={c.etiqueta} cuanto={<span className="mv-cifra-texto">{c.valor}</span>} variacion={c.detalle} mal={c.tono === 'problema'} neutra={!c.tono} alPulsar={c.onClick} />)}
        </Cifras>
      </div>

      <section aria-label="Bono o cuota" id="plan" data-tour="ficha-plan">
        <Seccion titulo="Bono o cuota" />
          <Tarjeta>
            <div className="mv-plan">
              {plan ? <><b>{plan.nombre}</b>{plan.lineas.map((l, i) => <div key={i}>{l}</div>)}</> : <div>Sin bono ni cuota.</div>}
              {avisosPlan}
            </div>
            {gestionar && <Renglon texto="Gestionar bono o cuota" href={gestionar} />}
          </Tarjeta>
      </section>

      <section aria-label="Próximas clases">
        <Seccion titulo="Próximas clases" />
          <Tarjeta rayas>
            {proximas.length === 0 && <Renglon texto="Ninguna reservada" valor="Ver calendario" href="/calendario" />}
            {proximas.map(p => (
              <Fragment key={p.id}>
                <div>
                  <Renglon texto={p.clase} nota={`${p.cuando}${p.enEspera ? ' · en lista de espera' : ''}`} />
                  {p.extra && <div className="mv-encima mv-dentro">{p.extra}</div>}
                </div>
              </Fragment>
            ))}
          </Tarjeta>
      </section>

      {seguimiento && <div className="mv-hueco">{seguimiento}</div>}

      <nav aria-label="Secciones de la ficha">
        <Tarjeta>
          {secciones.map(s => <Renglon key={s.id} Icono={s.icono} texto={s.nombre} nota={s.detalle ?? undefined} alPulsar={s.alAbrir} />)}
        </Tarjeta>
      </nav>

      <details className="mv-desplegable">
        <summary>Contacto, etiquetas y notas<ChevronRight size={18} aria-hidden /></summary>
        {datos}
      </details>
    </div>
  );
}
