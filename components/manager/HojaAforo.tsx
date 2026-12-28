'use client';

// Las plazas de UNA clase, desde su lista. Si el cambio deja reservas por encima o supera la sala, el servidor lo dice y
// hay que pulsar otra vez: nunca se cancela ni se mueve a nadie.

import { useState } from 'react';
import { FilaTexto, FormularioDeHoja, Grupo } from './formulario';
import { HojaCompleta } from './hojas';
import { cambiarAforoClaseGestionCliente } from '@/lib/gestion/cliente';
import { aforoValido, textoConfirmarAforo, textoTrasAforo } from '@/lib/gestion/clase-reglas';

export function HojaAforo({ clase, alCerrar, alGuardar, alCaducar }: {
  clase: { sesionId: string; titulo: string; aforo: number } | null;
  alCerrar: () => void; alGuardar: (texto: string) => void; alCaducar: () => void;
}) {
  const [valor, setValor] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<{ texto: string; ocupadas: number } | null>(null);
  const [guardando, setGuardando] = useState(false);
  // Se rellena al abrir; mientras está abierta no la pisa la lista, que se refresca sola.
  const [abiertaDe, setAbiertaDe] = useState<string | null>(null);
  const clave = clase?.sesionId ?? null;
  if (clave !== abiertaDe) {
    setAbiertaDe(clave);
    if (clase) { setValor(String(clase.aforo)); setError(null); setConfirmar(null); setGuardando(false); }
  }

  async function guardar() {
    if (!clase || guardando) return;
    const aforo = valor.trim() === '' ? NaN : Number(valor);
    if (!aforoValido(aforo)) { setError('Escribe un número de plazas entre 1 y 500.'); return; }
    setGuardando(true);
    setError(null);
    const r = await cambiarAforoClaseGestionCliente({ sesionId: clase.sesionId, aforo, ...(confirmar ? { aceptadas: confirmar.ocupadas } : {}) });
    setGuardando(false);
    if (!r.ok) {
      if (r.sesionCaducada) { alCaducar(); return; }
      if (r.requiereConfirmacion) { setConfirmar({ texto: textoConfirmarAforo(r.requiereConfirmacion), ocupadas: r.requiereConfirmacion.ocupadas }); return; }
      setError(r.error);
      return;
    }
    alGuardar(textoTrasAforo(r));
    alCerrar();
  }

  return (
    <HojaCompleta abierta={clase != null} corta titulo="Aforo de esta clase" alCerrar={alCerrar} sub={<p className="gm-hoja-sub">{clase?.titulo}</p>}>
      <FormularioDeHoja boton={confirmar ? 'Guardar igualmente' : 'Guardar'} guardando={guardando} error={error} alEnviar={() => void guardar()}>
        <Grupo>
          <FilaTexto
            nombre="Plazas" primero inputMode="numeric" pattern="[0-9]*" autoComplete="off" value={valor}
            alCambiar={(v) => { setValor(v.replace(/\D/g, '')); setError(null); setConfirmar(null); }}
          />
        </Grupo>
        {confirmar && <p className="gm-aviso" role="alert">{confirmar.texto}</p>}
        <p className="gm-pie">Solo cambia esta clase. Si es de una serie, las demás siguen igual.</p>
      </FormularioDeHoja>
    </HojaCompleta>
  );
}
