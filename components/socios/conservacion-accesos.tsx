'use client';

// Acceso excepcional a lo bloqueado (art. 32 LOPDGDD). APAGADO: no pinta ni pide nada.
// Se ve QUÉ está bloqueado; el contenido solo tras la aprobación de otra persona y queda anotado.
import { useCallback, useEffect, useState } from 'react';
import { authHeader } from '@/lib/api-client';
import { CONSERVACION_ACTIVA } from '@/lib/socios/conservacion-acceso';
import { FINALIDADES } from '@/lib/socios/conservacion-servidor';

interface Bloqueada { tabla: string; fila_id: string; bloqueado_en: string }
interface Autorizacion { id: string; tipo: 'consulta' | 'correccion' | 'retirada'; expediente: string; tabla: string; filas: string[]; caduca_en: string | null }

const FINALIDAD: Record<string, string> = {
  juzgados_tribunales: 'Juzgado o tribunal', ministerio_fiscal: 'Ministerio Fiscal', administracion_competente: 'Administración competente',
};
const VACIO = { tipo: 'consulta', finalidad: '', organismo: '', expediente: '', tabla: '' };
const CAMPO = 'rounded-lg border border-border bg-card p-1.5 text-foreground';
const BOTON = 'px-3 py-1.5 rounded-lg font-semibold border border-border hover:bg-muted disabled:opacity-50';

async function pedir(cuerpo: Record<string, unknown>) {
  const r = await fetch('/api/socios/conservacion', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify(cuerpo),
  });
  return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) };
}

export function ConservacionAccesos() {
  const [bloqueadas, setBloqueadas] = useState<Bloqueada[]>([]);
  const [autorizaciones, setAutorizaciones] = useState<Autorizacion[]>([]);
  const [form, setForm] = useState(VACIO);
  const [filas, setFilas] = useState<string[]>([]);
  const [vista, setVista] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    if (!CONSERVACION_ACTIVA) return;
    const r = await pedir({ accion: 'accesos' });
    if (r.status === 403 || r.status === 404) return;
    if (!r.ok) { setError('No se ha podido cargar lo bloqueado.'); return; }
    setBloqueadas(r.json.resultado?.bloqueadas ?? []);
    setAutorizaciones(r.json.resultado?.autorizaciones ?? []);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void cargar(); }, [cargar]);

  async function enviar(cuerpo: Record<string, unknown>) {
    setError(null);
    setVista(null);
    const r = await pedir(cuerpo);
    if (!r.ok) { setError(r.json.error ?? 'No se pudo completar.'); return; }
    if (cuerpo.accion === 'usar-acceso') setVista(JSON.stringify(r.json.resultado, null, 2));
    else { setForm(VACIO); setFilas([]); }
    await cargar();
  }

  if (!CONSERVACION_ACTIVA || (!bloqueadas.length && !error)) return null;
  const consulta = form.tipo === 'consulta';
  const completa = !!form.tabla && !!form.expediente.trim() && filas.length > 0 && (!consulta || (!!form.finalidad && !!form.organismo.trim()));
  return (
    <details className="rounded-xl border border-border bg-card p-4 text-[12px]">
      <summary className="text-[13px] font-bold text-foreground cursor-pointer">Datos bloqueados</summary>
      <p className="text-muted-foreground my-2">Solo para un juzgado, el Ministerio Fiscal o una administración competente, o para corregir un bloqueo equivocado. Lo aprueba el equipo de Tentare.</p>
      {error && <p className="text-destructive mb-2">{error}</p>}
      <div className="flex flex-wrap gap-2 mb-2">
        <select aria-label="Qué pides" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })} className={CAMPO}>
          <option value="consulta">Consultar</option><option value="correccion">Corregir un bloqueo</option><option value="retirada">Retirar un bloqueo erróneo (definitivo)</option>
        </select>
        {consulta && (
          <>
            <select aria-label="Finalidad" value={form.finalidad} onChange={(e) => setForm({ ...form, finalidad: e.target.value })} className={CAMPO}>
              <option value="">Quién lo requiere</option>
              {FINALIDADES.map((f) => <option key={f} value={f}>{FINALIDAD[f]}</option>)}
            </select>
            <input aria-label="Organismo" placeholder="Organismo" value={form.organismo} maxLength={120}
              onChange={(e) => setForm({ ...form, organismo: e.target.value })} className={CAMPO} />
          </>
        )}
        <input aria-label="Expediente" placeholder="Expediente" value={form.expediente} maxLength={80}
          onChange={(e) => setForm({ ...form, expediente: e.target.value })} className={CAMPO} />
        <select aria-label="Tipo de dato" value={form.tabla} onChange={(e) => { setForm({ ...form, tabla: e.target.value }); setFilas([]); }} className={CAMPO}>
          <option value="">Tipo de dato</option>
          {[...new Set(bloqueadas.map((b) => b.tabla))].map((t) => <option key={t} value={t}>{t.replaceAll('_', ' ')}</option>)}
        </select>
      </div>
      {bloqueadas.filter((b) => b.tabla === form.tabla).map((b) => (
        <label key={b.fila_id} className="flex items-center gap-2">
          <input type="checkbox" checked={filas.includes(b.fila_id)}
            onChange={(e) => setFilas(e.target.checked ? [...filas, b.fila_id] : filas.filter((f) => f !== b.fila_id))} />
          Bloqueado el {new Date(b.bloqueado_en).toLocaleDateString('es-ES')} · {b.fila_id.slice(0, 8)}
        </label>
      ))}
      <button onClick={() => void enviar({ accion: 'pedir-acceso', ...form, filas })} disabled={!completa} className={`${BOTON} mt-2`}>Pedir aprobación</button>
      <ul className="mt-3 space-y-1">
        {autorizaciones.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2">
            <span>{a.expediente} · {a.caduca_en ? 'aprobada' : 'pendiente de aprobación'}</span>
            {a.caduca_en && a.filas.map((f) => (
              <button key={f} onClick={() => void enviar({ accion: 'usar-acceso', autorizacionId: a.id, filaId: f })} className={BOTON}>
                {a.tipo === 'consulta' ? 'Consultar' : a.tipo === 'retirada' ? 'Retirar para siempre' : 'Levantar'} {f.slice(0, 8)}
              </button>
            ))}
          </li>
        ))}
      </ul>
      {vista && <pre className="mt-2 overflow-x-auto rounded-lg border border-border p-2">{vista}</pre>}
    </details>
  );
}
