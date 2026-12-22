'use client';

// «Invitar a esta clase»: a quién le encaja, qué se le enviará y el envío. El clic de «Enviar»
// es la aprobación; el servidor vuelve a comprobar a cada una (y otra vez al salir el correo).
import { useId, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { authHeader } from '@/lib/api-client';
import { useStudio } from '@/lib/studio-context';
import { mensajeParaSocia } from '@/lib/decision/mensajes-socia';
import type { ClasePorLlenar } from '@/lib/crecimiento/resumen-servidor';
import { TOPE_INVITACIONES_POR_CLASE } from '@/lib/crecimiento/llenar-clases';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { BOTON_VIVO } from '@/components/dashboard/vivo';
import { BOTON_BORDE } from '@/components/dashboard/vivo-seccion';
import { cn, cuandoEstudio } from '@/lib/utils';
import { BOTON_FILA, Iniciales, cuandoEs, useLectura } from './piezas';

interface Candidata { socioId: string; nombre: string; motivo: string; porQue?: string | null }
interface ListaDeClase {
  clase: { id: string; nombre: string; inicio: string; plazasLibres: number | null };
  invitadas: number;
  sinCerrar: string[];
  tope: number;
  invitables: Candidata[];
  fueraDelTope: Candidata[];
  noInvitables: Candidata[];
}

const n = (x: number, uno: string, varios: string) => `${x} ${x === 1 ? uno : varios}`;

export function DialogoInvitar({ clase, onCerrar, onEnviadas }: {
  clase: ClasePorLlenar | null; onCerrar: () => void; onEnviadas: (texto: string) => void;
}) {
  return (
    <Dialog open={clase !== null} onOpenChange={v => { if (!v) onCerrar(); }}>
      {clase && <Contenido key={clase.sesionId} clase={clase} onCerrar={onCerrar} onEnviadas={onEnviadas} />}
    </Dialog>
  );
}

function Contenido({ clase, onCerrar, onEnviadas }: { clase: ClasePorLlenar; onCerrar: () => void; onEnviadas: (texto: string) => void }) {
  const url = `/api/rendimiento/llenar-clases/${encodeURIComponent(clase.sesionId)}`;
  const { studio } = useStudio();
  const { datos, cargando, error, recargar } = useLectura<ListaDeClase>(url, 'clase');
  // `null`: aún no ha tocado nada y van marcadas todas las que se pueden invitar.
  const [elegidas, setElegidas] = useState<ReadonlySet<string> | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [noSalieron, setNoSalieron] = useState<{ nombre: string; porQue: string }[]>([]);
  const idLista = useId();

  const invitables = useMemo(() => datos?.invitables ?? [], [datos]);
  const opcionales = useMemo(() => [...invitables, ...(datos?.fueraDelTope ?? [])], [invitables, datos]);
  const marcadas = elegidas ?? new Set(invitables.map(c => c.socioId));
  const tope = datos?.tope ?? 0;
  const primera = opcionales.find(c => marcadas.has(c.socioId)) ?? opcionales[0];
  const mensaje = primera && datos
    ? mensajeParaSocia('INVITAR_A_CLASE', { nombre: primera.nombre, clase: datos.clase.nombre, cuando: cuandoEstudio(datos.clase.inicio) }, studio?.nombre ?? '')
    : null;

  const alternar = (id: string) => {
    const s = new Set(marcadas);
    if (s.has(id)) s.delete(id); else s.add(id);
    setElegidas(s);
  };

  async function enviar(socioIds: string[]) {
    setEnviando(true); setFallo(null); setNoSalieron([]);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ socioIds }),
      });
      const cuerpo = await res.json().catch(() => null) as { enCola?: string[]; noEnviadas?: { socioId: string; porQue: string }[]; error?: string } | null;
      if (!res.ok || !cuerpo?.enCola) {
        setFallo(cuerpo?.error ?? 'No se han podido preparar las invitaciones. Vuelve a intentarlo.');
        return;
      }
      const nombreDe = new Map([...opcionales, ...(datos?.noInvitables ?? [])].map(c => [c.socioId, c.nombre]));
      const fuera = (cuerpo.noEnviadas ?? []).map(x => ({ nombre: nombreDe.get(x.socioId) ?? 'Cliente', porQue: x.porQue }));
      if (cuerpo.enCola.length > 0) onEnviadas(`${n(cuerpo.enCola.length, 'invitación en camino', 'invitaciones en camino')}${fuera.length > 0 ? ` · ${n(fuera.length, 'no ha salido', 'no han salido')}` : ''}`);
      if (fuera.length === 0) { onCerrar(); return; }
      // Alguna no ha salido: se queda abierto y dice cuál y por qué.
      setNoSalieron(fuera); setElegidas(new Set()); recargar();
    } catch {
      setFallo('No se ha podido conectar. Comprueba tu conexión antes de volver a enviarlas: las que ya salieron no se repiten.');
    } finally {
      setEnviando(false);
    }
  }

  const demasiadas = marcadas.size > tope;
  return (
    <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
      <DialogHeader className="border-b border-border bg-muted px-5 py-4 text-left">
        <DialogTitle className="pr-8 text-[15px] font-semibold text-foreground">Invitar a {clase.nombre} · {cuandoEs(clase.inicio)}</DialogTitle>
        <DialogDescription className="text-[12.5px] text-muted-foreground">
          {n(datos?.clase.plazasLibres ?? clase.libres, 'plaza libre', 'plazas libres')}. Se les escribe por email, con un botón para reservar y el enlace para dejar de recibirlos.
        </DialogDescription>
      </DialogHeader>

      <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 p-5">
          <h3 id={idLista} className="text-[13px] font-semibold text-foreground">A quién le encaja</h3>
          {noSalieron.length > 0 && (
            <div role="alert" className="mt-3 rounded-lg border border-border bg-muted px-3 py-2 text-[12.5px] text-foreground">
              <p className="font-semibold">No han salido:</p>
              <ul>{noSalieron.map((x, i) => <li key={i}>{x.nombre}: {x.porQue}</li>)}</ul>
            </div>
          )}
          {!datos && cargando ? (
            <p role="status" className="mt-3 flex items-center gap-2 text-[13px] text-muted-foreground"><Loader2 size={14} className="animate-spin" aria-hidden /> Buscando a quién le encaja…</p>
          ) : !datos ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p role="alert" className="text-[13px] text-muted-foreground">{error}</p>
              <button type="button" className={BOTON_BORDE} onClick={recargar}>Reintentar</button>
            </div>
          ) : (
            <>
              {datos.sinCerrar.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-[12.5px] text-foreground">
                  <p>{n(datos.sinCerrar.length, 'invitación preparada que aún no ha salido', 'invitaciones preparadas que aún no han salido')}.</p>
                  <button type="button" className={BOTON_FILA} disabled={enviando} onClick={() => enviar(datos.sinCerrar.slice(0, TOPE_INVITACIONES_POR_CLASE))}>Volver a intentarlo</button>
                </div>
              )}
              {opcionales.length === 0 && (
                <p className="mt-3 text-[13px] text-muted-foreground">Ahora mismo no hay nadie a quien se le pueda invitar a esta clase.</p>
              )}
              <ul aria-labelledby={idLista} className="mt-2 divide-y divide-border">
                {opcionales.map(c => (
                  <li key={c.socioId}>
                    <label className="flex cursor-pointer items-center gap-3 py-2.5">
                      <input type="checkbox" className="size-4 shrink-0 accent-[var(--foreground)]" checked={marcadas.has(c.socioId)} disabled={enviando} onChange={() => alternar(c.socioId)} />
                      <Iniciales nombre={c.nombre} />
                      <span className="min-w-0">
                        <span className="block text-[13.5px] font-semibold text-foreground">{c.nombre}</span>
                        <span className="block text-[12.5px] text-muted-foreground">{c.motivo}</span>
                      </span>
                    </label>
                  </li>
                ))}
                {datos.noInvitables.map(c => (
                  <li key={c.socioId} className="flex items-center gap-3 py-2.5">
                    <span aria-hidden className="size-4 shrink-0 rounded-[3px] border border-border bg-muted" />
                    <Iniciales nombre={c.nombre} />
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-semibold text-muted-foreground">{c.nombre}</span>
                      <span className="block text-[12.5px] text-muted-foreground">No se le escribe: {c.porQue ?? 'no se puede ahora'}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <aside className="border-t border-border bg-muted/50 p-5 md:border-l md:border-t-0">
          <h3 className="text-[13px] font-semibold text-foreground">El mensaje</h3>
          {mensaje ? (
            <div className="mt-3 rounded-xl border border-border bg-card p-4 text-[13px]">
              <p className="font-semibold text-foreground">{mensaje.asunto}</p>
              <p className="mt-2 text-muted-foreground">{mensaje.cuerpo}</p>
            </div>
          ) : <p className="mt-3 text-[13px] text-muted-foreground">Aquí verás lo que recibirá.</p>}
          <p className="mt-3 text-[12.5px] text-muted-foreground">Sin descuento, y con el nombre de cada cliente. Quien reserve sale en «Plazas llenadas».</p>
        </aside>
      </div>

      <DialogFooter className="mx-0 mb-0 flex flex-row flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4 sm:justify-between">
        <p role="status" className="min-w-0 flex-1 basis-48 text-left text-[12.5px] text-muted-foreground">
          {fallo ? <span role="alert" className="text-destructive">{fallo}</span>
            : datos && (demasiadas ? `Elige ${tope} como mucho: es lo sensato para las plazas que quedan.` : `Se ${marcadas.size === 1 ? 'enviará 1 mensaje' : `enviarán ${marcadas.size} mensajes`}. Como mucho, ${tope} para esta clase.`)}
        </p>
        <div className="flex gap-2">
          <button type="button" className={BOTON_BORDE} onClick={onCerrar}>Cancelar</button>
          <button type="button" className={cn(BOTON_VIVO, 'h-9 px-4 text-[13px] disabled:pointer-events-none disabled:opacity-50')} disabled={enviando || !datos || marcadas.size === 0 || demasiadas} onClick={() => enviar([...marcadas])}>
            {enviando && <Loader2 size={14} className="animate-spin" aria-hidden />}
            {enviando ? 'Enviando…' : `Enviar ${n(marcadas.size, 'invitación', 'invitaciones')}`}
          </button>
        </div>
      </DialogFooter>
    </DialogContent>
  );
}
