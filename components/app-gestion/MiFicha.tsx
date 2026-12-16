'use client';

// Lo que ve quien administra: LA MISMA ficha que ven las clientas, con botones para
// editarla. Escribe con las funciones del panel, así que mandan sus permisos.
import { useState } from 'react';
import Link from 'next/link';
import { Camera, ChevronLeft, LogOut, Pencil, Plus } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { useCore } from '@/lib/core-context';
import { VistaClase, VistaFicha } from '@/components/app-descubrir/Ficha';
import { Interruptor } from '@/components/ui/interruptor';
import { subirFotoClase, subirImagenBienvenida } from '@/lib/portal-storage';
import { fotoPropia } from '@/lib/imagenes-por-defecto';
import { faltaParaSalir, fraseFalta, type ClaseFicha, type FichaEstudio } from '@/lib/descubrir/modelo';

function useFichaPropia(): FichaEstudio {
  const { sesiones, tiposClase, salas, reservas } = useStudio();
  const { studio, instructores } = useCore();
  const ahora = new Date().toISOString();
  const clases: ClaseFicha[] = sesiones
    .filter((s) => !s.cancelada && s.inicio > ahora)
    .sort((a, b) => a.inicio.localeCompare(b.inicio))
    .map((s) => {
      const t = tiposClase.find((x) => x.id === s.tipoClaseId);
      const i = instructores.find((x) => x.id === s.instructorId);
      const ocupadas = reservas.filter((r) => r.sesionId === s.id && (r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA')).length;
      return {
        id: s.id, inicio: s.inicio, fin: s.fin, nombre: t?.nombre ?? 'Clase', foto: t?.fotoUrl ?? null,
        nivel: t?.nivel ?? null, descripcion: t?.descripcion ?? null, instructora: i?.nombre ?? null,
        instructoraFoto: null, sala: salas.find((x) => x.id === s.salaId)?.nombre ?? null,
        aforo: s.aforoMaximo, libres: Math.max(0, s.aforoMaximo - ocupadas), precio: null, abreEl: null,
      };
    });
  return {
    estudio: {
      slug: studio!.slug ?? '', nombre: studio!.nombre, direccion: studio!.direccion ?? null,
      descripcion: studio!.descripcion?.trim() || null, ciudad: studio!.ciudad ?? null, color: null,
      foto: fotoPropia(studio!.imagenBienvenidaUrl, ...tiposClase.map((t) => t.fotoUrl)),
    },
    clases,
  };
}

/** El botón de «cambiar foto» que va encima de una portada. */
function CambiarFoto({ etiqueta, subir }: { etiqueta: string; subir: (a: File) => Promise<string | null> }) {
  const [estado, setEstado] = useState<'listo' | 'subiendo'>('listo');
  const [error, setError] = useState('');
  return (
    <>
      <label className="ges-foto">
        <Camera size={16} strokeWidth={1.75} aria-hidden /> {estado === 'subiendo' ? 'Subiendo…' : etiqueta}
        <input type="file" accept="image/*" disabled={estado === 'subiendo'} onChange={async (e) => {
          const a = e.target.files?.[0];
          e.target.value = '';
          if (!a) return;
          setEstado('subiendo'); setError('');
          const fallo = await subir(a);
          setEstado('listo'); setError(fallo ?? '');
        }} />
      </label>
      {error && <p className="ges-foto-error" role="alert">{error}</p>}
    </>
  );
}

function Textos({ duena, ficha }: { duena: boolean; ficha: FichaEstudio }) {
  const { updateStudio } = useStudio();
  const { estudio } = ficha;
  const [abierto, setAbierto] = useState(false);
  const [f, setF] = useState({ direccion: '', descripcion: '' });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const donde = [estudio.direccion, estudio.ciudad].filter(Boolean).join(', ');

  if (!abierto) {
    return (
      <>
        {donde && <p className="dsc-dir">{donde}</p>}
        {estudio.descripcion && <p className="dsc-dir">{estudio.descripcion}</p>}
        {duena && (
          <button type="button" className="ges-editar" onClick={() => { setF({ direccion: estudio.direccion ?? '', descripcion: estudio.descripcion ?? '' }); setError(''); setAbierto(true); }}>
            <Pencil size={14} strokeWidth={1.75} aria-hidden /> {estudio.descripcion ? 'Editar dirección y presentación' : 'Añadir presentación'}
          </button>
        )}
      </>
    );
  }
  return (
    <form className="ges-form" onSubmit={async (e) => {
      e.preventDefault();
      setOcupado(true); setError('');
      const res = await updateStudio({ direccion: f.direccion.trim(), descripcion: f.descripcion.trim() || null });
      setOcupado(false);
      if (!res.ok) { setError(res.error); return; }
      setAbierto(false);
    }}>
      <label>Dirección<input value={f.direccion} maxLength={160} onChange={(e) => setF((v) => ({ ...v, direccion: e.target.value }))} /></label>
      <label>Presentación<textarea value={f.descripcion} maxLength={400} onChange={(e) => setF((v) => ({ ...v, descripcion: e.target.value }))} /></label>
      {error && <p className="ges-error" role="alert">{error}</p>}
      <div className="ges-dos">
        <button type="button" className="dsc-btn ges-suave" onClick={() => setAbierto(false)}>Descartar</button>
        <button type="submit" className="dsc-btn" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </form>
  );
}

export function MiFicha({ duena, oculta, dia, onDia, onSalir }: {
  duena: boolean; oculta: boolean; dia: string | null; onDia: (d: string) => void; onSalir: () => void;
}) {
  const ficha = useFichaPropia();
  const { studio, instructores } = useCore();
  const { updateStudio } = useStudio();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const falta = faltaParaSalir({ direccion: ficha.estudio.direccion, conEquipo: instructores.some((i) => i.activo), conClases: ficha.clases.length > 0 });

  return (
    <VistaFicha
      ficha={ficha} dia={dia} onDia={onDia}
      hrefClase={(id) => `/app/gestion?v=ver&id=${id}`}
      acciones={(
        <div className="dsc-sobre">
          <span />
          <button type="button" className="dsc-ib" aria-label="Cerrar sesión" onClick={onSalir}><LogOut size={17} strokeWidth={1.75} /></button>
        </div>
      )}
      editar={{
        portada: duena && (
          <CambiarFoto etiqueta="Cambiar portada" subir={async (a) => {
            const s = await subirImagenBienvenida(studio!.id, a);
            if ('error' in s) return s.error;
            const res = await updateStudio({ imagenBienvenidaUrl: s.url });
            return res.ok ? null : res.error;
          }} />
        ),
        arriba: duena && (
          <div className="ges-visible">
            <p>{oculta ? 'No sales en la app: tu página pública está oculta.' : !studio!.visibleEnApp ? 'No sales en la app.' : falta.length ? `Aún no sales en la app. ${fraseFalta(falta)}` : 'Sales en la app. Así te ven.'}</p>
            <Interruptor on={studio!.visibleEnApp} ocupado={ocupado} ariaLabel="Salir en la app Tentare" onChange={async (v) => {
              setOcupado(true); setError('');
              const res = await updateStudio({ visibleEnApp: v });
              setOcupado(false);
              if (!res.ok) setError(res.error);
            }} />
            {error && <p className="ges-error" role="alert">{error}</p>}
          </div>
        ),
        textos: <Textos duena={duena} ficha={ficha} />,
        pieDia: (d) => <Link className="dsc-btn ges-anadir" href={`/app/gestion?v=nueva&fecha=${d}`}><Plus size={18} strokeWidth={1.75} aria-hidden /> Añadir clase</Link>,
      }}
    />
  );
}

export function MiClase({ id, gestionaClases }: { id: string | null; gestionaClases: boolean }) {
  const ficha = useFichaPropia();
  const { sesiones, updateTipoClase } = useStudio();
  const clase = ficha.clases.find((c) => c.id === id) ?? null;
  const tipoId = sesiones.find((s) => s.id === id)?.tipoClaseId ?? null;
  const atras = (
    <div className="dsc-sobre">
      <Link href="/app/gestion" className="dsc-ib" aria-label="Volver"><ChevronLeft size={20} strokeWidth={1.75} /></Link>
    </div>
  );
  if (!clase) return <main className="dsc-hoja">{atras}<p className="dsc-sub">Esa clase ya no está.</p></main>;
  return (
    <VistaClase
      clase={clase} estudio={ficha.estudio} acciones={atras}
      sobreFoto={gestionaClases && tipoId && (
        <CambiarFoto etiqueta="Cambiar foto" subir={async (a) => {
          const s = await subirFotoClase(tipoId, a);
          if ('error' in s) return s.error;
          const res = await updateTipoClase(tipoId, { fotoUrl: s.url });
          return res.ok ? null : res.error;
        }} />
      )}
      pie={(
        <div className="dsc-reservar ges-pie">
          {gestionaClases && tipoId && <Link className="dsc-btn ges-suave" href={`/app/gestion?v=tipo&id=${tipoId}`}>Nombre y texto</Link>}
          <Link className="dsc-btn" href={`/app/gestion?v=clase&id=${clase.id}`}>Hora o cancelar</Link>
        </div>
      )}
    />
  );
}
