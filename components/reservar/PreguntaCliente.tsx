'use client';

// «¿Ya eres cliente?» dentro de la reserva web: solo sale cuando el servidor no crea la ficha sin saberlo (hay fichas del
// estudio que nadie ha reclamado) o cuando esta cuenta ya ha pedido la suya.
import { useState } from 'react';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '@/lib/reservar/botones';
import { marcarPrimeraVez, pedirAcceso } from '@/lib/student/acceso-ficha';
import { CODIGO_CONDICIONES_CAMBIADAS } from '@/lib/clientas/acceso-ficha-reglas';

export function PreguntaCliente({ studioId, estudio, nombre, telefono, versionTexto, pendiente, onPrimeraVez, onCondicionesCambiadas }: {
  studioId: string; estudio: string; nombre: string; telefono: string;
  /** Las condiciones que ya ha aceptado en este formulario. */
  versionTexto: string;
  pendiente: boolean; onPrimeraVez: () => void;
  /** Ya no son las que aceptó: hay que enseñarle las de ahora. */
  onCondicionesCambiadas: (mensaje: string) => void;
}) {
  const [enviada, setEnviada] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  if (pendiente || enviada) {
    return (
      <p role="status" data-testid="solicitud-acceso-enviada" className="mb-3 px-4 py-3 rounded-xl text-sm border border-[var(--portal-line)] text-[var(--portal-ink)]">
        Solicitud enviada. {estudio} tiene que confirmar que eres tú: después verás aquí tu cuota y tus clases.
      </p>
    );
  }

  const soyCliente = async () => {
    if (!nombre.trim()) { setError('Escribe tu nombre para que el estudio te encuentre.'); return; }
    setOcupado(true); setError('');
    const r = await pedirAcceso(studioId, { nombre: nombre.trim(), telefono: telefono.trim() }, versionTexto);
    setOcupado(false);
    if (r.ok) setEnviada(true);
    else if (r.codigo === CODIGO_CONDICIONES_CAMBIADAS) onCondicionesCambiadas(r.error);
    else setError(r.error);
  };

  return (
    <div data-testid="pregunta-cliente" className="mb-3 flex flex-col gap-2">
      <button type="button" disabled={ocupado} onClick={() => void soyCliente()} className={BOTON_PRIMARIO}
        style={{ backgroundColor: 'var(--portal-brand)', color: 'var(--portal-brand-foreground)' }}>
        {ocupado ? 'Enviando…' : 'Ya soy cliente'}
      </button>
      <button type="button" disabled={ocupado} onClick={() => void marcarPrimeraVez(studioId).then(onPrimeraVez)} className={BOTON_SECUNDARIO}>
        Es mi primera vez
      </button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
