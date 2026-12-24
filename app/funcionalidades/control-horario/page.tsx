import type { Metadata } from 'next';
import Link from 'next/link';
import { FeatureShell } from '@/components/funcionalidades/FeatureShell';
import { CierreCta, Entradilla, FeatureFaq, Limite, Rejilla, Seccion, Tabla } from '@/components/funcionalidades/bloques';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

const PATH = '/funcionalidades/control-horario';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
};

const FAQ = [
  {
    q: '¿Es lo mismo que el control de asistencia de los clientes?',
    a: 'No. La asistencia dice quién de tus clientes vino a la clase. El control horario dice cuándo trabajó cada instructor: su jornada, si hay contrato, y cada clase que dio, con la hora a la que empezó.',
  },
  {
    q: '¿Mis instructores autónomos tienen que fichar?',
    a: 'No pueden: a una instructora marcada como autónoma no se le abre jornada. Sus horas son las de las clases que da y se le paga siempre por clases, liquide como liquide el estudio.',
  },
  {
    q: '¿Qué pasa si una instructora se olvida de empezar la clase?',
    a: 'La clase termina sola a su hora. Si no la empezó ni pasó lista, al día siguiente su pantalla de Hoy le pregunta si la dio: a su hora, con otro horario o no la dio. Tiene 14 días para contestar.',
  },
  {
    q: '¿Puedo corregir una jornada o una clase?',
    a: 'Sí. Toda corrección pide un motivo y queda en el historial de la clase quién cambió qué.',
  },
  {
    q: '¿Sirve para presentar el registro de jornada ante una inspección?',
    a: 'Tentare registra entrada, salida y clases, y exporta el mes clase a clase en CSV con la hora real. Qué tienes que conservar y durante cuánto tiempo es una cuestión laboral: confírmalo con tu gestoría o tu asesoría laboral.',
  },
  {
    q: '¿Y si mis instructores no usan la app?',
    a: 'Las clases sin confirmar se pagan por su horario, pero bloquean la confirmación de la liquidación hasta saber si se dieron. Si sabes que sí se dieron, «Dar por dadas» las confirma de una vez.',
  },
];

export default function ControlHorarioPage() {
  return (
    <FeatureShell
      path={PATH}
      busqueda="Control horario y fichaje de instructores de Pilates y yoga"
      h1={<>Cuánto ha trabajado cada instructor, sin hoja aparte.</>}
      intro={<>Las contratadas fichan su jornada desde su app. Cada instructor empieza su clase con un toque y Tentare anota la hora real. Al final de mes, el desglose clase a clase sale en CSV para tu gestoría.</>}
      chips={['Entrada y salida desde la app', 'Hora real de cada clase', 'CSV mensual para la gestoría']}
    >
      <Seccion id="problema" titulo="Dos preguntas distintas: cuándo trabajó y qué clases dio">
        <Entradilla>
          Un instructor con contrato tiene una jornada. Un instructor autónomo solo tiene clases. Mezclarlo en una hoja de
          cálculo es lo que hace que la liquidación del mes no cuadre.
        </Entradilla>
        <p>
          Tentare separa las dos cosas. La <strong>jornada</strong> es la entrada y la salida, el registro que se exige en
          España a quien tiene contrato. La <strong>clase</strong> es si se dio y a qué hora empezó. No es la asistencia de
          tus clientes: es el control horario de tu equipo.
        </p>
      </Seccion>

      <Seccion id="relacion" titulo="Primero dices cómo trabaja cada instructor">
        <p>
          En Equipo, en Liquidaciones, cada instructor tiene su relación con el estudio. Las tres opciones se comportan
          distinto:
        </p>
        <Tabla
          cabeceras={['Relación', 'Qué hace en la app', 'Cómo se le paga']}
          filas={[
            ['Contratada', 'Ficha entrada y salida. Si empieza una clase sin haber fichado, Tentare le ficha la entrada y se lo dice. Las clases dentro de su jornada cuentan como dadas sin hacer nada.', 'Según el criterio del estudio: por clases o por horas fichadas.'],
            ['Autónoma', 'No ficha jornada y no puede. Sus horas son las de las clases que da.', 'Siempre por clases, liquide como liquide el estudio.'],
            ['Sin definir', 'Puede fichar si quiere y sus clases se controlan igual.', 'Como hasta ahora.'],
          ]}
        />
      </Seccion>

      <Seccion id="clase" titulo="Un toque para empezar la clase. Y nada más">
        <Rejilla
          columnas={3}
          items={[
            { titulo: 'Empezar', body: 'En su pantalla de Hoy, desde 15 minutos antes, aparece «Empezar clase». Un toque y queda anotada la hora. Pasar lista también cuenta.' },
            { titulo: 'Terminar', body: 'No tiene que hacer nada: la clase termina sola a su hora. Si acabó antes, pulsa «Terminé antes» y pone la hora.' },
            { titulo: 'Si se olvida', body: 'Al día siguiente le pregunta «¿Diste esta clase?». Tiene 14 días para responder.' },
          ]}
        />
      </Seccion>

      <Seccion id="revision" titulo="Lo que te llega a ti, marcado">
        <p>
          En Equipo, en Tiempo trabajado, ves las jornadas y las clases de cada instructor del mes. Lo que pide tu atención
          sale señalado:
        </p>
        <Tabla
          cabeceras={['Marca', 'Qué significa', 'Qué pasa con el pago']}
          filas={[
            ['Sin confirmar', 'Terminó sin haberla empezado ni pasado lista.', 'Se paga por su horario, pero su liquidación no se confirma hasta saber si la dio.'],
            ['Dijo no darla', 'La instructora indicó que no la dio.', 'No se paga. Puedes revisarla y corregirla si sí se dio.'],
            ['Fuera de jornada', 'Una contratada dio la clase sin la jornada abierta.', 'Corriges su jornada para que el registro cuadre.'],
            ['Empezó tarde', 'Se ve en cada clase y en el total del mes.', 'Se paga el horario entero y el retraso solo se enseña.'],
          ]}
        />
        <p>
          Si prefieres pagar lo que duró de verdad, en Liquidaciones cambias «Cada clase dada se paga por» a «lo que duró».
          Ese ajuste lo cambia solo la propietaria. Lo que una contratada ficha por encima de las horas de su contrato se
          enseña como horas de más, sin pagarse aparte.
        </p>
      </Seccion>

      <Seccion id="limites" titulo="Lo que conviene saber antes">
        <Limite titulo="Las clases anteriores al 22 de septiembre de 2026 no se preguntan">
          Se pagan como siempre, por su horario. Cambiar un criterio no toca las liquidaciones ya confirmadas o pagadas; las
          que siguen en borrador se recalculan con «Recalcular».
        </Limite>
        <p>
          Más sobre cómo se calculan las horas de contrato y la equivalencia mensual en{' '}
          <Link href="/ayuda/instructores/horas-y-contrato">la ayuda de horas y contrato</Link> y, paso a paso, en{' '}
          <Link href="/ayuda/instructores/control-horario">la guía de control horario</Link>. Para las tarifas y la
          disponibilidad de cada instructor, mira <Link href="/funcionalidades/gestion-de-instructoras">gestión de instructores</Link>.
        </p>
      </Seccion>

      <Seccion id="faq" titulo="Preguntas frecuentes">
        <FeatureFaq items={FAQ} />
      </Seccion>

      <CierreCta
        path={PATH}
        titulo="Empieza con un instructor"
        body="Marca su relación con el estudio, deja que empiece su primera clase desde la app y mira el mes en Tiempo trabajado."
      />
    </FeatureShell>
  );
}
