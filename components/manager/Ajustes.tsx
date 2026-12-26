'use client';

// «Ajustes» de Tentare Manager: el control de acceso con QR del estudio (solo la propietaria), lo de este dispositivo (solo
// en la app de iOS), la ayuda, lo legal y borrar la cuenta. El resto de ajustes del estudio se llevan desde el ordenador.

import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Interruptor } from '@/components/ui/interruptor';
import { useAvisosManager } from '@/components/app-manager/use-avisos-manager';
import { useBloqueoManager } from '@/components/app-manager/BloqueoManager';
import { actualizarFilaStudio } from '@/lib/db/actualizar-studio';
import { supabase } from '@/lib/db/supabase';
import { ErrorGestion, llamar } from '@/lib/gestion/cliente';
import { useManager } from './contexto';
import { HojaAcciones } from './hojas';
import { Cabecera, Pantalla, Seccion } from './piezas';

/** En el navegador, en otra pestaña. En la app se abren dentro, con su «Volver» (`VolverEnApp`). */
const LEGAL = [
  { href: '/soporte', texto: 'Soporte' },
  { href: '/privacidad', texto: 'Política de privacidad' },
  { href: '/terminos', texto: 'Condiciones' },
];

export function Ajustes() {
  const { sesion } = useManager();
  return (
    <Pantalla>
      <Cabecera atras titulo="Ajustes" />
      {sesion.rol === 'PROPIETARIO' && <TuEstudio />}
      <EnEsteDispositivo studioId={sesion.studioId} />
      <Seccion titulo="Ayuda y legal" plana>
        {LEGAL.map(({ href, texto }) => (
          <li key={href}>
            <Link href={href} target="_blank" className="gm-fila gm-fila-boton">
              <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span></span>
              <ChevronRight aria-hidden size={18} className="gm-chevron" />
            </Link>
          </li>
        ))}
      </Seccion>
      <BorrarCuenta />
    </Pantalla>
  );
}

/** El mismo ajuste que «Control de acceso con QR» en la Configuración del panel: sin él no se escanea en ningún sitio. */
function TuEstudio() {
  const { sesion, cambiarSesion } = useManager();
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState(false);

  const cambiar = async (qrAcceso: boolean) => {
    if (guardando) return;
    setGuardando(true);
    setFallo(false);
    // Solo se mueve cuando ya está guardado: con cero filas cambiadas, la base no lo ha dejado.
    const r = await actualizarFilaStudio(supabase, sesion.studioId, { control_acceso_qr: qrAcceso }).catch(() => ({ ok: false }));
    if (r.ok) cambiarSesion({ qrAcceso }); else setFallo(true);
    setGuardando(false);
  };

  return (
    <>
      <Seccion titulo="Tu estudio" plana>
        <li className="gm-fila">
          <span className="gm-fila-centro"><span className="gm-fila-titulo">Control de acceso con QR</span></span>
          <Interruptor on={sesion.qrAcceso} ocupado={guardando} ariaLabel="Control de acceso con QR" onChange={(v) => void cambiar(v)} />
        </li>
      </Seccion>
      {fallo && <p role="alert" className="gm-nota" data-error>No se ha guardado. Vuelve a intentarlo.</p>}
    </>
  );
}

function EnEsteDispositivo({ studioId }: { studioId: string }) {
  const avisos = useAvisosManager(studioId);
  const bloqueo = useBloqueoManager();
  if (!avisos && !bloqueo) return null;
  return (
    <>
      <Seccion titulo="En este dispositivo" plana>
        {avisos && (
          <li className="gm-fila">
            <span className="gm-fila-centro"><span className="gm-fila-titulo">Avisos</span></span>
            <Interruptor on={avisos.activos} ocupado={avisos.ocupado} ariaLabel="Avisos en este dispositivo" onChange={() => void avisos.cambiar()} />
          </li>
        )}
        {bloqueo && (
          <li className="gm-fila">
            <span className="gm-fila-centro"><span className="gm-fila-titulo">{bloqueo.titulo}</span></span>
            <Interruptor on={bloqueo.activo} ocupado={bloqueo.ocupado} ariaLabel={bloqueo.titulo} onChange={() => void bloqueo.cambiar()} />
          </li>
        )}
      </Seccion>
      {avisos?.error && <p role="alert" className="gm-nota" data-error>{avisos.error}</p>}
    </>
  );
}

/**
 * Se pide aquí y lo hace Tentare: la cuenta de quien trabaja en un estudio no se borra sola, porque lleva detrás el
 * estudio (si es la propietaria) o sus clases. `lib/cuenta/borrar-cuenta.ts` es quien lo impide.
 */
function BorrarCuenta() {
  const { sesion, alCaducar } = useManager();
  const [abierta, setAbierta] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<'enviada' | 'fallo' | null>(null);

  const pedir = async () => {
    if (enviando) return;
    setEnviando(true);
    setResultado(null);
    try {
      const res = await llamar('/api/soporte', {
        method: 'POST',
        body: JSON.stringify({ tipo: 'BAJA', mensaje: 'Pido que se borre mi cuenta de Tentare (desde Tentare Manager, Ajustes).' }),
      });
      // `skipped`: el correo no está configurado y no se ha enterado nadie.
      const d = await res.json().catch(() => null) as { ok?: boolean; skipped?: boolean } | null;
      setResultado(res.ok && d?.ok && !d.skipped ? 'enviada' : 'fallo');
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      setResultado('fallo');
    }
    setEnviando(false);
  };

  return (
    <>
      <Seccion titulo="Tu cuenta" plana>
        <li>
          <button type="button" className="gm-fila gm-fila-boton" data-peligro aria-busy={enviando || undefined} onClick={() => setAbierta(true)}>
            <span className="gm-fila-centro"><span className="gm-fila-titulo">Borrar mi cuenta</span></span>
          </button>
        </li>
      </Seccion>
      {resultado === 'enviada' && <p role="status" className="gm-nota">{sesion.rol === 'PROPIETARIO' ? 'Petición enviada. Te escribiremos al correo de tu cuenta.' : 'Petición enviada. Quedará borrada en un mes como máximo y te avisaremos por correo.'}</p>}
      {resultado === 'fallo' && <p role="alert" className="gm-nota" data-error>No se ha podido enviar. Inténtalo otra vez o escribe a soporte@tentare.app.</p>}
      <HojaAcciones
        confirmar
        abierta={abierta}
        titulo="¿Borrar tu cuenta?"
        sub={sesion.rol === 'PROPIETARIO'
          ? `Llevas ${sesion.estudio}: antes hay que decidir qué pasa con el estudio. Te escribiremos al correo de tu cuenta para hacerlo contigo.`
          : `Quedará borrada en un mes como máximo y te avisaremos por correo. Las clases y los registros de ${sesion.estudio} se quedan en el estudio.`}
        acciones={[{ texto: 'Pedir el borrado', peligro: true, alElegir: () => { void pedir(); } }]}
        alCerrar={() => setAbierta(false)}
      />
    </>
  );
}
