'use client';

// «Asistencia» dentro de la app, como la referencia: preguntas frecuentes plegables y cómo escribirnos.
// Lo que dice es lo mismo que /soporte (la URL pública que pide el App Store).
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { Marco } from '@/components/app-global/Marco';
import { useCuentaGlobal } from '@/components/app-global/useCuentaGlobal';
import { LEGAL } from '@/lib/legal-info';

const PREGUNTAS: [string, string][] = [
  ['¿Quién gestiona mis reservas y pagos?', 'Tus reservas, bonos, cuotas y pagos los gestiona tu estudio. Para cambiar una reserva, pedir una devolución o consultar una clase, escríbele desde su pantalla con «Mensaje».'],
  ['La app falla o no puedo entrar', `Escríbenos a ${LEGAL.email} con el correo de tu cuenta, el nombre del estudio, qué estabas intentando hacer, el modelo de teléfono y la hora aproximada. No envíes contraseñas ni códigos de acceso.`],
];

// Borrar la cuenta y pedir a un estudio que borre sus datos son cosas distintas, y cada una tiene su control. Aquí solo
// se lleva hasta él: lo que pasa al confirmar lo explica esa pantalla, que es la que lo sabe.
export default function Asistencia() {
  const { cuenta } = useCuentaGlobal();
  const estudios = cuenta && cuenta !== 'error' ? cuenta.estudios : [];
  const flecha = <ChevronDown size={18} aria-hidden />;
  return (
    <Marco titulo="Asistencia" volver="/app/cuenta" activa="cuenta" estado="listo" reintentar={() => {}}>
      <p className="gl-intro">Queremos acompañarte durante todo el proceso y ayudarte en cada paso.</p>
      <h2>Preguntas frecuentes</h2>
      <div className="gl-preguntas">
        {PREGUNTAS.map(([pregunta, respuesta]) => (
          <details key={pregunta} open>
            <summary>{pregunta}{flecha}</summary>
            <p>{respuesta}</p>
          </details>
        ))}
        <details open>
          <summary>¿Cómo borro mi cuenta de Tentare?{flecha}</summary>
          <p>En Cuenta, en «Configuración». No es lo mismo que pedir a un estudio que borre tus datos.</p>
          <p><Link href="/app/cuenta/borrar" className="gl-enlace">Ir a «Borrar mi cuenta»</Link></p>
        </details>
        <details open>
          <summary>¿Cómo pido a mi estudio que borre mis datos?{flecha}</summary>
          <p>En «Privacidad y datos» de ese estudio, con «Solicitar la eliminación de mis datos». La solicitud le llega al estudio y no borra tu cuenta de Tentare.</p>
          {estudios.map((e) => (
            <p key={e.slug}><Link href={`/portal/${encodeURIComponent(e.slug)}/perfil/privacidad`} className="gl-enlace">Privacidad y datos en {e.nombre}</Link></p>
          ))}
          {cuenta === 'error' && <p>No hemos podido cargar tus estudios. Entra en tu estudio y abre Perfil, «Privacidad y datos».</p>}
        </details>
      </div>
      <a className="gl-boton" href={`mailto:${LEGAL.email}`}>Escribir a soporte</a>
    </Marco>
  );
}
