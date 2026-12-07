'use client';

// Los tipos de clase (nombre, duración, nivel, descripción y foto), con las mismas
// escrituras que Configuración. Las reglas de dinero no se tocan desde aquí.
import { useState } from 'react';
import Link from 'next/link';
import { useStudio } from '@/lib/studio-context';
import { camposParaGuardar, emptyClaseForm } from '@/lib/configuracion/tipo-clase-form';
import { colorSalaPorDefecto } from '@/components/configuracion/tab-salas';
import { subirFotoClase } from '@/lib/portal-storage';
import { uid } from '@/lib/utils';
import type { NivelClase } from '@/lib/types';
import { Cabecera } from './piezas';

const NIVELES: [NivelClase, string][] = [['TODOS', 'Todos los niveles'], ['PRINCIPIANTE', 'Iniciación'], ['MEDIO', 'Medio'], ['AVANZADO', 'Avanzado']];

export function Clases() {
  const { tiposClase } = useStudio();
  return (
    <main className="dsc-hoja">
      <Cabecera titulo="Clases" volver="/app/gestion" />
      <ul className="ges-lista">
        {tiposClase.map((t) => (
          <li key={t.id}>
            <Link className="ges-fila" href={`/app/gestion?v=tipo&id=${t.id}`}>
              <span><b>{t.nombre}</b><span>{t.duracionMinutos} min · {NIVELES.find(([n]) => n === t.nivel)?.[1]}</span></span>
            </Link>
          </li>
        ))}
      </ul>
      <Link className="dsc-btn" href="/app/gestion?v=tipo">Nuevo tipo de clase</Link>
    </main>
  );
}

export function FormularioTipo({ tipoId }: { tipoId: string | null }) {
  const { tiposClase, addTipoClase, updateTipoClase } = useStudio();
  // El id de una clase nueva se fija al abrir: reintentar no crea dos.
  const [id] = useState(() => tipoId ?? `tc-${uid()}`);
  const tipo = tiposClase.find((t) => t.id === id) ?? null;
  const [f, setF] = useState(() => ({
    nombre: tipo?.nombre ?? '', duracion: String(tipo?.duracionMinutos ?? 60),
    nivel: tipo?.nivel ?? ('TODOS' as NivelClase), descripcion: tipo?.descripcion ?? '',
  }));
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [hecho, setHecho] = useState('');

  const guardar = async () => {
    setError(''); setHecho('');
    const duracionMinutos = Number(f.duracion);
    if (!f.nombre.trim()) { setError('Ponle un nombre.'); return; }
    if (!Number.isInteger(duracionMinutos) || duracionMinutos < 5 || duracionMinutos > 480) { setError('Revisa la duración.'); return; }
    setOcupado(true);
    const cambios = { nombre: f.nombre.trim(), duracionMinutos, nivel: f.nivel, descripcion: f.descripcion.trim() || null };
    const res = tipo
      ? await updateTipoClase(id, cambios)
      : await addTipoClase({
        ...camposParaGuardar({ ...emptyClaseForm(colorSalaPorDefecto(tiposClase.length)), nombre: cambios.nombre }, { modo: 'nueva', reglasDeDinero: false }),
        ...cambios, fotoUrl: null, logoUrl: null,
      }, id);
    setOcupado(false);
    if (!res.ok) { setError(res.error); return; }
    setHecho('Guardado.');
  };

  const foto = async (archivo: File) => {
    setOcupado(true); setError(''); setHecho('');
    const subida = await subirFotoClase(id, archivo);
    if ('error' in subida) { setOcupado(false); setError(subida.error); return; }
    const res = await updateTipoClase(id, { fotoUrl: subida.url });
    setOcupado(false);
    if (!res.ok) { setError(res.error); return; }
    setHecho('Foto cambiada.');
  };

  return (
    <main className="dsc-hoja">
      <Cabecera titulo={tipo ? tipo.nombre : 'Nuevo tipo de clase'} volver="/app/gestion?v=clases" />
      <form className="ges-form" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
        <label>Nombre<input value={f.nombre} maxLength={80} onChange={(e) => setF((v) => ({ ...v, nombre: e.target.value }))} /></label>
        <div className="ges-dos">
          <label>Minutos<input type="number" inputMode="numeric" value={f.duracion} onChange={(e) => setF((v) => ({ ...v, duracion: e.target.value }))} /></label>
          <label>Nivel<select value={f.nivel} onChange={(e) => setF((v) => ({ ...v, nivel: e.target.value as NivelClase }))}>{NIVELES.map(([n, t]) => <option key={n} value={n}>{t}</option>)}</select></label>
        </div>
        <label>Descripción<textarea value={f.descripcion} maxLength={600} onChange={(e) => setF((v) => ({ ...v, descripcion: e.target.value }))} /></label>
        {tipo && (
          <label>Foto de la clase
            {/* eslint-disable-next-line @next/next/no-img-element -- Foto del estudio en Storage. */}
            {tipo.fotoUrl && <img src={tipo.fotoUrl} alt="" style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 14 }} />}
            <input type="file" accept="image/*" disabled={ocupado} onChange={(e) => { const a = e.target.files?.[0]; if (a) void foto(a); }} />
          </label>
        )}
        {error && <p className="ges-error" role="alert">{error}</p>}
        {hecho && <p className="ges-ok" role="status">{hecho}</p>}
        <button type="submit" className="dsc-btn" disabled={ocupado}>{ocupado ? 'Un momento…' : 'Guardar'}</button>
      </form>
    </main>
  );
}
