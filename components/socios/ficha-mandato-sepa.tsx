'use client';

// F2 (B2.10) — Domiciliación SEPA de la socia: IBAN + referencia de mandato + fecha
// de firma. Con mandato VIGENTE, sus recibos pendientes entran en la remesa 19.14.
//
// El IBAN se guarda cifrado y el panel solo conoce sus 4 últimos dígitos
// (2-oct-2026). Al editar un mandato, el campo del IBAN sale vacío: si se deja
// así, se conserva el guardado y solo cambian la referencia y la fecha.

import { useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { Apartado, Boton, Campo, Hoja, Renglon, RenglonMas, Tarjeta } from '@/components/movil/piezas';
import { validarIBAN } from '@/lib/sepa-19-14';
import { Landmark, Pencil, Trash2 } from 'lucide-react';

const inputCls = 'w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring';
const labelCls = 'text-xs font-semibold text-muted-foreground mb-1.5 block';

function isoHoy(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

export function FichaMandatoSepa({ socioId }: { socioId: string }) {
  const movil = usePanelMovil();
  const { mandatosSepa, ponerMandato, quitarMandato } = useStudio();
  const mandato = mandatosSepa.find(m => m.socioId === socioId && m.estado === 'VIGENTE');
  const [editando, setEditando] = useState(false);
  const [iban, setIban] = useState('');
  const [ref, setRef] = useState('');
  const [firma, setFirma] = useState(isoHoy());
  const [evTipo, setEvTipo] = useState<'PAPEL_FIRMADO_ARCHIVADO' | 'ELECTRONICO_CONSERVADO'>('PAPEL_FIRMADO_ARCHIVADO');
  const [evRef, setEvRef] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  function abrir() {
    setIban('');
    setRef(mandato?.refMandato ?? '');
    setFirma(mandato?.fechaFirma?.slice(0, 10) ?? isoHoy());
    setEvRef('');
    setErr(null);
    setEditando(true);
  }

  async function guardar() {
    if (guardando) return;
    const conservaIban = !!mandato && !iban.trim();
    if (!conservaIban && !validarIBAN(iban)) { setErr('IBAN no válido.'); return; }
    if (!ref.trim() || !firma) { setErr('Falta la referencia del mandato o la fecha de firma.'); return; }
    if (evRef.trim() && evRef.trim().length < 3) { setErr('Indica dónde conservas el mandato firmado (carpeta, expediente o id de la firma).'); return; }
    setGuardando(true);
    try {
      const res = await ponerMandato(socioId, iban, ref.trim(), firma, !evRef.trim() ? undefined : { tipo: evTipo, referencia: evRef.trim() });
      if (!res.ok) { setErr(res.error); return; }
      setEditando(false);
      setErr(null);
    } finally {
      setGuardando(false);
    }
  }

  async function quitar() {
    if (!mandato) return;
    const res = await quitarMandato(mandato.id);
    if (!res.ok) setErr(res.error);
  }

  if (movil) return (
    <Apartado titulo="Domiciliación SEPA">
      <Tarjeta>
        {mandato ? (
          <RenglonMas
            de="Mandato SEPA" texto={`IBAN ····${mandato.ibanUltimos4}`}
            nota={<>Mandato {mandato.refMandato} · firmado {mandato.fechaFirma.slice(0, 10).split('-').reverse().join('/')}<br />Entra en la remesa del banco (cuaderno 19.14).</>}
            acciones={[{ texto: 'Editar', icono: Pencil, alElegir: abrir }, { texto: 'Quitar', icono: Trash2, peligro: true, alElegir: () => void quitar() }]}
          />
        ) : <Renglon Icono={Landmark} texto="Añadir mandato SEPA" nota="Para domiciliar sus cobros por remesa bancaria" alPulsar={abrir} />}
      </Tarjeta>
      {err && !editando && <p role="alert" className="mv-texto-largo mv-mal">{err}</p>}
      <Hoja
        abierta={editando} grande titulo="Mandato SEPA" alCerrar={() => { if (!guardando) setEditando(false); }}
        accion={<Boton className="mv-boton mv-listo" onClick={() => void guardar()} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>}
      >
        <Campo etiqueta="IBAN del cliente" ayuda={mandato ? `El guardado acaba en ${mandato.ibanUltimos4}: déjalo vacío para conservarlo.` : undefined}>
          <input value={iban} onChange={e => setIban(e.target.value)} autoComplete="off" placeholder="ES00 0000 0000 0000 0000 0000" />
        </Campo>
        <Campo etiqueta="Referencia del mandato"><input value={ref} onChange={e => setRef(e.target.value)} placeholder="MND-001" /></Campo>
        <Campo etiqueta="Fecha de firma"><input type="date" value={firma} onChange={e => setFirma(e.target.value)} /></Campo>
        <Campo etiqueta="Mandato firmado">
          <select value={evTipo} onChange={e => setEvTipo(e.target.value as typeof evTipo)}>
            <option value="PAPEL_FIRMADO_ARCHIVADO">En papel, archivado</option>
            <option value="ELECTRONICO_CONSERVADO">Electrónico, conservado</option>
          </select>
        </Campo>
        <Campo etiqueta="Dónde lo conservas (recomendado)"><input value={evRef} onChange={e => setEvRef(e.target.value)} placeholder="Archivador 2026 / carpeta / id de firma" maxLength={300} /></Campo>
        {err && <p role="alert" className="mv-texto-largo mv-mal">{err}</p>}
      </Hoja>
    </Apartado>
  );

  return (
    <div className="border border-border rounded-xl p-5">
      <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
        <Landmark size={15} className="text-muted-foreground shrink-0" /> Domiciliación SEPA
      </p>

      {mandato && !editando ? (
        <>
          <p className="text-xs text-muted-foreground mt-1">
            IBAN ····{mandato.ibanUltimos4} · mandato <span className="font-mono">{mandato.refMandato}</span> · firmado {mandato.fechaFirma.slice(0, 10).split('-').reverse().join('/')}
          </p>
          <p className="text-[11px] text-success mt-1">Entra en la remesa del banco (cuaderno 19.14).</p>
          {err && <p className="text-xs font-medium text-destructive mt-1">{err}</p>}
          <div className="flex gap-2 mt-3">
            <button onClick={abrir} className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-border text-muted-foreground hover:text-foreground">Editar</button>
            <button onClick={quitar} className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-border text-muted-foreground hover:text-destructive">Quitar</button>
          </div>
        </>
      ) : editando ? (
        <div className="space-y-3 mt-3">
          <div>
            <label className={labelCls}>IBAN del cliente</label>
            <input
              className={inputCls} value={iban} onChange={e => setIban(e.target.value)} autoComplete="off"
              placeholder={mandato ? `El guardado acaba en ${mandato.ibanUltimos4}: déjalo vacío para conservarlo` : 'ES00 0000 0000 0000 0000 0000'}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Referencia del mandato</label>
              <input className={inputCls} value={ref} onChange={e => setRef(e.target.value)} placeholder="MND-001" />
            </div>
            <div>
              <label className={labelCls}>Fecha de firma</label>
              <input type="date" className={inputCls} value={firma} onChange={e => setFirma(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Mandato firmado</label>
              <select className={inputCls} value={evTipo} onChange={e => setEvTipo(e.target.value as typeof evTipo)}>
                <option value="PAPEL_FIRMADO_ARCHIVADO">En papel, archivado</option>
                <option value="ELECTRONICO_CONSERVADO">Electrónico, conservado</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Dónde lo conservas (recomendado)</label>
              <input className={inputCls} value={evRef} onChange={e => setEvRef(e.target.value)} placeholder="Archivador 2026 / carpeta / id de firma" maxLength={300} />
            </div>
          </div>
          {err && <p className="text-xs font-medium text-destructive">{err}</p>}
          <div className="flex gap-2">
            <button onClick={guardar} disabled={guardando} className="text-xs font-bold px-4 py-2 rounded-lg text-primary-foreground bg-primary hover:brightness-95 disabled:opacity-60">{guardando ? 'Guardando…' : 'Guardar mandato'}</button>
            <button onClick={() => setEditando(false)} className="text-xs font-semibold px-4 py-2 rounded-lg border border-border text-muted-foreground hover:text-foreground">Cancelar</button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground mt-1 mb-3">Sin mandato. Añádelo para domiciliar sus cobros por remesa bancaria.</p>
          <button onClick={abrir} className="text-xs font-bold px-4 py-2 rounded-lg text-primary-foreground bg-primary hover:brightness-95">Añadir mandato SEPA</button>
        </>
      )}
    </div>
  );
}
