import type { Metadata } from 'next';
import Link from 'next/link';
import { FeatureShell } from '@/components/funcionalidades/FeatureShell';
import { CierreCta, Entradilla, FeatureFaq, Limite, Seccion, Tabla } from '@/components/funcionalidades/bloques';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

const PATH = '/funcionalidades/citas';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
};

const FAQ = [
  {
    q: '¿Las citas ocupan plaza en una clase?',
    a: 'No. Una cita ocupa hueco en la agenda de quien la da, pero no vive en el calendario de clases ni cuenta como aforo.',
  },
  {
    q: '¿Qué pasa si el instructor ya tiene algo a esa hora?',
    a: 'Tentare te lo dice antes de guardar, sea otra cita o una clase. Es el error que más cuesta deshacer porque se descubre con las dos personas en la puerta.',
  },
  {
    q: '¿Se factura una cita de fisioterapia?',
    a: 'No desde Tentare. La fisioterapia está exenta de IVA y la facturación de Tentare no sabe emitir esa exención hoy; emitirla al tipo general sería una factura incorrecta. En esas citas solo se marca «pagado» como apunte, y la factura la haces por tu cuenta.',
  },
  {
    q: '¿Quién ve el precio de una cita?',
    a: 'Solo quien puede ver dinero. Para el resto del equipo la cita existe, pero sin importe.',
  },
  {
    q: '¿Puedo traer mis citas de otro programa?',
    a: 'Sí, el importador las trae. No hay que picarlas una a una.',
  },
];

export default function CitasPage() {
  return (
    <FeatureShell
      path={PATH}
      busqueda="Citas y sesiones individuales para estudios de Pilates y yoga"
      h1={<>La sesión privada, en la misma agenda que tus clases.</>}
      intro={<>Valoraciones iniciales, sesiones privadas, fisioterapia o sesiones online: se apuntan con su duración y su instructor, avisan si hay solape y quedan en el historial del cliente, aparte del calendario de clases de grupo.</>}
      chips={['Privada, evaluación, fisio y online', 'Aviso de solape', 'Estados que no se borran']}
    >
      <Seccion id="problema" titulo="Las clases de grupo se llenan solas. Las citas, no">
        <Entradilla>
          Una valoración inicial o una sesión privada no encajan en un calendario pensado para el aforo de una sala. Por eso
          las citas son otra cosa.
        </Entradilla>
        <p>
          Las clases de grupo se reservan desde el portal. Las citas son para lo demás: la valoración inicial, un fisio, un
          entrenamiento personal, una sesión online. Ocupan hueco en la agenda de quien la da, pero no viven en el
          calendario de clases.
        </p>
      </Seccion>

      <Seccion id="crear" titulo="Qué eliges al apuntar una cita">
        <Tabla
          cabeceras={['Dato', 'Opciones']}
          filas={[
            ['Tipo', 'Privada, evaluación, fisioterapia u online.'],
            ['Duración', '30, 45, 60 o 90 minutos.'],
            ['Quién la da, día y hora', 'El instructor, con aviso si ya tiene otra cita o una clase a esa hora.'],
            ['Precio', 'Opcional, con marca de cobrada. Solo lo ve quien puede ver dinero.'],
          ]}
        />
      </Seccion>

      <Seccion id="estados" titulo="Los estados no se borran">
        <p>
          Una cita está Pendiente cuando la has apuntado, Confirmada cuando el cliente lo ha dicho y Completada al terminar.
          Si no viene, queda como Cancelada o No asistió, y no se borra: saber cuántas se caen es lo que te dice si merece
          la pena seguir ofreciéndolas. En Próximas solo salen las que aún no han pasado.
        </p>
      </Seccion>

      <Seccion id="limites" titulo="Lo que no hace, a propósito">
        <Limite titulo="La fisioterapia no genera factura desde Tentare">
          La fisioterapia está exenta de IVA y hoy la facturación de Tentare no sabe emitir esa exención. En esas citas solo
          se marca «pagado» como apunte y la factura la haces por tu cuenta.
        </Limite>
        <p>
          Para las clases de grupo, con aforo, lista de espera y bonos, mira{' '}
          <Link href="/funcionalidades/reservas-online">reservas online</Link> y el{' '}
          <Link href="/funcionalidades/calendario-y-salas">calendario y las salas</Link>. La guía con pasos está en{' '}
          <Link href="/ayuda/reservas/citas">la ayuda de citas</Link>.
        </p>
      </Seccion>

      <Seccion id="faq" titulo="Preguntas frecuentes">
        <FeatureFaq items={FAQ} />
      </Seccion>

      <CierreCta
        path={PATH}
        titulo="Apunta tu primera valoración"
        body="Crea una cita de evaluación de 45 minutos y mira cómo avisa si el instructor ya tiene otra cosa a esa hora."
      />
    </FeatureShell>
  );
}
