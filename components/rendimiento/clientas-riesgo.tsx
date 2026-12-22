'use client';

// Clientes que han dejado de venir o vienen mucho menos (lib/crecimiento/clientas-riesgo.ts):
// la tarjeta corta del Resumen y la tabla de Oportunidades. Escribir pasa por la propuesta
// que ya ha preparado el motor, si la hay; si no, por el WhatsApp del propio estudio.
import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, MessageCircle } from 'lucide-react';
import { useCoincideMedio } from '@/lib/hooks/use-coincide-medio';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { useStudio } from '@/lib/studio-context';
import type { ClientaEnRiesgo, NoEscribir } from '@/lib/crecimiento/clientas-riesgo-servidor';
import { BOTON_FILA, CABECERA_TABLA, CELDA, Iniciales, Insignia, diaCorto } from './piezas';
import { hoyEnEstudio } from '@/lib/utils';

const POR_QUE_NO: Record<NoEscribir, string> = {
  'no-contactar': 'Pidió que no se le escriba',
  'no-quiere-seguir': 'Dijo que no quiere seguir',
};

export function NivelRiesgo({ nivel }: { nivel: ClientaEnRiesgo['riesgo']['nivel'] }) {
  return nivel === 'ALTO' ? <Insignia tono="peligro">Alto</Insignia> : <Insignia tono="aviso">Medio</Insignia>;
}

function Accion({ c, onVerPropuesta }: { c: ClientaEnRiesgo; onVerPropuesta: (id: string) => void }) {
  const { socios } = useStudio();
  if (c.noEscribir) return <span className="text-[12.5px] text-muted-foreground">{POR_QUE_NO[c.noEscribir]}</span>;
  if (c.propuestaId) {
    const id = c.propuestaId;
    return <button type="button" className={BOTON_FILA} onClick={() => onVerPropuesta(id)} aria-label={`Escribirle a ${c.nombre}: ver el mensaje preparado`}>Escribirle</button>;
  }
  const enlace = enlaceWhatsApp(socios.find(s => s.id === c.socioId)?.telefono, '');
  if (enlace) {
    return (
      <a href={enlace} target="_blank" rel="noopener noreferrer" className={BOTON_FILA} aria-label={`Escribirle a ${c.nombre} por WhatsApp`}>
        <MessageCircle size={14} aria-hidden /> Escribirle
      </a>
    );
  }
  return <Link href={`/clientas/${c.socioId}`} className={BOTON_FILA} aria-label={`Ver la ficha de ${c.nombre}`}>Ver ficha</Link>;
}

function UltimaVez({ c }: { c: ClientaEnRiesgo }) {
  const d = c.riesgo.diasSinVenir;
  if (d === null) return <>Sin clases aún</>;
  if (d === 0) return <>Hoy</>;
  return <>Hace {d} {d === 1 ? 'día' : 'días'}</>;
}

function UltimoContacto({ cuando }: { cuando: string }) {
  return <>Último contacto apuntado en su ficha: {diaCorto(hoyEnEstudio(new Date(cuando)))}</>;
}

export function ListaRiesgoCorta({ clientas, onVerPropuesta, entera }: { clientas: readonly ClientaEnRiesgo[]; /** Todos los porqués, no solo el primero. */ entera?: boolean; onVerPropuesta: (id: string) => void }) {
  return (
    <ul className="divide-y divide-border">
      {clientas.map(c => (
        <li key={c.socioId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
          <Iniciales nombre={c.nombre} />
          <div className="min-w-0 flex-1 basis-40">
            <Link href={`/clientas/${c.socioId}`} className="text-[13.5px] font-semibold text-foreground underline-offset-2 hover:underline">{c.nombre}</Link>
            {(entera ? c.riesgo.porQue : c.riesgo.porQue.slice(0, 1)).map(p => <p key={p} className="text-[12.5px] text-muted-foreground">{p}</p>)}
            {entera && c.ultimoContacto && <p className="text-[12.5px] text-muted-foreground"><UltimoContacto cuando={c.ultimoContacto} /></p>}
          </div>
          <NivelRiesgo nivel={c.riesgo.nivel} />
          <Accion c={c} onVerPropuesta={onVerPropuesta} />
        </li>
      ))}
    </ul>
  );
}

export function TablaRiesgo({ clientas, onVerPropuesta }: { clientas: readonly ClientaEnRiesgo[]; onVerPropuesta: (id: string) => void }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  // En el móvil, «Escribirle» quedaría fuera de la vista: la misma información, en lista.
  const movil = useCoincideMedio('(max-width: 639px)');
  if (movil) return <div className="border-t border-border px-4 py-3"><ListaRiesgoCorta clientas={clientas} onVerPropuesta={onVerPropuesta} entera /></div>;
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[680px] text-[13px]">
        <thead>
          <tr className={CABECERA_TABLA}>
            <th scope="col" className={CELDA}>Cliente</th>
            <th scope="col" className={CELDA}>Última clase</th>
            <th scope="col" className={CELDA}>Riesgo</th>
            <th scope="col" className={CELDA}><span className="sr-only">Qué hacer</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {clientas.map(c => {
            const ver = abierta === c.socioId;
            return (
              <tr key={c.socioId} className="align-top">
                <th scope="row" className={`${CELDA} max-w-[22rem] text-left font-normal`}>
                  <span className="flex items-start gap-3">
                    <Iniciales nombre={c.nombre} />
                    <span className="min-w-0">
                      <Link href={`/clientas/${c.socioId}`} className="font-semibold text-foreground underline-offset-2 hover:underline">{c.nombre}</Link>
                      <button
                        type="button"
                        aria-expanded={ver}
                        aria-label={`¿Por qué está ${c.nombre} en riesgo?`}
                        onClick={() => setAbierta(ver ? null : c.socioId)}
                        className="zona-tactil flex items-center gap-1 rounded text-[12.5px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        ¿Por qué? <ChevronDown size={12} aria-hidden className={ver ? 'rotate-180' : ''} />
                      </button>
                      {ver && (
                        <ul className="mt-1.5 flex flex-col gap-1 text-[12.5px] text-muted-foreground">
                          {c.riesgo.porQue.map(p => <li key={p}>{p}</li>)}
                          {c.ultimoContacto && <li><UltimoContacto cuando={c.ultimoContacto} /></li>}
                        </ul>
                      )}
                    </span>
                  </span>
                </th>
                <td className={`${CELDA} whitespace-nowrap text-foreground`}><UltimaVez c={c} /></td>
                <td className={CELDA}><NivelRiesgo nivel={c.riesgo.nivel} /></td>
                <td className={`${CELDA} text-right`}><Accion c={c} onVerPropuesta={onVerPropuesta} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
