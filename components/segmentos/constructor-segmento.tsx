'use client';

import { useState } from 'react';
import { Bookmark, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Boton, Campo, Hoja, Renglon, RenglonSelector, Tarjeta, Vacio } from '@/components/movil/piezas';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { MenuAcciones } from '@/components/ui/menu-acciones';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { CampoPersonalizado } from '@/lib/types';
import type { SegmentoCliente, DefinicionSegmento, CondicionSegmento, CampoSegmento, Comparador } from '@/lib/segmentos/tipos';
import { CAMPOS_FIJOS_META } from '@/lib/segmentos/tipos';

const inputCls =
  'w-full rounded-lg border border-border bg-card px-3 py-2 text-[13px] font-medium text-foreground focus:outline-none focus:border-muted-foreground transition-colors';
const selectCls = inputCls + ' appearance-none';

const ETIQUETA_COMPARADOR: Record<Comparador, string> = {
  igual: 'es', distinto: 'no es', mayor_que: 'es mayor que', menor_que: 'es menor que',
  es_verdadero: 'sí', es_falso: 'no',
};

/** Los campos que se ofrecen; uno ya retirado solo si es el de esta condición (segmento guardado). */
function opcionesCampo(camposPersonalizados: CampoPersonalizado[], actual?: CampoSegmento): { valor: CampoSegmento; etiqueta: string }[] {
  const fijos = (Object.keys(CAMPOS_FIJOS_META) as (keyof typeof CAMPOS_FIJOS_META)[])
    .filter(k => !CAMPOS_FIJOS_META[k].oculto || k === actual)
    .map(k => ({ valor: k as CampoSegmento, etiqueta: CAMPOS_FIJOS_META[k].etiqueta }));
  const extra = camposPersonalizados
    .filter(c => c.activo)
    .map(c => ({ valor: `campo_extra:${c.id}` as CampoSegmento, etiqueta: c.etiqueta }));
  return [...fijos, ...extra];
}

function metaDeCampo(campo: CampoSegmento, camposPersonalizados: CampoPersonalizado[]): { tipo: 'numero' | 'booleano' | 'texto'; comparadores: Comparador[]; opciones?: (string | { valor: string; etiqueta: string })[] } {
  if (campo.startsWith('campo_extra:')) {
    const campoId = campo.slice('campo_extra:'.length);
    const def = camposPersonalizados.find(c => c.id === campoId);
    if (!def) return { tipo: 'texto', comparadores: ['igual', 'distinto'] };
    if (def.tipo === 'numero') return { tipo: 'numero', comparadores: ['mayor_que', 'menor_que', 'igual'] };
    if (def.tipo === 'booleano') return { tipo: 'booleano', comparadores: ['es_verdadero', 'es_falso'] };
    return { tipo: 'texto', comparadores: ['igual', 'distinto'], opciones: def.tipo === 'seleccion' ? def.opciones : undefined };
  }
  return CAMPOS_FIJOS_META[campo as keyof typeof CAMPOS_FIJOS_META];
}

function condicionVacia(camposDisponibles: { valor: CampoSegmento }[], camposPersonalizados: CampoPersonalizado[]): CondicionSegmento {
  const primero = camposDisponibles[0]?.valor ?? 'sin_bono_activo';
  // El comparador es del campo: con uno que no lo es, el selector enseñaba uno y se guardaba otro.
  const meta = metaDeCampo(primero, camposPersonalizados);
  return { campo: primero, comparador: meta.comparadores[0], valor: meta.tipo === 'booleano' ? null : '' };
}

