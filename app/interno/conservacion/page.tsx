'use client';

// Circuito de conservación de Tentare y accesos excepcionales por aprobar. APAGADO.
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { authHeader } from '@/lib/api-client';
import { CONSERVACION_ACTIVA } from '@/lib/socios/conservacion-acceso';

interface Solicitud { id: string; studio_id: string; recibida: string; propuesta: boolean; nota: string | null; stripe_resultado: string | null; stripe_detalle: string | null; sin_referencia: boolean; version: string; supresiones_el: string | null; supresiones_ref: string | null; retenciones_el: string | null; retenciones_ref: string | null; terceros_el: string | null; terceros_ref: string | null; respuesta_el: string | null; respuesta_ref: string | null }
interface Autorizacion { id: string; studio_id: string; tipo: string; finalidad: string | null; organismo: string | null; expediente: string; tabla: string; filas: string[]; solicitada_en: string; version: string }

interface Excepcion { id: string; studio_id: string; motivo: string; detalle: string; cubiertos: { tercero: string; ref: string; motivo: string }[]; revisar_el: string; solicitud_id: string; version: string }

const PASOS = [['supresiones', 'Supresiones'], ['retenciones', 'Retenciones'], ['terceros', 'Terceros'], ['respuesta', 'Respuesta final']] as const;

const RESULTADO: Record<string, string> = {
  eliminado: 'Cliente eliminado en Stripe', retenido_fiscal: 'Se conserva por obligación fiscal', sin_referencia_justificada: 'Sin referencia en Stripe (justificado)',
};

async function pedir(cuerpo: Record<string, unknown>) {
  const r = await fetch('/api/interno/conservacion', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify(cuerpo),
  });
  return { ok: r.ok, json: await r.json().catch(() => ({})) };
}

