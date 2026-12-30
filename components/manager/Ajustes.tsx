'use client';

// «Configuración» de Tentare Manager para el equipo: lo que se cambia de pie en el estudio, todas las categorías de la
// Configuración del panel, lo de este dispositivo, la ayuda, lo legal y la cuenta. Para el instructor —y con el estudio cerrado, que de él
// no se enseña nada— es «Ajustes»: lo mismo sin el estudio.

import { useInterruptor } from '@/lib/estudio/interruptores-cliente';
import { useEffect, useState } from 'react';
import { ChevronRight, FileText, LifeBuoy, LogOut, ShieldCheck, UserRoundX } from 'lucide-react';
import { Interruptor } from '@/components/ui/interruptor';
import { useAvisosManager } from '@/components/app-manager/use-avisos-manager';
import { useBloqueoManager } from '@/components/app-manager/BloqueoManager';
import { ErrorGestion, llamar } from '@/lib/gestion/cliente';
import Link from './enlace';
import { useManager } from './contexto';
import { ConfirmarSalida } from './ConfirmarSalida';
import { HojaAcciones } from './hojas';
import { seccionesDelEstudio } from './pestanas';
import { Cabecera, Pantalla, Seccion } from './piezas';
import { TuEstudio } from './TuEstudio';
import { FilasDelPanel } from './DelPanel';
import { gruposDeConfiguracion } from '@/lib/gestion/menu-panel';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { hrefDeTarjeta } from '@/lib/configuracion/destino';
import { tarjetaVisible } from '@/lib/configuracion/secciones';
import { EMPUJE } from './recorrido';
import { hayMarcaPanelCompleto } from '@/lib/gestion/panel-completo';

/** En el navegador, en otra pestaña. En la app se abren dentro, con su «Volver» (`VolverEnApp`). */
const LEGAL = [
  { href: '/soporte', texto: 'Soporte', Icono: LifeBuoy },
  { href: '/privacidad', texto: 'Política de privacidad', Icono: ShieldCheck },
  { href: '/terminos', texto: 'Condiciones', Icono: FileText },
];

export function Ajustes() {
  const { sesion, cerrado } = useManager();
  const enApp = useAppManager();
  const delEquipo = sesion.capacidades.equipo && !cerrado;
  const panelMovil = useInterruptor('panelMovil', sesion.studioId);
  // El piloto tiene la Configuración del panel entera en el teléfono: aquí, solo lo que ella no tiene.
  const soloTelefono = delEquipo && panelMovil && hayMarcaPanelCompleto();
  const fila = delEquipo ? 'gm-fila gm-fila-boton gm-fila-ajuste' : 'gm-fila gm-fila-boton';
  // `/configuracion#canjes` pide una sección que aquí no está, y el ancla no llega al servidor: se abre la del panel.
  useEffect(() => {
    const { hash } = window.location;
    if (delEquipo && hash.length > 1) window.location.replace(`/configuracion?seccion=${encodeURIComponent(hash.slice(1))}${hash}`);
  }, [delEquipo]);
  return (
    <Pantalla>
      {soloTelefono ? <Cabecera atras titulo="Este teléfono y tu cuenta" /> : delEquipo ? <Cabecera titulo="Configuración" secciones={seccionesDelEstudio(sesion)} /> : <Cabecera atras titulo="Ajustes" />}
      {delEquipo && !soloTelefono && <TuEstudio />}
      {delEquipo && !soloTelefono && <FilasDelPanel grupos={gruposDeConfiguracion(sesion, enApp)} />}
      <EnEsteDispositivo studioId={sesion.studioId} tiposDeAviso={!enApp && delEquipo && tarjetaVisible('tus-avisos', sesion.rol)} />
      <Seccion titulo="Ayuda y legal" plana>
        {LEGAL.map(({ href, texto, Icono }) => (
          <li key={href}>
            <Link href={href} target="_blank" className={fila}>
              {delEquipo && <Icono aria-hidden size={20} />}
              <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span></span>
              <ChevronRight aria-hidden size={18} className="gm-chevron" />
            </Link>
          </li>
        ))}
      </Seccion>
      <TuCuenta delEquipo={delEquipo} fila={fila} />
    </Pantalla>
  );
}

function EnEsteDispositivo({ studioId, tiposDeAviso }: { studioId: string; tiposDeAviso: boolean }) {
  const avisos = useAvisosManager(studioId);
  const bloqueo = useBloqueoManager();
  if (!avisos && !bloqueo && !tiposDeAviso) return null;
  return (
    <>
      <Seccion titulo="En este dispositivo" plana>
        {avisos && !avisos.sinInstalar && (
          <li className="gm-fila">
            <span className="gm-fila-centro"><span className="gm-fila-titulo">Avisos</span></span>
            <Interruptor on={avisos.activos} ocupado={avisos.ocupado} ariaLabel="Avisos en este dispositivo" onChange={() => void avisos.cambiar()} />
          </li>
        )}
        {/* Elegir cuáles llegan está en la pantalla del panel, que hoy solo tiene la propietaria. */}
        {tiposDeAviso && (
          <li>
            <Link href={hrefDeTarjeta('tus-avisos')} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton gm-fila-ajuste">
              <span className="gm-fila-centro"><span className="gm-fila-titulo">Tipos de aviso</span></span>
              <ChevronRight aria-hidden size={18} className="gm-chevron" />
            </Link>
          </li>
        )}
        {bloqueo && (
          <li className="gm-fila">
            <span className="gm-fila-centro"><span className="gm-fila-titulo">{bloqueo.titulo}</span></span>
            <Interruptor on={bloqueo.activo} ocupado={bloqueo.ocupado} ariaLabel={bloqueo.titulo} onChange={() => void bloqueo.cambiar()} />
          </li>
        )}
      </Seccion>
      {avisos?.sinInstalar && <p className="gm-nota">Para recibir avisos, añade Manager a la pantalla de inicio (Compartir → Añadir a pantalla de inicio) y ábrelo desde ahí.</p>}
      {avisos?.error && <p role="alert" className="gm-nota" data-error>{avisos.error}</p>}
    </>
  );
}

/**
 * Borrarla se pide aquí y lo hace Tentare: la cuenta de quien trabaja en un estudio no se borra sola, porque lleva detrás el
 * estudio (si es la propietaria) o sus clases. `lib/cuenta/borrar-cuenta.ts` es quien lo impide.
 */
function TuCuenta({ delEquipo, fila }: { delEquipo: boolean; fila: string }) {
  const { sesion, alCaducar, salir } = useManager();
  const [saliendo, setSaliendo] = useState(false);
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
        {delEquipo && (
          <li>
            <button type="button" className={fila} onClick={() => setSaliendo(true)}>
              <LogOut aria-hidden size={20} />
              <span className="gm-fila-centro"><span className="gm-fila-titulo">Cerrar sesión</span></span>
            </button>
          </li>
        )}
        <li>
          <button type="button" className={fila} data-peligro aria-busy={enviando || undefined} onClick={() => setAbierta(true)}>
            {delEquipo && <UserRoundX aria-hidden size={20} />}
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
      <ConfirmarSalida abierta={saliendo} alCerrar={() => setSaliendo(false)} salir={salir} />
    </>
  );
}
