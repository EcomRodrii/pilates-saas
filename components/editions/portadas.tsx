import type { EdicionRegistrada } from '@/lib/editions/registro';

// Las cubiertas del archivo, dibujadas con CSS (nada que descargar): cada edición, en su dirección de arte.
export function Portada({ edicion: e }: { edicion: EdicionRegistrada }) {
  return (
    <div className="fe-revista-portada" data-portada={e.portada} aria-hidden="true">
      {e.portada === '2027' ? (
        <>
          <span className="fe-portada-anillo fe-portada-anillo--a" />
          <span className="fe-portada-anillo fe-portada-anillo--b" />
          <span className="fe-portada-cifra">2027</span>
        </>
      ) : (
        <span className="fe-portada-cifra">26</span>
      )}
      <span className="fe-portada-cab fe-mono">{e.marca} · Nº {String(e.numero).padStart(2, '0')}</span>
      <span className="fe-portada-lema">{e.lema}</span>
    </div>
  );
}