function FilaCondicion({
  cond, onChange, onEliminar, camposPersonalizados, movil }: {
  movil?: boolean;
  cond: CondicionSegmento;
  onChange: (c: CondicionSegmento) => void;
  onEliminar: () => void;
  camposPersonalizados: CampoPersonalizado[];
}) {
  const opciones = opcionesCampo(camposPersonalizados, cond.campo);
  const meta = metaDeCampo(cond.campo, camposPersonalizados);

  function cambiarCampo(campo: CampoSegmento) {
    const nuevaMeta = metaDeCampo(campo, camposPersonalizados);
    onChange({ campo, comparador: nuevaMeta.comparadores[0], valor: nuevaMeta.tipo === 'booleano' ? null : '' });
  }

  if (movil) return (
    <Tarjeta>
      <RenglonSelector texto="Dato" valor={cond.campo} alCambiar={v => cambiarCampo(v as CampoSegmento)} opciones={opciones.map(o => ({ valor: o.valor, texto: o.etiqueta }))} />
      <RenglonSelector texto="Condición" valor={cond.comparador} alCambiar={v => onChange({ ...cond, comparador: v as Comparador })} opciones={meta.comparadores.map(c => ({ valor: c, texto: ETIQUETA_COMPARADOR[c] }))} />
      {meta.tipo === 'booleano' ? null : meta.opciones ? (
        <RenglonSelector texto="Valor" vacio="Elige…" valor={String(cond.valor ?? '')} alCambiar={v => onChange({ ...cond, valor: v })} opciones={meta.opciones.map(o => typeof o === 'string' ? { valor: o, texto: o } : { valor: o.valor, texto: o.etiqueta })} />
      ) : (
        <label className="mv-renglon">
          <span data-centro>{meta.tipo === 'numero' ? 'Días' : 'Valor'}</span>
          <input
            className="mv-en-renglon" type={meta.tipo === 'numero' ? 'number' : 'text'} inputMode={meta.tipo === 'numero' ? 'numeric' : undefined} placeholder={meta.tipo === 'numero' ? '30' : 'Escribe…'}
            value={cond.valor === null ? '' : String(cond.valor)} onChange={e => onChange({ ...cond, valor: meta.tipo === 'numero' ? Number(e.target.value) : e.target.value })}
          />
        </label>
      )}
      <button type="button" className="mv-renglon mv-mal" onClick={onEliminar}><span data-centro>Quitar la condición</span></button>
    </Tarjeta>
  );

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <select className={selectCls + ' flex-1 min-w-[180px]'} value={cond.campo} onChange={e => cambiarCampo(e.target.value as CampoSegmento)}>
        {opciones.map(o => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
      </select>

      <select
        className={selectCls + ' w-auto shrink-0'}
        value={cond.comparador}
        onChange={e => onChange({ ...cond, comparador: e.target.value as Comparador })}
      >
        {meta.comparadores.map(c => <option key={c} value={c}>{ETIQUETA_COMPARADOR[c]}</option>)}
      </select>

      {meta.tipo === 'booleano' ? null : meta.opciones ? (
        <select className={selectCls + ' w-40 shrink-0'} value={String(cond.valor ?? '')} onChange={e => onChange({ ...cond, valor: e.target.value })}>
          <option value="">Elige…</option>
          {meta.opciones.map(o => {
            const { valor, etiqueta } = typeof o === 'string' ? { valor: o, etiqueta: o } : o;
            return <option key={valor} value={valor}>{etiqueta}</option>;
          })}
        </select>
      ) : (
        <input
          type={meta.tipo === 'numero' ? 'number' : 'text'}
          className={inputCls + ' w-32 shrink-0'}
          value={cond.valor === null ? '' : String(cond.valor)}
          onChange={e => onChange({ ...cond, valor: meta.tipo === 'numero' ? Number(e.target.value) : e.target.value })}
          placeholder={meta.tipo === 'numero' ? 'días' : 'valor'}
        />
      )}

      <button type="button" onClick={onEliminar} aria-label="Eliminar condición" className="text-muted-foreground hover:text-destructive shrink-0">
        <X size={14} />
      </button>
    </div>
  );
}

/** Modal de listar/crear/editar/borrar segmentos, más el botón "Segmentos" que lo abre. */
export function ConstructorSegmentos({
  segmentos, camposPersonalizados, onCrear, onActualizar, onEliminar, onAplicar, movil,
}: {
  /** En el teléfono: un renglón de ajustes y su hoja. */
  movil?: boolean;
  segmentos: SegmentoCliente[];
  camposPersonalizados: CampoPersonalizado[];
  onCrear: (nombre: string, condiciones: DefinicionSegmento) => Promise<{ ok: boolean; error?: string }>;
  onActualizar: (id: string, changes: { nombre?: string; condiciones?: DefinicionSegmento }) => Promise<{ ok: boolean; error?: string }>;
  onEliminar: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onAplicar: (segmento: SegmentoCliente | null) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [editando, setEditando] = useState<SegmentoCliente | null>(null);
  const [nombre, setNombre] = useState('');
  const [operador, setOperador] = useState<'AND' | 'OR'>('AND');
  const [condiciones, setCondiciones] = useState<CondicionSegmento[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [borrando, setBorrando] = useState<SegmentoCliente | null>(null);

  const opciones = opcionesCampo(camposPersonalizados);

  function empezarNuevo() {
    setEditando(null);
    setNombre('');
    setOperador('AND');
    setCondiciones([condicionVacia(opciones, camposPersonalizados)]);
    setError(null);
  }

  function empezarEdicion(seg: SegmentoCliente) {
    setEditando(seg);
    setNombre(seg.nombre);
    setOperador(seg.condiciones.operador);
    setCondiciones(seg.condiciones.condiciones);
    setError(null);
  }

  async function guardar() {
    if (!nombre.trim()) { setError('Ponle un nombre al segmento'); return; }
    if (condiciones.length === 0) { setError('Añade al menos una condición'); return; }
    setGuardando(true);
    setError(null);
    const def: DefinicionSegmento = { operador, condiciones };
    const res = editando
      ? await onActualizar(editando.id, { nombre: nombre.trim(), condiciones: def })
      : await onCrear(nombre.trim(), def);
    setGuardando(false);
    if (!res.ok) { setError(res.error ?? 'No se ha podido guardar el segmento'); return; }
    setEditando(null);
    setNombre('');
    setCondiciones([]);
  }

  const abrir = () => { setAbierto(true); if (condiciones.length === 0 && !editando) empezarNuevo(); };
  const escribiendo = !!editando || condiciones.length > 0;
  const volver = () => { setEditando(null); setCondiciones([]); setError(null); };
  if (movil) return (
    <>
      <Renglon Icono={Bookmark} texto="Segmentos" valor={segmentos.length || undefined} alPulsar={() => { setAbierto(true); if (segmentos.length === 0) abrir(); }} />
      <Hoja
        grande abierta={abierto} titulo={!escribiendo ? 'Segmentos' : editando ? 'Editar segmento' : 'Nuevo segmento'} alCerrar={() => setAbierto(false)}
        accion={escribiendo ? <button type="button" className="mv-redondo mv-listo" aria-label={editando ? 'Guardar cambios' : 'Crear segmento'} disabled={guardando} onClick={() => void guardar()}><Check size={22} aria-hidden /></button>
          : <button type="button" className="mv-redondo mv-vidrio" aria-label="Nuevo segmento" onClick={empezarNuevo}><Plus size={22} aria-hidden /></button>}
      >
        {escribiendo ? (
          <>
            {error && <p role="alert" className="mv-mal mv-texto-largo">{error}</p>}
            <Campo etiqueta="Nombre"><input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Riesgo de baja" /></Campo>
            <Tarjeta><RenglonSelector texto="Cumple" valor={operador} alCambiar={v => setOperador(v as 'AND' | 'OR')} opciones={[{ valor: 'AND', texto: 'Todas las condiciones' }, { valor: 'OR', texto: 'Alguna condición' }]} /></Tarjeta>
            {condiciones.map((c, i) => (
              <FilaCondicion
                key={i} movil cond={c} camposPersonalizados={camposPersonalizados}
                onChange={nueva => setCondiciones(prev => prev.map((p, idx) => idx === i ? nueva : p))}
                onEliminar={() => setCondiciones(prev => prev.filter((_, idx) => idx !== i))}
              />
            ))}
            <div className="mv-botones">
              <Boton onClick={() => setCondiciones(prev => [...prev, condicionVacia(opciones, camposPersonalizados)])}><Plus size={18} aria-hidden />Añadir condición</Boton>
              {editando && <Boton onClick={() => { onAplicar(editando); setAbierto(false); }}>Aplicar</Boton>}
              {segmentos.length > 0 && <Boton onClick={volver}>Volver a la lista</Boton>}
            </div>
          </>
        ) : segmentos.length === 0 ? <Vacio titulo="Sin segmentos" accion={<Boton onClick={empezarNuevo}>Nuevo segmento</Boton>}>Aún no has creado ningún segmento.</Vacio> : (
          <Tarjeta rayas>
            {segmentos.map(seg => (
              <div key={seg.id} className="mv-renglon">
                <button type="button" data-centro className="mv-plano" onClick={() => { onAplicar(seg); setAbierto(false); }}>
                  <b>{seg.nombre}</b>
                  <small>{seg.condiciones.condiciones.length} {seg.condiciones.condiciones.length === 1 ? 'condición' : 'condiciones'} · {seg.condiciones.operador === 'AND' ? 'todas' : 'alguna'}</small>
                </button>
                <MenuAcciones etiqueta={`Más acciones de ${seg.nombre}`} claseBoton="mv-mas" acciones={[
                  { texto: 'Editar', icono: Pencil, onClick: () => empezarEdicion(seg) },
                  { texto: 'Borrar', icono: Trash2, peligro: true, onClick: () => setBorrando(seg) },
                ]} />
              </div>
            ))}
          </Tarjeta>
        )}
      </Hoja>
      <ConfirmDialog
        open={borrando !== null} onOpenChange={o => { if (!o) setBorrando(null); }} titulo={`¿Borrar el segmento «${borrando?.nombre ?? ''}»?`} textoConfirmar="Borrar" destructivo
        onConfirm={() => { const b = borrando; setBorrando(null); if (b) void onEliminar(b.id); }}
      />
    </>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => { setAbierto(true); if (condiciones.length === 0 && !editando) empezarNuevo(); }}
        className="zona-tactil px-3 py-1.5 rounded-lg text-[12px] font-medium border bg-card text-muted-foreground border-border hover:border-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 shrink-0"
      >
        <Bookmark size={14} /> Segmentos{segmentos.length > 0 ? ` (${segmentos.length})` : ''}
      </button>

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Segmentos de clientes</DialogTitle>
          </DialogHeader>

          {!editando && condiciones.length === 0 && segmentos.length > 0 && (
            <div className="space-y-2 mb-4">
              {segmentos.map(seg => (
                <div key={seg.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                  <button type="button" onClick={() => { onAplicar(seg); setAbierto(false); }} className="text-[13px] font-medium text-foreground text-left flex-1 hover:underline">
                    {seg.nombre}
                    <span className="block text-[11px] text-muted-foreground font-normal">
                      {seg.condiciones.condiciones.length} condición{seg.condiciones.condiciones.length === 1 ? '' : 'es'} · {seg.condiciones.operador}
                    </span>
                  </button>
                  <button type="button" onClick={() => empezarEdicion(seg)} className="text-[11px] text-muted-foreground hover:text-foreground">Editar</button>
                  <button
                    type="button"
                    onClick={async () => { if (confirm(`¿Borrar el segmento "${seg.nombre}"?`)) await onEliminar(seg.id); }}
                    className="text-muted-foreground hover:text-destructive"
                    aria-label={`Borrar ${seg.nombre}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {(editando || condiciones.length > 0) && (
            <div className="space-y-3">
              <input
                className={inputCls}
                placeholder="Nombre del segmento (p. ej. «Riesgo de baja»)"
                value={nombre}
                onChange={e => setNombre(e.target.value)}
              />

              <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                Cumple
                <select className={selectCls + ' w-auto'} value={operador} onChange={e => setOperador(e.target.value as 'AND' | 'OR')}>
                  <option value="AND">todas</option>
                  <option value="OR">alguna</option>
                </select>
                de estas condiciones:
              </div>

              <div className="space-y-2">
                {condiciones.map((c, i) => (
                  <FilaCondicion
                    key={i}
                    cond={c}
                    camposPersonalizados={camposPersonalizados}
                    onChange={nueva => setCondiciones(prev => prev.map((p, idx) => idx === i ? nueva : p))}
                    onEliminar={() => setCondiciones(prev => prev.filter((_, idx) => idx !== i))}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => setCondiciones(prev => [...prev, condicionVacia(opciones, camposPersonalizados)])}
                className="text-[12px] font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
              >
                <Plus size={14} /> Añadir condición
              </button>

              {error && <p className="text-[12px] text-destructive">{error}</p>}

              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => { setEditando(null); setCondiciones([]); setError(null); }}
                  className="text-[12px] text-muted-foreground hover:text-foreground"
                >
                  {segmentos.length > 0 ? 'Volver a la lista' : 'Cancelar'}
                </button>
                <div className="flex items-center gap-2">
                  {editando && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => { onAplicar(editando); setAbierto(false); }}
                    >
                      Aplicar
                    </Button>
                  )}
                  <Button type="button" onClick={guardar} disabled={guardando}>
                    {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear segmento'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {!editando && condiciones.length === 0 && segmentos.length === 0 && (
            <p className="text-[13px] text-muted-foreground">Aún no has creado ningún segmento.</p>
          )}

          {!editando && condiciones.length === 0 && (
            <button
              type="button"
              onClick={empezarNuevo}
              className="mt-3 w-full px-3 py-2 rounded-lg text-[13px] font-medium border border-dashed border-border text-muted-foreground hover:border-muted-foreground hover:text-foreground inline-flex items-center justify-center gap-1.5"
            >
              <Plus size={14} /> Nuevo segmento
            </button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
