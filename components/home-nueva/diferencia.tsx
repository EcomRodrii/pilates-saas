import Link from 'next/link';
import { Check } from 'lucide-react';
import { DIFERENCIA } from './contenido';

// «La diferencia Tentare» (fundador, 25-dic-2026), justo debajo de los logos. Seis momentos de la misma clienta, en orden: por eso es una
// lista ordenada. Cada pieza dibuja lo que enseña el producto y va oculta a los lectores de pantalla: lo mismo está escrito debajo.

const { piezas: P } = DIFERENCIA;

function Persona() {
  return <span className="lf-persona"><i>{P.persona.iniciales}</i>{P.persona.nombre}</span>;
}

function Pieza({ paso }: { paso: (typeof DIFERENCIA.pasos)[number]['id'] }) {
  switch (paso) {
    case 'prueba':
      return (
        <div className="lf-ficha">
          <p className="lf-ficha-nota">{P.prueba.titulo}</p>
          <p className="lf-ficha-grande">{P.prueba.clase}</p>
          <p className="lf-ficha-fila"><span>{P.prueba.cuando}</span><span>{P.prueba.plazas}</span></p>
          <p className="lf-ficha-boton">{P.prueba.boton}</p>
        </div>
      );
    case 'reserva': {
      const [antes, despues] = P.reserva.otras;
      const bloque = (c: { hora: string; clase: string; con: string; plazas: string }, color: string) => (
        <div className={`lf-bloque lf-bloque--${color}`}><p><b>{c.hora}</b> {c.clase}<span>{c.plazas}</span></p><p>{c.con}</p></div>
      );
      return (
        <div className="lf-bloques">
          {bloque(antes, 'barre')}
          <div className="lf-bloque lf-bloque--reformer lf-bloque--suya">
            <p><b>{P.reserva.hora}</b> {P.reserva.clase}<span>{P.reserva.plazas}</span></p>
            <p>{P.reserva.con}</p>
            <Persona />
          </div>
          {bloque(despues, 'yoga')}
        </div>
      );
    }
    case 'plan':
      return (
        <ul className="lf-ficha lf-filas">
          {P.plan.map((p, i) => <li key={p.nombre} className={i === 0 ? 'lf-fila--elegida' : undefined}><b>{p.nombre}</b><span>{p.precio}</span></li>)}
        </ul>
      );
    case 'pago':
      return (
        <div className="lf-ficha">
          <Persona />
          <ul className="lf-filas">
            {P.pago.map(p => <li key={p.mes}><b>{p.mes}</b><span>{p.importe}</span><em><Check size={14} strokeWidth={2.6} />Cobrado</em></li>)}
          </ul>
        </div>
      );
    case 'mensaje':
      return (
        <div className="lf-mensaje">
          <p className="lf-ficha lf-regla"><b>{P.mensaje.regla}</b><span>{P.mensaje.estado}</span><i /></p>
          <p className="lf-burbuja">{P.mensaje.texto}</p>
        </div>
      );
    case 'equipo':
      return (
        <ul className="lf-ficha lf-filas">
          {P.equipo.map(e => (
            <li key={e.nombre}><b>{e.nombre}</b><span>{e.clases} clases</span><s style={{ width: `${Math.round((e.clases / P.equipo[0].clases) * 100)}%` }} /></li>
          ))}
        </ul>
      );
  }
}

export function Diferencia() {
  return (
    <section id="diferencia" className="lf-diferencia" aria-labelledby="lf-diferencia-t">
      <div className="lf-diferencia-cab">
        <h2 id="lf-diferencia-t">
          <span className="lf-diferencia-etiqueta">{DIFERENCIA.etiqueta}</span>{' '}
          {DIFERENCIA.titulo[0]} <br className="lf-salto" />{DIFERENCIA.titulo[1]}
        </h2>
        <div>{DIFERENCIA.texto.map(t => <p key={t}>{t}</p>)}</div>
      </div>
      <ol className="lf-pasos">
        {DIFERENCIA.pasos.map(p => (
          <li key={p.id} className="lf-paso">
            <div className="lf-paso-pieza" aria-hidden="true"><Pieza paso={p.id} /></div>
            <h3>{p.titulo}</h3>
            <p>{p.texto}</p>
            <Link className="lf-enlace-funcion" href={p.enlace.href}>{p.enlace.texto}</Link>
          </li>
        ))}
      </ol>
      <p className="lf-ejemplos">{DIFERENCIA.ejemplo}</p>
    </section>
  );
}
