'use client';

// La pausa de la membresía en la ficha: estado, historial y la ventana para ponerla o cambiarla.
// Todo lo decide el servidor (app/api/socios/[id]/pausa); aquí no se da nada por hecho hasta que contesta.

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Pause } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { authHeader, simularPausa } from '@/lib/api-client';
import type { Simulacion } from '@/lib/membresias/simulacion';
import { resumenPausa, type PausaMembresia } from '@/lib/pausas/reglas';
import { fechaLargaEstudio, formatEuro, horaEstudio, hoyEnEstudio } from '@/lib/utils';
import type { MostrarToast } from '@/components/ui/toast';
import { useSinCambios } from '@/lib/panel/sin-cambios';

interface Datos { pausas: PausaMembresia[]; cuotaPorDefecto: number | null; conMetodo: boolean }

export function usePausas(socioId: string, activo: boolean) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [fallo, setFallo] = useState(false);

  const recargar = useCallback(async () => {
    if (!activo) return;
    try {
      const res = await fetch(`/api/socios/${encodeURIComponent(socioId)}/pausa`, { headers: await authHeader(), cache: 'no-store' });
      const d = (await res.json().catch(() => null)) as Partial<Datos> | null;
      if (!res.ok || !d) { setFallo(true); return; }
      setDatos({ pausas: Array.isArray(d.pausas) ? d.pausas : [], cuotaPorDefecto: d.cuotaPorDefecto ?? null, conMetodo: d.conMetodo === true });
      setFallo(false);
    } catch {
      setFallo(true);
    }
  }, [socioId, activo]);

  useEffect(() => { void Promise.resolve().then(recargar); }, [recargar]);

  const abierta = datos?.pausas.find(p => p.estado !== 'FINALIZADA') ?? null;
  const anteriores = datos?.pausas.filter(p => p.estado === 'FINALIZADA') ?? [];
  return { datos, abierta, anteriores, fallo, recargar };
}

export type Pausas = ReturnType<typeof usePausas>;

const corta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function avisoDeReservas(r: { canceladas?: number; sinCancelar?: number } | undefined, base: string, onAviso: MostrarToast) {
  if (r?.sinCancelar) {
    onAviso(r.sinCancelar < 0
      ? `${base}, pero no se han podido revisar sus reservas: míralas en «Próximas clases».`
      : `${base}, pero ${r.sinCancelar === 1 ? '1 reserva no se ha podido cancelar: mírala' : `${r.sinCancelar} reservas no se han podido cancelar: míralas`} en «Próximas clases».`, { variant: 'error' });
    return;
  }
  onAviso(r?.canceladas ? `${base}. ${r.canceladas === 1 ? 'Se ha cancelado 1 reserva' : `Se han cancelado ${r.canceladas} reservas`}, sin penalización.` : `${base}.`);
}

