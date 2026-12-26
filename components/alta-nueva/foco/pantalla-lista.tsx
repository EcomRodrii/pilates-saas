'use client';

// ─────────────────────────────────────────────────────────────────────────────
// «¡Listo! Tu clase ya está publicada», con el marco del alta: lo que acaba de
// conseguir, el enlace de su app para mandarlo y, al lado, la app de verdad.
//
// Hace lo mismo que `ListoParaReservar` (components/onboarding/), que sigue
// siendo la del Calendario: la lógica es la misma (`useAppLista`). El check
// verde dice que la clase está creada, que es un hecho; el confeti espera a que
// el servidor haya comprobado que un cliente nuevo puede reservar.
// ─────────────────────────────────────────────────────────────────────────────

import { BotonQr } from '@/components/configuracion/dialogo-qr';
import type { useAppLista } from '@/components/onboarding/use-app-lista';
import { rutaApp } from '@/lib/enlaces-estudio';
import { CheckVerde, IconoOk, Pantalla, Titulo } from './piezas-alta';
import type { Paso } from './use-paso';

export function PantallaLista({ paso, app, slug, nombreEstudio, nombreClase, correoEnviado, onSeguir }: {
  paso: Paso;
  app: ReturnType<typeof useAppLista>;
  slug: string;
  nombreEstudio: string;
  nombreClase: string;
  /** El servidor ha mandado (o está mandando) «Ya puedes recibir reservas». */
  correoEnviado: boolean;
  onSeguir: () => void;
}) {
  return (
    <Pantalla paso={paso} onSeguir={onSeguir}>
      <div className="al-hecha al-gran al-con-enlace">
        <CheckVerde />
        <div>
          <Titulo
            sub={app.comprobado
              ? 'Tus clientes entran con su email, sin descargarse nada, y la reservan desde el móvil. Mándales el enlace de tu app: así llega tu primera reserva.'
              : app.finalParrafo}
          >
            {`¡Listo! Tu clase «${nombreClase}» ya está ${app.oculta ? 'creada' : 'publicada'}`}
          </Titulo>
          {app.comprobado && (
            <p className="al-comprobado" data-testid="comprobado-reservar"><IconoOk />Comprobado: un cliente nuevo puede reservar</p>
          )}
        </div>
      </div>
      {app.aviso && <p className="al-gris al-nota al-amarillo" role="note" data-testid="aviso-listo">{app.aviso}</p>}

      <div className="al-junto">
        <p className="al-rot">El enlace de tu app</p>
        {app.puedeCompartirNativo && <button type="button" className="al-btn al-negro al-lleno" onClick={() => void app.compartir()}>Compartir mi enlace</button>}
        <div className="al-url">
          <span title={app.url}>{app.url.replace(/^https?:\/\//, '')}</span>
          <button type="button" className={`al-btn ${app.puedeCompartirNativo ? 'al-claro' : 'al-negro'}`} onClick={() => void app.copiar()}>
            {app.copiado && <IconoOk />}<span aria-live="polite">{app.copiado ? 'Copiado' : 'Copiar'}</span>
          </button>
        </div>
        <div aria-live="assertive">{app.error && <p className="al-pista al-err">{app.error}</p>}</div>
        <div className="al-chips al-reparte">
          <a className="al-btn al-claro al-chico" href={app.enlaceWhatsApp} target="_blank" rel="noopener noreferrer" onClick={app.apuntarWhatsApp}>Mandarlo por WhatsApp</a>
          <BotonQr
            destino="app" url={app.url} slug={slug} estudio={nombreEstudio} nombreEnlace="App de tus clientes" onDescargado={app.apuntarQr}
            claseBoton="al-btn al-claro al-chico"
          />
          <a className="al-btn al-claro al-chico" href={rutaApp(slug)} target="_blank" rel="noopener noreferrer">Abrir mi app</a>
        </div>
      </div>
      <div className="al-junto al-que-cadena">
        <p>Pégalo en tu Instagram, en el grupo de WhatsApp o donde ya hablas con tus clientes. Entran con su email y un código, sin descargarse nada.</p>
        <p>El QR, imprímelo para recepción: al escanearlo, se abre la app de tus clientes.</p>
        {/* Solo si el servidor lo ha mandado de verdad: sale una vez y con el sí. */}
        {correoEnviado && app.comprobado && <p data-testid="aviso-correo-reservas">Te lo mandamos también por correo, con el QR, para tenerlo a mano.</p>}
      </div>
      {/* En claro: lo que toca ahora es mandar el enlace. */}
      <div className="al-nav"><button type="submit" className="al-btn al-claro al-ancho">Ir a mi panel</button></div>
    </Pantalla>
  );
}
