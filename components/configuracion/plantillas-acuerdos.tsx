'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { cn } from '@/lib/utils';
import { authHeader } from '@/lib/api-client';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { labelCls, inputCls } from '@/components/configuracion/estilos';
import { TEXTO_FIRMA_MAX, type ModoFirma } from '@/lib/firma-acuerdos';
import { NOMBRE_PLANTILLA_MAX } from '@/lib/plantillas-acuerdos';

// «Documentos adicionales» del cajón de firma de acuerdos (fase 2). Cada documento tiene su texto, su ámbito
// (todas las clases o tipos concretos), si es obligatorio y cuándo se firma. Lo que ya firmó la clienta con una
// versión anterior se conserva; archivar un documento deja de pedirlo pero no borra nada. Solo la propietaria.

interface Plantilla {
  id: string; nombre: string; texto: string; modo: ModoFirma; obligatoria: boolean;
  tipos_clase_ids: string[] | null; activa: boolean;
}
interface Borrador { id: string | null; nombre: string; texto: string; modo: ModoFirma; obligatoria: boolean; ambito: 'todas' | 'tipos'; tipos: string[] }

const BORRADOR_VACIO: Borrador = { id: null, nombre: '', texto: '', modo: 'una_vez', obligatoria: true, ambito: 'todas', tipos: [] };
const botonCls = 'min-h-11 rounded-lg border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50';
const avisoCls = 'text-sm text-muted-foreground text-pretty';

type Fase = 'cargando' | 'ok' | 'sin-migracion' | 'error';

