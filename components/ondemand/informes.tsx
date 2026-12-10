'use client';

import { useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import { authHeader } from '@/lib/api-client';
import { miniaturaYouTube } from '@/lib/ondemand/etiquetas';
import type { Informe } from '@/lib/ondemand/informes';
import { Etiqueta, Tarjeta, botonSuave } from './piezas';

export async function pedirInforme(dias: number): Promise<Informe | null> {
  try {
    const r = await fetch(`/api/ondemand/informes?dias=${dias}`, { headers: await authHeader() });
    const d = r.ok ? await r.json() : null;
    return d?.totales ? (d as Informe) : null;
  } catch { return null; }
}

const numero = (n: number) => n.toLocaleString('es-ES');
const fecha = (dia: string) => new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
// Un nombre que empiece por = + - @ lo ejecutaría Excel como fórmula.
const celda = (v: string | number) => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;

function exportar(i: Informe) {
  const filas = [['Cliente', 'Minutos', 'Vídeos vistos', 'Me gusta', 'Accede con', 'Última vez'],
    ...i.clientas.map((c) => [c.nombre, c.minutos, c.videos, c.meGusta, c.accede ?? 'Sin plan activo', c.ultimaVez])];
  const url = URL.createObjectURL(new Blob(['﻿' + filas.map((f) => f.map(celda).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'informe-on-demand.csv' });
  a.click();
  URL.revokeObjectURL(url);
}

function Cifra({ titulo, valor, antes }: { titulo: string; valor: number; antes?: number }) {
  const cambio = antes ? Math.round(((valor - antes) / antes) * 100) : null;
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <p className="text-sm font-medium">{titulo}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{numero(valor)}
        {cambio !== null && cambio !== 0 && <span className={`ml-2 text-xs font-medium ${cambio > 0 ? 'text-success' : 'text-muted-foreground'}`}>{cambio > 0 ? '↑' : '↓'} {Math.abs(cambio)} %</span>}
      </p>
    </div>
  );
}

export function InformesOnDemand() {
  const [dias, setDias] = useState(30);
  const [estado, setEstado] = useState<{ dias: number; informe: Informe | null } | null>(null);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vivo = true;
    void pedirInforme(dias).then((informe) => { if (vivo) setEstado({ dias, informe }); });
    return () => { vivo = false; };
  }, [dias, intento]);

  const cargando = !estado || estado.dias !== dias;
  const i = estado?.informe ?? null;
  const max = Math.max(1, ...(i?.dias.map((d) => d.minutos) ?? []));
  const puntos = i?.dias.map((d, n) => `${(n / Math.max(1, i.dias.length - 1)) * 1000},${105 - (d.minutos / max) * 95}`).join(' ');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex-1 text-xl font-semibold">Informes On Demand</h1>
        <select aria-label="Periodo" value={dias} onChange={(e) => setDias(Number(e.target.value))} className="rounded-lg bg-muted px-3 py-2 text-sm font-medium">
          <option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option><option value={90}>Últimos 90 días</option>
        </select>
        <button type="button" disabled={!i?.clientas.length} onClick={() => i && exportar(i)} className={botonSuave}>Exportar</button>
      </div>
      {cargando ? <p className="text-sm text-muted-foreground">Cargando…</p> : !i ? (
        <p role="alert" className="text-sm text-destructive">No se ha podido cargar el informe. <button type="button" className="underline" onClick={() => { setEstado(null); setIntento(intento + 1); }}>Reintentar</button></p>
      ) : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Cifra titulo="Minutos vistos" valor={i.totales.minutos} antes={i.anterior.minutos} />
          <Cifra titulo="Reproducciones" valor={i.totales.reproducciones} antes={i.anterior.reproducciones} />
          <Cifra titulo="Clientes que han visto" valor={i.totales.clientas} antes={i.anterior.clientas} />
          <Cifra titulo="Me gusta" valor={i.totales.meGusta} />
        </div>
        <Tarjeta titulo="Minutos vistos por día">
          <svg viewBox="0 0 1000 110" preserveAspectRatio="none" className="h-28 w-full" role="img" aria-label={`Minutos vistos por día, máximo ${max}`}>
            <polyline points={puntos} fill="none" stroke="var(--info)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="flex justify-between text-xs text-muted-foreground"><span>{fecha(i.dias[0].dia)}</span><span>{fecha(i.dias[i.dias.length - 1].dia)}</span></div>
        </Tarjeta>
        <Tarjeta titulo="Quién ve más" sinRelleno>
          {i.clientas.length === 0 ? <p className="px-4 pb-4 text-sm text-muted-foreground">Nadie ha visto nada en este periodo. Los minutos se cuentan desde que se activó este informe.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>{['Cliente', 'Minutos', 'Vídeos vistos', 'Me gusta', 'Accede con', 'Última vez'].map((t) => <th key={t} className="px-4 py-2 font-medium">{t}</th>)}</tr></thead>
              <tbody className="divide-y divide-border">{i.clientas.map((c) => (
                <tr key={c.id}><td className="px-4 py-2.5 font-medium">{c.nombre}</td><td className="px-4 py-2.5 tabular-nums">{numero(c.minutos)} min</td><td className="px-4 py-2.5">{c.videos}</td><td className="px-4 py-2.5">{c.meGusta}</td>
                  <td className="px-4 py-2.5">{c.accede ? <Etiqueta tono="verde">{c.accede}</Etiqueta> : <Etiqueta>Sin plan activo</Etiqueta>}</td><td className="px-4 py-2.5">{fecha(c.ultimaVez)}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Tarjeta>
        <Tarjeta titulo="Vídeos más vistos" sinRelleno>
          <ul className="divide-y divide-border">{i.videos.slice(0, 20).map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {v.youtubeId && <img src={miniaturaYouTube(v.youtubeId)} alt="" className="h-8 w-12 rounded object-cover" />}
              <span className="min-w-0 flex-1 truncate font-medium">{v.titulo}</span>
              <span className="tabular-nums">{numero(v.minutos)} min</span>
              <span className="text-muted-foreground">{v.reproducciones} reproducciones</span>
              <span className="text-muted-foreground">{v.terminan} % lo termina</span>
              <span className="flex items-center gap-1"><Heart className="size-3.5" aria-hidden />{v.meGusta}</span>
            </li>
          ))}</ul>
        </Tarjeta>
      </>}
    </div>
  );
}