/** Lo que se ve dentro de la tarjeta «Plan»: la pausa abierta y las anteriores. */
export function EstadoPausa({ socioId, pausas, puedeEditar, onEditar, onCambio, onAviso }: {
  socioId: string;
  pausas: Pausas;
  puedeEditar: boolean;
  onEditar: () => void;
  /** Tras un cambio confirmado por el servidor: releer planes, recibos y reservas. */
  onCambio: () => Promise<void> | void;
  onAviso: MostrarToast;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const [terminando, setTerminando] = useState(false);
  const { abierta, anteriores, fallo, recargar } = pausas;

  async function terminar() {
    if (terminando) return;
    setTerminando(true);
    try {
      const res = await fetch(`/api/socios/${encodeURIComponent(socioId)}/pausa`, { method: 'DELETE', headers: await authHeader() });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) { onAviso(d.error ?? 'No se ha podido terminar la pausa.', { variant: 'error' }); return; }
      await Promise.all([recargar(), onCambio()]);
      onAviso(abierta?.estado === 'PROGRAMADA' ? 'Pausa anulada.' : 'Pausa terminada. Su plan vuelve a estar activo.');
    } catch {
      onAviso('Sin conexión. No se ha cambiado nada.', { variant: 'error' });
    } finally {
      setTerminando(false);
    }
  }

  if (fallo) {
    return (
      <p className="mt-3 text-[12.5px] text-muted-foreground">
        No se han podido leer sus pausas.{' '}
        <button type="button" onClick={() => void recargar()} className="font-semibold text-foreground underline underline-offset-2">Reintentar</button>
      </p>
    );
  }
  if (!abierta && anteriores.length === 0) return null;

  return (
    <div className="mt-3" data-testid="estado-pausa">
      {abierta && (
        <div className="rounded-xl bg-warning/10 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-warning">
            <Pause size={13} aria-hidden /> {abierta.estado === 'PROGRAMADA' ? 'Pausa programada' : 'Membresía en pausa'}
          </p>
          <p className="mt-0.5 text-[12.5px] text-foreground text-pretty">{resumenPausa(abierta)}</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground text-pretty">
            No puede reservar clases en esas fechas.
            {abierta.cuotaMensual ? (abierta.cobroAutomatico ? ' La cuota se cobra sola.' : ' La cuota queda pendiente cada mes para que la cobres.') : ''}
          </p>
          {puedeEditar && (
            <p className="mt-2 flex flex-wrap gap-x-4 text-[12.5px] font-semibold">
              <button type="button" onClick={onEditar} className="zona-tactil text-foreground underline underline-offset-2">Cambiar</button>
              <button type="button" onClick={() => setConfirmar(true)} disabled={terminando} className="zona-tactil text-foreground underline underline-offset-2 disabled:opacity-50">
                {terminando ? 'Terminando…' : abierta.estado === 'PROGRAMADA' ? 'Anular pausa' : 'Terminar pausa'}
              </button>
            </p>
          )}
        </div>
      )}
      {anteriores.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[12.5px] font-medium text-muted-foreground">Pausas anteriores ({anteriores.length})</summary>
          <ul className="mt-1 space-y-1 text-[12.5px] text-muted-foreground">
            {anteriores.map(p => (
              <li key={p.id} className="tabular-nums">
                {corta(p.desde)} – {p.finalizadaEl ? corta(p.finalizadaEl) : '—'}
                {p.cuotaMensual ? ` · ${formatEuro(p.cuotaMensual)} al mes` : ' · sin cobro'}
              </li>
            ))}
          </ul>
        </details>
      )}
      <ConfirmDialog
        open={confirmar}
        onOpenChange={setConfirmar}
        titulo={abierta?.estado === 'PROGRAMADA' ? '¿Anular la pausa?' : '¿Terminar la pausa hoy?'}
        descripcion={abierta?.estado === 'PROGRAMADA'
          ? 'No llega a empezar: su plan sigue como está.'
          : 'Su plan vuelve a estar activo desde hoy y puede reservar. No se devuelve lo ya cobrado.'}
        textoConfirmar={abierta?.estado === 'PROGRAMADA' ? 'Anular' : 'Terminar'}
        onConfirm={() => void terminar()}
      />
    </div>
  );
}

