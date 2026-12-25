import { Check, X } from 'lucide-react';
import { HERO } from './contenido';
import { Foto } from './foto';

// La escena del héroe (fundador, 25-dic-2026): la foto en el centro y, alrededor, el producto en cristal: el calendario del panel, la reserva
// en la app y un cobro. Son dibujos y no capturas para que el cristal deje ver el fondo y se lean también en el móvil; los textos y la
// disposición son los de las pantallas reales (el calendario del panel y «Reserva» de la app). Van ocultos a los lectores de pantalla.

const { semana, app, cobro } = HERO;

export function EscenaHeroe() {
  return (
    <div className="lf-escena">
      <div className="lf-escena-chica"><Foto nombre="heroe" sizes="(max-width: 720px) 362px, 600px" prioridad /></div>

      <div className="lf-cristal lf-escena-semana" aria-hidden="true">
        {semana.map(d => (
          <div key={d.dia} className="lf-dia-col">
            <p>{d.dia} <b className={d.hoy ? 'lf-dia-hoy' : undefined}>{d.numero}</b></p>
            {d.clases.map(([hora, clase, plazas]) => (
              <div key={hora} className={`lf-hueco lf-hueco--${clase.toLowerCase()}`}>
                <p><b>{hora}</b><span>{plazas}</span></p>
                <p>{clase}</p>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="lf-cristal lf-escena-app" aria-hidden="true">
        <i className="lf-app-isla" />
        <p className="lf-app-titulo"><X size={13} strokeWidth={2.4} />{app.titulo}</p>
        <div className="lf-app-tarjeta">
          <b>{app.clase}</b>
          <p>{app.cuando}<span>{app.con}</span></p>
        </div>
        <div className="lf-app-tarjeta">
          <b>{app.sitio}</b>
          <div className="lf-app-sala">
            {app.puestos.map((estado, i) => <span key={i} className={`lf-reformer lf-reformer--${estado}`}><i />{i + 1}</span>)}
          </div>
        </div>
        <p className="lf-app-boton">{app.boton}</p>
      </div>

      <div className="lf-cristal lf-escena-cobro" aria-hidden="true">
        <i>{cobro.iniciales}</i>
        <p><b>{cobro.nombre}</b><span>{cobro.plan}</span></p>
        <p><b>{cobro.importe}</b><em><Check size={13} strokeWidth={2.8} />{cobro.estado}</em></p>
      </div>
    </div>
  );
}