export default function PaginaConservacion() {
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([]);
  const [autorizaciones, setAutorizaciones] = useState<Autorizacion[]>([]);
  const [excepciones, setExcepciones] = useState<Excepcion[]>([]);
  const [incidencias, setIncidencias] = useState(0);
  const [alta, setAlta] = useState({ studioId: '', recibida: '' });
  const [cierre, setCierre] = useState<Record<string, Record<string, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    if (!CONSERVACION_ACTIVA) return;
    const r = await pedir({ accion: 'listar' });
    if (!r.ok) { setError(r.json.error ?? 'No se han podido cargar.'); return; }
    setSolicitudes(r.json.resultado?.solicitudes ?? []);
    setAutorizaciones(r.json.resultado?.autorizaciones ?? []);
    setExcepciones(r.json.resultado?.excepciones ?? []);
    setIncidencias(Number(r.json.resultado?.incidencias ?? 0));
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void cargar(); }, [cargar]);

  async function enviar(cuerpo: Record<string, unknown>) {
    setOcupado(true);
    setError(null);
    const r = await pedir(cuerpo);
    setOcupado(false);
    if (!r.ok) { setError(r.json.error ?? 'No se pudo completar.'); return false; }
    await cargar();
    return true;
  }

  if (!CONSERVACION_ACTIVA) return <p className="text-sm text-muted-foreground">No disponible.</p>;
  return (
    <div className="space-y-6 text-sm">
      <h1 className="text-xl font-bold">Conservación</h1>
      {error && <p className="text-destructive">{error}</p>}

      <section className="space-y-2">
        <h2 className="font-bold">Accesos por aprobar</h2>
        {autorizaciones.length === 0 && <p className="text-muted-foreground">Ninguno.</p>}
        {autorizaciones.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
            <span>{a.studio_id} · {a.tipo} · {a.organismo ?? 'bloqueo equivocado'} · {a.expediente} · {a.finalidad ?? 'corrección'} · pedida el {new Date(a.solicitada_en).toLocaleDateString('es-ES')} · {a.tabla}: {a.filas.join(', ')}</span>
            <Button disabled={ocupado} onClick={() => void enviar({ accion: 'aprobar-acceso', autorizacionId: a.id, version: a.version })}>Aprobar</Button>
          </div>
        ))}
      </section>

      {incidencias > 0 && (
        <p>
          {incidencias} dato(s) sin segregar tras un fallo. El cobro siguió su curso.{' '}
          <Button disabled={ocupado} onClick={() => void enviar({ accion: 'reparar' })}>Segregar ahora</Button>
        </p>
      )}
      <section className="space-y-2">
        <h2 className="font-bold">Excepciones de terceros por aprobar</h2>
        {excepciones.length === 0 && <p className="text-muted-foreground">Ninguna.</p>}
        {excepciones.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
            <div className="space-y-1">
              <p>{e.studio_id} · solicitud {e.solicitud_id} · {e.motivo} · revisar el {e.revisar_el} · {e.detalle}</p>
              <ul className="text-muted-foreground">
                {e.cubiertos.map((c, i) => <li key={i}>{c.tercero} · {c.ref || 'sin referencia'} · {c.motivo}</li>)}
              </ul>
            </div>
            <Button disabled={ocupado} onClick={() => void enviar({ accion: 'aprobar-excepcion', excepcionId: e.id, version: e.version })}>Aprobar</Button>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">Nueva solicitud de un estudio</h2>
        <div className="flex flex-wrap gap-2">
          <Input aria-label="Identificador del estudio" placeholder="Identificador del estudio" value={alta.studioId}
            onChange={(e) => setAlta({ ...alta, studioId: e.target.value })} className="max-w-xs" />
          <Input type="date" aria-label="Recibida el" value={alta.recibida} onChange={(e) => setAlta({ ...alta, recibida: e.target.value })} className="max-w-[11rem]" />
          <Button disabled={ocupado || !alta.studioId.trim() || !alta.recibida}
            onClick={() => void enviar({ accion: 'alta', ...alta }).then((ok) => { if (ok) setAlta({ studioId: '', recibida: '' }); })}>
            Registrar
          </Button>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">Abiertas</h2>
        {solicitudes.map((s) => {
          const v = cierre[s.id] ?? {};
          const poner = (k: string, x: string) => setCierre({ ...cierre, [s.id]: { ...v, [k]: x } });
          const completa = PASOS.every(([p]) => v[`${p}El`] && v[`${p}Ref`]?.trim());
          return (
            <div key={s.id} className="space-y-2 rounded-lg border border-border p-3">
              <p>{s.studio_id} · recibida el {s.recibida}</p>
              {s.propuesta && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted-foreground">Propuesto: {s.nota} · {RESULTADO[s.stripe_resultado ?? '']}{s.stripe_detalle ? `: ${s.stripe_detalle}` : ''}</span>
                  <Button disabled={ocupado} onClick={() => void enviar({ accion: 'cerrar', id: s.id, version: s.version })}>Aprobar y cerrar (otra persona)</Button>
                </div>
              )}
              {/* Lo que se aprueba, tal como está guardado. */}
              {s.propuesta && (
                <ul className="text-muted-foreground">
                  {PASOS.map(([p, nombre]) => <li key={p}>{nombre}: {s[`${p}_el`]} · {s[`${p}_ref`]}</li>)}
                </ul>
              )}
              {PASOS.map(([p, nombre]) => (
                <div key={p} className="flex flex-wrap items-center gap-2">
                  <span className="w-32">{nombre}</span>
                  <Input type="date" aria-label={`Fecha: ${nombre}`} value={v[`${p}El`] ?? ''} onChange={(e) => poner(`${p}El`, e.target.value)} className="max-w-[11rem]" />
                  <Input aria-label={`Referencia: ${nombre}`} placeholder="Referencia" value={v[`${p}Ref`] ?? ''} onChange={(e) => poner(`${p}Ref`, e.target.value)} className="max-w-xs" />
                </div>
              ))}
              <select aria-label="Resultado en Stripe" value={v.stripeResultado ?? ''} onChange={(e) => poner('stripeResultado', e.target.value)}
                className="rounded-lg border border-border bg-card p-1.5 text-foreground">
                <option value="">Qué pasa con Stripe</option>
                {(s.sin_referencia ? ['sin_referencia_justificada'] : ['eliminado', 'retenido_fiscal']).map((r) => <option key={r} value={r}>{RESULTADO[r]}</option>)}
              </select>
              {v.stripeResultado && v.stripeResultado !== 'eliminado' && (
                <Input aria-label="Excepción concreta" placeholder="Excepción concreta (30 caracteres o más)" value={v.stripeDetalle ?? ''} maxLength={400}
                  onChange={(e) => poner('stripeDetalle', e.target.value)} />
              )}
              <Input aria-label="Justificación del cierre" placeholder="Por qué se puede cerrar (30 caracteres o más)" value={v.nota ?? ''} maxLength={400}
                onChange={(e) => poner('nota', e.target.value)} />
              <Button disabled={ocupado || !completa || (v.nota ?? '').trim().length < 30 || !v.stripeResultado
                || (v.stripeResultado !== 'eliminado' && (v.stripeDetalle ?? '').trim().length < 30)} onClick={() => void enviar({ accion: 'proponer', id: s.id, ...v })}>
                Proponer cierre
              </Button>
            </div>
          );
        })}
      </section>
    </div>
  );
}
