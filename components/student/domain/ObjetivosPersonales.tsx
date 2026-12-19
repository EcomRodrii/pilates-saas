'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/student/ui/Toast';
import { Button } from '@/components/student/ui/Button';
import { Sheet } from '@/components/student/ui/Sheet';
import { crearObjetivo, getObjetivos, pausarObjetivo, quitarObjetivo, type Objetivo, type Periodo } from '@/lib/student/objetivos';
import { pedirValoracionAppStore } from '@/lib/nativo/puente';
import { MAX_OBJETIVOS, TOPE } from '@/lib/student/objetivos-reglas';

const nombreDe = (o: Pick<Objetivo, 'periodo' | 'meta'>) => `${o.meta} ${o.meta === 1 ? 'clase' : 'clases'} ${o.periodo === 'semana' ? 'a la semana' : 'al mes'}`;

/** Sus objetivos (de la cuenta, cuentan todos sus estudios). Debajo de «Weekly Ritual». */
export function ObjetivosPersonales({ studioId }: { studioId: string }) {
  const { toast } = useToast();
  const [lista, setLista] = useState<Objetivo[] | null>(null);
  const [abierta, setAbierta] = useState(false);
  const [periodo, setPeriodo] = useState<Periodo>('semana');
  const [meta, setMeta] = useState(2);
  const [enviando, setEnviando] = useState(false);

  const recargar = useCallback(() => getObjetivos(studioId).then(setLista), [studioId]);
  useEffect(() => {
    let vivo = true;
    void getObjetivos(studioId).then((l) => { if (vivo) setLista(l); });
    return () => { vivo = false; };
  }, [studioId]);
  const conseguido = lista?.some((o) => !o.pausado && o.hechas >= o.meta) ?? false;
  useEffect(() => {
    if (conseguido) void pedirValoracionAppStore(['primer-objetivo']);
  }, [conseguido]);
  if (!lista) return null;

  const hacer = async (accion: Promise<{ ok: true } | { ok: false; error: string }>) => {
    setEnviando(true);
    const r = await accion;
    if (!r.ok) toast(r.error, { variant: 'error' });
    await recargar();
    setEnviando(false);
    return r.ok;
  };

  return (
    <>
      <Button variant="ghost" full onClick={() => setAbierta(true)} data-testid="mis-objetivos">
        {lista.length === 0 ? 'Ponte un objetivo' : lista.filter((o) => !o.pausado).map((o) => `${o.hechas} de ${o.meta} ${o.periodo === 'semana' ? 'esta semana' : 'este mes'}`).join(' · ') || 'Objetivos en pausa'}
      </Button>
      <Sheet open={abierta} onClose={() => setAbierta(false)} label="Mis objetivos">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h3 className="t-h2" style={{ textAlign: 'center' }}>Mis objetivos</h3>
        <p className="t-meta" style={{ textAlign: 'center' }}>Cuentan tus clases en todos tus estudios. Solo los ves tú.</p>
        {lista.map((o) => (
          <div key={o.hueco} className="card" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="t-card-title" style={{ display: 'block' }}>{nombreDe(o)}</span>
              <span className="t-meta">{o.pausado ? 'En pausa' : o.hechas >= o.meta ? 'Conseguido' : `${o.hechas} de ${o.meta}`}</span>
            </span>
            <Button size="sm" variant="secondary" disabled={enviando} onClick={() => void hacer(pausarObjetivo(studioId, o.hueco, !o.pausado))}>{o.pausado ? 'Seguir' : 'Pausar'}</Button>
            <Button size="sm" variant="ghost" disabled={enviando} onClick={() => void hacer(quitarObjetivo(studioId, o.hueco))}>Quitar</Button>
          </div>
        ))}
        {lista.length < MAX_OBJETIVOS && (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              {(['semana', 'mes'] as const).map((p) => (
                <Button key={p} size="sm" full variant={periodo === p ? 'primary' : 'secondary'} aria-pressed={periodo === p}
                  onClick={() => { setPeriodo(p); setMeta(p === 'semana' ? 2 : 8); }}>
                  {p === 'semana' ? 'Por semana' : 'Por mes'}
                </Button>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
              <Button size="sm" variant="secondary" disabled={meta <= 1} onClick={() => setMeta(meta - 1)}>Menos</Button>
              <span className="t-card-title" aria-live="polite">{nombreDe({ periodo, meta })}</span>
              <Button size="sm" variant="secondary" disabled={meta >= TOPE[periodo]} onClick={() => setMeta(meta + 1)}>Más</Button>
            </div>
            <Button full loading={enviando} onClick={() => void hacer(crearObjetivo(studioId, periodo, meta))}>Añadir objetivo</Button>
          </>
        )}
        </div>
      </Sheet>
    </>
  );
}
