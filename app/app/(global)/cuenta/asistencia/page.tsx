'use client';

// «Asistencia» dentro de la app, como la referencia: preguntas frecuentes plegables y cómo escribirnos.
// Lo que dice es lo mismo que /soporte (la URL pública que pide el App Store).
import { ChevronDown } from 'lucide-react';
import { Marco } from '@/components/app-global/Marco';
import { LEGAL } from '@/lib/legal-info';

const PREGUNTAS: [string, string][] = [
  ['¿Quién gestiona mis reservas y pagos?', 'Tus reservas, bonos, cuotas y pagos los gestiona tu estudio. Para cambiar una reserva, pedir una devolución o consultar una clase, escríbele desde su pantalla con «Mensaje».'],
  ['La app falla o no puedo entrar', `Escríbenos a ${LEGAL.email} con el correo de tu cuenta, el nombre del estudio, qué estabas intentando hacer, el modelo de teléfono y la hora aproximada. No envíes contraseñas ni códigos de acceso.`],
  ['¿Cómo borro mi cuenta?', 'En la app: Perfil → Privacidad y datos → Borrar mi cuenta de Tentare. Se borra al momento. Cada estudio conserva tu ficha y lo que la ley le obliga a guardar, como facturas y pagos.'],
  ['¿Y los datos que tiene mi estudio?', 'Pídeselo en Perfil → Privacidad y datos → Solicitar la eliminación de mis datos. La solicitud le llega a tu estudio, que la gestiona en un plazo máximo de 30 días.'],
];

export default function Asistencia() {
  return (
    <Marco titulo="Asistencia" volver="/app/cuenta" activa="cuenta" estado="listo" reintentar={() => {}}>
      <p>Queremos acompañarte en cada paso.</p>
      <h2>Preguntas frecuentes</h2>
      <div className="gl-preguntas">
        {PREGUNTAS.map(([pregunta, respuesta]) => (
          <details key={pregunta}>
            <summary>{pregunta}<ChevronDown size={18} aria-hidden /></summary>
            <p>{respuesta}</p>
          </details>
        ))}
      </div>
      <a className="gl-boton" href={`mailto:${LEGAL.email}`}>Escribir a soporte</a>
    </Marco>
  );
}