export function PlantillasAcuerdos() {
  const rol = useRol();
  const { studio, tiposClase } = useStudio();
  const id = useId();
  const [fase, setFase] = useState<Fase>('cargando');
  const [lista, setLista] = useState<Plantilla[]>([]);
  const [editando, setEditando] = useState<Borrador | null>(null);
  const [ocupada, setOcupada] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const esPropietaria = rol === 'PROPIETARIO' && !!studio;

  const leer = useCallback(async (): Promise<{ plantillas: Plantilla[]; sinMigracion: boolean } | null> => {
    try {
      const res = await fetch('/api/configuracion/plantillas-acuerdos', { headers: await authHeader() });
      const d = (await res.json().catch(() => null)) as { plantillas?: Plantilla[]; sinMigracion?: boolean } | null;
      return res.ok && d?.plantillas ? { plantillas: d.plantillas, sinMigracion: !!d.sinMigracion } : null;
    } catch { return null; }
  }, []);

  const aplicar = useCallback((r: { plantillas: Plantilla[]; sinMigracion: boolean } | null) => {
    if (!r) { setFase('error'); return; }
    setLista(r.plantillas);
    setFase(r.sinMigracion ? 'sin-migracion' : 'ok');
  }, []);

  const cargar = useCallback(async () => { setFase('cargando'); aplicar(await leer()); }, [leer, aplicar]);

  useEffect(() => {
    if (!esPropietaria) return;
    let vivo = true;
    void leer().then(r => { if (vivo) aplicar(r); });
    return () => { vivo = false; };
  }, [esPropietaria, leer, aplicar]);
  if (!esPropietaria) return null;

  async function enviar(metodo: 'POST' | 'PATCH', cuerpo: Record<string, unknown>): Promise<boolean> {
    setOcupada(true); setError(null);
    try {
      const res = await fetch('/api/configuracion/plantillas-acuerdos', {
        method: metodo, headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify(cuerpo),
      });
      const d = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) { setError(d?.error ?? 'No se ha podido guardar. Vuelve a intentarlo.'); return false; }
      await cargar();
      return true;
    } catch {
      setError('No se ha podido guardar. Revisa la conexión y vuelve a intentarlo.');
      return false;
    } finally { setOcupada(false); }
  }

  async function guardar() {
    if (!editando) return;
    if (editando.ambito === 'tipos' && editando.tipos.length === 0) { setError('Elige al menos un tipo de clase o déjalo en «todas las clases».'); return; }
    const cuerpo = {
      ...(editando.id ? { id: editando.id } : {}),
      nombre: editando.nombre, texto: editando.texto, modo: editando.modo, obligatoria: editando.obligatoria,
      tiposClaseIds: editando.ambito === 'todas' ? null : editando.tipos,
    };
    if (await enviar(editando.id ? 'PATCH' : 'POST', cuerpo)) setEditando(null);
  }

  const nombreTipo = (t: string) => tiposClase.find(x => x.id === t)?.nombre ?? 'Tipo eliminado';
  const ambito = (p: Plantilla) => (p.tipos_clase_ids?.length ? p.tipos_clase_ids.map(nombreTipo).join(', ') : 'Todas las clases');

  return (
    <section className="space-y-3 border-t border-border pt-5 pb-6" aria-labelledby={`${id}-t`}>
      <h3 id={`${id}-t`} className={labelCls}>Documentos adicionales</h3>
      <p className="text-xs text-muted-foreground text-pretty">
        Otros textos que firman tus clientes, por ejemplo uno solo para clases de Reformer. Se suman al texto de arriba. Si un documento es opcional, nunca bloquea una reserva. Archivar un documento deja de pedirlo, pero conserva lo ya firmado.
      </p>

      {fase === 'cargando' && <p className={avisoCls}>Cargando…</p>}
      {fase === 'sin-migracion' && <p className={avisoCls}>Los documentos adicionales todavía no están disponibles en tu estudio.</p>}
      {fase === 'error' && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">No hemos podido cargar los documentos.</p>
          <button type="button" className={botonCls} onClick={() => void cargar()}>Reintentar</button>
        </div>
      )}

      {fase === 'ok' && lista.length === 0 && !editando && <p className={avisoCls}>Todavía no has añadido ninguno.</p>}
      {fase === 'ok' && lista.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {lista.map(p => (
            <li key={p.id} className={cn('flex flex-wrap items-start justify-between gap-3 p-3', !p.activa && 'opacity-60')}>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground break-words">{p.nombre}{!p.activa && ' (archivado)'}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground break-words">
                  {ambito(p)} · {p.obligatoria ? 'Obligatorio' : 'Opcional'} · {p.modo === 'cada_vez' ? 'En cada reserva' : 'Una sola vez'}
                </span>
              </span>
              <span className="flex gap-2">
                <button type="button" className={botonCls} disabled={ocupada}
                  onClick={() => { setError(null); setEditando({ id: p.id, nombre: p.nombre, texto: p.texto, modo: p.modo, obligatoria: p.obligatoria, ambito: p.tipos_clase_ids?.length ? 'tipos' : 'todas', tipos: p.tipos_clase_ids ?? [] }); }}>
                  Editar
                </button>
                <button type="button" className={botonCls} disabled={ocupada} onClick={() => void enviar('PATCH', { id: p.id, activa: !p.activa })}>
                  {p.activa ? 'Archivar' : 'Reactivar'}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {fase === 'ok' && !editando && (
        <button type="button" className={botonCls} onClick={() => { setError(null); setEditando(BORRADOR_VACIO); }}>Añadir documento</button>
      )}

      {editando && (
        <div className="space-y-4 rounded-lg border border-border p-3">
          <div>
            <label htmlFor={`${id}-n`} className={labelCls}>Nombre</label>
            <input id={`${id}-n`} className={inputCls} maxLength={NOMBRE_PLANTILLA_MAX} value={editando.nombre}
              onChange={e => { const v = e.target.value; setEditando(b => b && { ...b, nombre: v }); }} />
          </div>
          <div>
            <label htmlFor={`${id}-x`} className={labelCls}>Texto que firman</label>
            {editando.id && <p className="mb-2 text-xs text-muted-foreground text-pretty">Si lo cambias, quien firmó el anterior tendrá que firmar el nuevo.</p>}
            <textarea id={`${id}-x`} rows={8} maxLength={TEXTO_FIRMA_MAX}
              className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2 text-base text-foreground transition-colors [@media(pointer:fine)]:text-sm"
              value={editando.texto} onChange={e => { const v = e.target.value; setEditando(b => b && { ...b, texto: v }); }} />
          </div>
          <fieldset className="space-y-2">
            <legend className={labelCls}>Dónde se pide</legend>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="radio" name={`${id}-a`} className="size-4 accent-[var(--brand)]" checked={editando.ambito === 'todas'}
                onChange={() => { setError(null); setEditando(b => b && { ...b, ambito: 'todas' }); }} /> Todas las clases
            </label>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="radio" name={`${id}-a`} className="size-4 accent-[var(--brand)]" checked={editando.ambito === 'tipos'}
                onChange={() => { setError(null); setEditando(b => b && { ...b, ambito: 'tipos' }); }} /> Solo estos tipos de clase
            </label>
            {editando.ambito === 'tipos' && (
              <div className="ml-7 space-y-1">
                {tiposClase.length === 0 && <p className={avisoCls}>Todavía no tienes tipos de clase.</p>}
                {tiposClase.map(t => (
                  <label key={t.id} className="flex min-h-11 items-center gap-3 text-sm">
                    <input type="checkbox" className="size-4 accent-[var(--brand)]" checked={editando.tipos.includes(t.id)}
                      onChange={e => { const on = e.target.checked; setError(null); setEditando(b => b && { ...b, tipos: on ? [...b.tipos, t.id] : b.tipos.filter(x => x !== t.id) }); }} />
                    {t.nombre}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className={labelCls}>Cuándo firma</legend>
            {([['una_vez', 'Una sola vez'], ['cada_vez', 'En cada reserva']] as const).map(([m, t]) => (
              <label key={m} className="flex min-h-11 items-center gap-3 text-sm">
                <input type="radio" name={`${id}-m`} className="size-4 accent-[var(--brand)]" checked={editando.modo === m}
                  onChange={() => setEditando(b => b && { ...b, modo: m })} /> {t}
              </label>
            ))}
          </fieldset>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1 size-4 accent-[var(--brand)]" checked={editando.obligatoria}
              onChange={e => { const v = e.target.checked; setEditando(b => b && { ...b, obligatoria: v }); }} />
            <span>Obligatorio<span className="block text-xs text-muted-foreground">Sin firmarlo no pueden reservar. Si lo desmarcas, no bloquea.</span></span>
          </label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className={cn(botonCls, 'bg-brand text-white hover:bg-brand')} disabled={ocupada} onClick={() => void guardar()}>
              {ocupada ? 'Guardando…' : 'Guardar documento'}
            </button>
            <button type="button" className={botonCls} disabled={ocupada} onClick={() => { setEditando(null); setError(null); }}>Cancelar</button>
          </div>
        </div>
      )}
      {error && !editando && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