/** Poner una pausa nueva o cambiar la abierta. Se monta solo al abrirse: cada apertura empieza limpia. */
export function DialogoPausa({ socioId, nombre, pausas, maxDias, onCerrar, onCambio, onAviso }: {
  socioId: string;
  nombre: string;
  pausas: Pausas;
  /** Tope del estudio a los días que una congelación alarga el plan. */
  maxDias: number | null;
  onCerrar: () => void;
  onCambio: () => Promise<void> | void;
  onAviso: MostrarToast;
}) {
  const { abierta, datos, recargar } = pausas;
  const hoy = hoyEnEstudio();
  const cuotaInicial = abierta ? abierta.cuotaMensual : datos?.cuotaPorDefecto ?? null;
  const [id] = useState(() => `pau-${crypto.randomUUID()}`);
  const [desde, setDesde] = useState(abierta?.desde ?? hoy);
  const [vuelveEl, setVuelveEl] = useState(abierta?.vuelveEl ?? '');
  const [conCuota, setConCuota] = useState(cuotaInicial !== null);
  const [importe, setImporte] = useState(cuotaInicial !== null ? String(cuotaInicial).replace('.', ',') : '');
  const [automatico, setAutomatico] = useState(abierta?.cobroAutomatico ?? false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cuota = conCuota ? Number(importe.trim().replace(',', '.')) : null;
  const sinCambios = useSinCambios([desde, vuelveEl, conCuota, importe, automatico], !!abierta);

  // Qué reservas cancela la pausa con ESTAS fechas, simulado por el servidor con la misma lectura que la ejecuta
  // (contrato §4). Se manda de vuelta al guardar: si ya no son esas, no se pausa y se enseña lo nuevo.
  const [simulacion, setSimulacion] = useState<{ clave: string; sim: Simulacion | null; error: string | null } | null>(null);
  const [resimular, setResimular] = useState(0);
  const clave = `${desde}|${vuelveEl}|${conCuota}`;
  useEffect(() => {
    if (!desde) return;
    let vigente = true;
    // Unas décimas de espera: elegir una fecha a golpe de flecha no lanza una simulación por día.
    const t = setTimeout(() => {
      // Para simular solo cuenta SI hay cuota (no cuánta): se manda un importe válido cualquiera.
      void simularPausa(socioId, { desde, vuelveEl: vuelveEl || null, cuotaMensual: conCuota ? 1 : null, cobroAutomatico: false }, !!abierta)
        .then(r => { if (vigente) setSimulacion({ clave, sim: r.ok ? r.simulacion : null, error: r.ok ? null : r.error }); });
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
  }, [socioId, desde, vuelveEl, conCuota, abierta, clave, resimular]);
  const simAlDia = simulacion?.clave === clave ? simulacion : null;
  const aCancelar = simAlDia?.sim?.reservas?.incompatibles ?? [];

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (guardando) return;
    if (conCuota && (!importe.trim() || !Number.isFinite(cuota))) { setError('Escribe el importe de la cuota.'); return; }
    setGuardando(true);
    setError(null);
    try {
      const res = await fetch(`/api/socios/${encodeURIComponent(socioId)}/pausa`, {
        method: abierta ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({
          id, desde, vuelveEl: vuelveEl || null, cuotaMensual: cuota, cobroAutomatico: conCuota && automatico && !!datos?.conMetodo,
          // Lo que se ha visto: si al guardar caen otras reservas dentro, el servidor no pausa (409).
          ...(simAlDia?.sim ? simAlDia.sim.confirmar : {}),
        }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; codigo?: string; reservas?: { canceladas?: number; sinCancelar?: number } };
      if (!res.ok || !d.ok) {
        setError(d.error ?? 'No se ha podido guardar. No se ha cambiado nada.');
        if (d.codigo === 'SIMULACION_CAMBIADA') setResimular(n => n + 1);
        return;
      }
      await Promise.all([recargar(), onCambio()]);
      avisoDeReservas(d.reservas, abierta ? 'Pausa cambiada' : desde > hoy ? 'Pausa programada' : 'Membresía en pausa', onAviso);
      onCerrar();
    } catch {
      setError('Sin conexión. Comprueba la ficha antes de volver a intentarlo.');
    } finally {
      setGuardando(false);
    }
  }

  const etiqueta = 'block text-[12.5px] font-semibold text-foreground';
  const ayuda = 'mt-1 text-[12px] text-muted-foreground text-pretty';

  return (
    <Dialog open onOpenChange={o => { if (!o && !guardando) onCerrar(); }}>
      <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto" data-testid="dialogo-pausa">
        <DialogHeader>
          <DialogTitle>{abierta ? 'Cambiar la pausa' : 'Pausar la membresía'}</DialogTitle>
          <DialogDescription>
            {nombre} sigue de alta y conserva su historial. Su plan se congela{maxDias ? ` (se alarga como máximo ${maxDias} días)` : ''} y no puede reservar en esas fechas.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={guardar} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className={etiqueta}>
              Desde
              <Input type="date" className="mt-1" value={desde} min={hoy} disabled={!!abierta} required onChange={e => setDesde(e.target.value)} />
            </label>
            <label className={etiqueta}>
              Vuelve el
              <Input type="date" className="mt-1" value={vuelveEl} min={desde > hoy ? desde : hoy} onChange={e => setVuelveEl(e.target.value)} />
            </label>
          </div>
          <p className={`${ayuda} -mt-2`}>
            {vuelveEl ? `El ${corta(vuelveEl)} vuelve sola a la normalidad.` : 'Sin fecha de vuelta: la pausa sigue hasta que la termines tú.'}
          </p>

          <fieldset>
            <legend className={etiqueta}>Mientras está en pausa</legend>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {[{ v: false, t: 'Sin cobrar' }, { v: true, t: 'Cuota mensual' }].map(o => (
                <label key={o.t} className={`flex min-h-10 cursor-pointer items-center justify-center rounded-xl border px-3 text-[13px] font-semibold has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 ${conCuota === o.v ? 'border-foreground bg-muted text-foreground' : 'border-border text-muted-foreground'}`}>
                  <input type="radio" name="cuota" className="sr-only" checked={conCuota === o.v} onChange={() => setConCuota(o.v)} />
                  {o.t}
                </label>
              ))}
            </div>
          </fieldset>

          {conCuota && (
            <div>
              <label className={etiqueta}>
                Importe al mes (€)
                <Input inputMode="decimal" className="mt-1" value={importe} placeholder="20" onChange={e => setImporte(e.target.value)} />
              </label>
              {datos?.conMetodo ? (
                <label className="mt-2 flex items-start gap-2 text-[12.5px] text-foreground">
                  <input type="checkbox" className="mt-0.5 size-4" checked={automatico} onChange={e => setAutomatico(e.target.checked)} />
                  <span>Cobrarla sola con su tarjeta o cuenta guardada. Márcalo solo si ha aceptado ese cobro.</span>
                </label>
              ) : (
                <p className={ayuda}>No tiene tarjeta ni cuenta guardada: cada mes queda un cobro pendiente para que lo cobres tú.</p>
              )}
              <p className={ayuda}>
                {abierta?.cuotaMensual
                  ? 'El importe nuevo vale desde el siguiente cobro. Lo ya generado no cambia.'
                  : 'El primer cobro se crea el día que empieza y después cada mes, mientras dure la pausa.'}
              </p>
            </div>
          )}

          {!simAlDia ? (
            <p className="text-[12.5px] text-muted-foreground" data-testid="pausa-simulando">Comprobando sus reservas en esas fechas…</p>
          ) : simAlDia.error ? (
            <p className="text-[12.5px] text-muted-foreground" data-testid="pausa-sin-simulacion">
              No se han podido comprobar sus reservas ({simAlDia.error}). Si guardas, se cancelan las que caigan en esas fechas.
            </p>
          ) : aCancelar.length > 0 ? (
            <div className="rounded-xl bg-warning/10 px-3 py-2 text-[12.5px] font-medium text-warning" data-testid="pausa-reservas-a-cancelar">
              <p>{aCancelar.length === 1 ? 'Se cancela su reserva' : `Se cancelan sus ${aCancelar.length} reservas`} en esas fechas, sin penalización y devolviendo la sesión del bono:</p>
              <ul className="mt-1 list-disc pl-4 font-normal">
                {aCancelar.slice(0, 6).map(r => <li key={r.id}>{fechaLargaEstudio(r.inicio)}, {horaEstudio(r.inicio)}</li>)}
                {aCancelar.length > 6 && <li>y {aCancelar.length - 6} más</li>}
              </ul>
            </div>
          ) : (
            <p className="text-[12.5px] text-muted-foreground" data-testid="pausa-sin-reservas">No tiene reservas en esas fechas.</p>
          )}
          {error && <p role="alert" className="text-[12.5px] font-medium text-destructive">{error}</p>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCerrar} disabled={guardando}>Volver</Button>
            <Button type="submit" disabled={guardando} data-sin-cambios={sinCambios}>
              {guardando && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {abierta ? 'Guardar cambios' : 'Pausar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
