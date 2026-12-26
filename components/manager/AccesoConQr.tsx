'use client';

import { useState } from 'react';
import { QrCode } from 'lucide-react';
import { Interruptor } from '@/components/ui/interruptor';
import { actualizarFilaStudio } from '@/lib/db/actualizar-studio';
import { supabase } from '@/lib/db/supabase';
import { guardarEnLaBase } from '@/lib/gestion/cliente';
import { useManager } from './contexto';

/** El mismo ajuste que «Control de acceso con QR» en la Configuración del panel: sin él no se escanea en ningún sitio. */
export function AccesoConQr() {
  const { sesion, cambiarSesion } = useManager();
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState(false);

  const cambiar = async (qrAcceso: boolean) => {
    if (guardando) return;
    setGuardando(true);
    setFallo(false);
    // Solo se mueve cuando ya está guardado: con cero filas cambiadas, la base no lo ha dejado.
    const r = await guardarEnLaBase(() => actualizarFilaStudio(supabase, sesion.studioId, { control_acceso_qr: qrAcceso }));
    if (r.ok) cambiarSesion({ qrAcceso }); else setFallo(true);
    setGuardando(false);
  };

  return (
    <li className="gm-fila gm-fila-ajuste">
      <QrCode aria-hidden size={20} />
      <span className="gm-fila-centro">
        <span className="gm-fila-titulo">Control de acceso con QR</span>
        {fallo && <span role="alert" className="gm-fila-detalle" data-entero data-error>No se ha guardado. Vuelve a intentarlo.</span>}
      </span>
      <Interruptor on={sesion.qrAcceso} ocupado={guardando} ariaLabel="Control de acceso con QR" onChange={(v) => void cambiar(v)} />
    </li>
  );
}
