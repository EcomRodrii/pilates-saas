'use client';

// Lo que casi siempre se viene a hacer: llevarse el código. Sin recorrer el asistente. No genera nada propio: usa el
// mismo estado, el mismo código y el mismo registro de copia que el constructor.

import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { cn, copiarAlPortapapeles } from '@/lib/utils';
import { codigoPorId, faltaParaGenerar, firmaCodigo, generarCodigo, urlPagina } from '@/lib/widgets/integracion';
import { pasosEnTuWeb, usaBotonPropio, type PlataformaWeb } from '@/lib/widgets/recetas';
import type { ConstructorWidgets } from './usar-constructor';

const BLOQUES = [['horario', 'Calendario'], ['planes', 'Precios'], ['bonos', 'Bonos'], ['prueba', 'Clase de prueba']] as const;

const DONDE: readonly (readonly [PlataformaWeb, string])[] = [['wordpress', 'WordPress'], ['wix', 'Wix'], ['squarespace', 'Squarespace'], ['webflow', 'Webflow'], ['otra', 'Otra web']];

export function CopiarRapido({ s }: { s: ConstructorWidgets }) {
  const [copiado, setCopiado] = useState<string | null>(null);
  const [fallo, setFallo] = useState(false);
  const elegido = BLOQUES.find(([id]) => id === s.w.id);
  const porCrear = s.puedeCrearCodigo(s.w.id);
  // Igual que el asistente: mientras llega su código por id no se deja copiar el de antes.
  const creando = s.creando === s.w.id || (s.rol === 'PROPIETARIO' && s.publicacion.estado === 'cargando');
  const falta = elegido ? faltaParaGenerar(s.entrada, s.metodo, { dominiosAutorizados: s.dominiosAutorizados }) : null;
  const codigo = elegido ? generarCodigo(s.entrada, s.metodo, 'html').codigo : '';
  const firma = elegido ? firmaCodigo(s.entrada, s.metodo) : '';
  // La misma regla que «Ponlo en tu web»: con el botón de su propia web se pega solo el enlace.
  const esEnlace = s.metodo === 'enlace' || (s.metodo === 'boton' && usaBotonPropio(s.plataforma));
  const copiable = elegido ? (esEnlace ? urlPagina(s.entrada) : codigo) : '';
  const que = esEnlace ? 'enlace' : 'código';
  const seActualiza = esEnlace || codigoPorId(s.entrada);

  async function copiar(texto: string, marca: string) {
    const ok = await copiarAlPortapapeles(texto);
    setFallo(!ok);
    setCopiado(ok ? marca : null);
    if (ok && marca === firma) s.registrarCopia(firma);
  }

  return (
    <section aria-labelledby="copiar-rapido" className="mb-5 rounded-xl border border-border bg-muted/40 p-4">
      <h2 id="copiar-rapido" className="text-[15px] font-semibold text-foreground">Pon tus reservas en tu web</h2>
      <div role="group" aria-label="Qué quieres poner" className="mt-3 flex flex-wrap gap-2">
        {BLOQUES.map(([id, nombre]) => (
          <button key={id} type="button" aria-pressed={s.w.id === id} onClick={() => { setFallo(false); s.setActivoId(id); }}
            className={cn('min-h-11 rounded-lg border px-3 text-[13px] font-medium', s.w.id === id ? 'border-foreground bg-foreground !text-background' : 'border-border bg-background text-foreground')}>
            {nombre}
          </button>
        ))}
      </div>
      {elegido && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" disabled={creando || (!porCrear && !!falta)} onClick={() => { if (porCrear) s.prepararCodigo(s.w.id); else void copiar(copiable, firma); }}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-foreground px-4 text-[14px] font-semibold !text-background disabled:opacity-40">
              {copiado === firma ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              {creando ? 'Preparando…' : porCrear ? `Preparar ${que} de ${elegido[1]}` : copiado === firma ? `${esEnlace ? 'Enlace' : 'Código'} copiado` : `Copiar ${que} de ${elegido[1]}`}
            </button>
            {!esEnlace && (
              <button type="button" onClick={() => void copiar(urlPagina(s.entrada), `enlace:${s.w.id}`)} className="min-h-11 rounded-lg border border-border bg-background px-3 text-[13px] font-medium text-foreground">
                {copiado === `enlace:${s.w.id}` ? 'Enlace copiado' : 'Copiar solo el enlace'}
              </button>
            )}
            <a href={urlPagina(s.entrada)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 px-1 text-[13px] font-medium text-foreground underline underline-offset-2">
              Abrirlo<ExternalLink size={13} aria-hidden />
            </a>
          </div>
          <p role="status" className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">
            {fallo ? 'Tu navegador no ha dejado copiar. Selecciona el texto de abajo y cópialo a mano.'
              : falta && !porCrear ? falta
              : seActualiza ? 'Pégalo en tu web una vez: después se actualiza solo.'
              : 'Pégalo en tu web. Si cambias algo aquí, tendrás que volver a copiarlo.'}
          </p>
          {fallo && <textarea readOnly rows={3} aria-label="Texto para copiar a mano" value={copiable} onFocus={(e) => e.currentTarget.select()} className="mt-2 w-full rounded-lg border border-border bg-background p-2 font-mono text-[11.5px] text-foreground" />}
          {s.avisos.map((a) => <p key={a.texto} role="note" className="mt-2 text-[12.5px] leading-relaxed text-foreground">{a.texto} {a.enlace}</p>)}
          {s.rol === 'PROPIETARIO' && (
            <div role="group" aria-label="Con qué está hecha tu web" className="mt-3 flex gap-1 overflow-x-auto border-t border-border pt-3">
              {DONDE.map(([id, nombre]) => (
                // Se guarda como su respuesta de siempre: así el código y los pasos salen de la misma plataforma.
                <button key={id} type="button" aria-pressed={s.plataforma === id} onClick={() => { setCopiado(null); s.guardarWeb({ ...s.web, plataforma: id }); }}
                  className={cn('h-9 shrink-0 rounded-lg px-3 text-[12.5px] font-medium', s.plataforma === id ? 'bg-background text-foreground ring-1 ring-border' : 'text-muted-foreground')}>
                  {nombre}
                </button>
              ))}
            </div>
          )}
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-foreground">
            {pasosEnTuWeb(s.plataforma, s.metodo).map(paso => <li key={paso}>{paso}</li>)}
          </ol>
        </>
      )}
    </section>
  );
}
