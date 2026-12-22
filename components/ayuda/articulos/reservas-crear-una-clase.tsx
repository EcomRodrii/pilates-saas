import Link from 'next/link';
import { AyudaPaso, AyudaAntesDeEmpezar, AyudaResultado } from '@/components/ayuda/AyudaPasos';

// 20-dic-2026: reescrito contra el código desplegado (`formulario-nueva-clase.tsx`,
// `empezar-nueva-clase.tsx`): «Crear clase» empieza por «Una sola vez / Cada semana»
// y el tipo de clase (o «Crear desde cero»), y luego una sola página con «Crear».
// Se quita la captura del 28-ago: enseñaba el formulario anterior («Repetir
// semanalmente») y el menú de entonces. Pendiente de rehacerla en el panel real.
export default function Contenido() {
  return (
    <>
      <AyudaAntesDeEmpezar>
        Necesitas al menos una sala. El tipo de clase puedes crearlo en el mismo momento, y si quieres asignarla a
        alguien, un{' '}
        <Link href="/ayuda/instructores/dar-de-alta-una-instructora" style={{ color: 'inherit', textDecoration: 'underline' }}>instructor dado de alta</Link>{' '}
        (también puedes dejarla «Sin instructor» y asignarlo después).
      </AyudaAntesDeEmpezar>

      <AyudaPaso numero={1} titulo="Pulsa «Crear clase» y elige cómo empiezas">
        <p>
          En el Calendario, el botón &ldquo;Crear clase&rdquo; (en el móvil, el «+» de arriba a la derecha) abre
          &ldquo;Nueva clase&rdquo;. Primero eliges si se repite: &ldquo;Una sola vez&rdquo; (un día concreto: una
          clase suelta, un taller, una extra) o &ldquo;Cada semana&rdquo; (misma hora cada semana; tus clientes pueden
          tenerla como clase fija). Después eliges con qué tipo de clase empiezas —hay un buscador— o &ldquo;Crear
          desde cero&rdquo;, si aún no lo tienes: le pones nombre y duración ahí mismo y se guarda como tipo de clase
          para la próxima vez, con las reglas de reserva de tu estudio.
        </p>
      </AyudaPaso>

      <AyudaPaso numero={2} titulo="Completa cuándo, dónde y con quién">
        <p style={{ margin: 0 }}>
          Todo va en una sola página, en cinco bloques: &ldquo;Actividad&rdquo;, &ldquo;Horario y
          repetición&rdquo;, &ldquo;Sala e instructor&rdquo;, &ldquo;Plazas y reserva&rdquo; y &ldquo;Configuración
          avanzada&rdquo; (las notas para tu equipo). El tipo trae la duración, las plazas y las reglas de reserva;
          lo que cambies aquí vale solo para esta clase. Si la sala o el instructor ya están ocupados a esa hora te
          lo dice antes de crearla, y si cae fuera del horario de tu estudio o en un cierre del centro te lo avisa.
          Una hora que ya ha pasado no se puede crear. Abajo lees lo que vas a crear y pulsas &ldquo;Crear
          clase&rdquo;.
        </p>
      </AyudaPaso>

      <AyudaPaso numero={3} titulo="Si se repite: cada cuánto y hasta cuándo">
        <p>
          En &ldquo;Se repite&rdquo; eliges &ldquo;Cada semana&rdquo;, &ldquo;Cada 2 semanas&rdquo;, &ldquo;Cada
          mes&rdquo; (el mismo día de la semana, por ejemplo el segundo martes) o &ldquo;Personalizada&rdquo; (cada
          varias semanas), marcas los días y, si cada día va a una hora distinta, activas &ldquo;Horario distinto
          según el día&rdquo;. La repetición termina en una fecha, tras un número de clases o &ldquo;Sin fecha de
          fin&rdquo;: se crean los primeros meses y la serie se renueva sola. Si alguna fecha choca con otra clase o
          cae en un cierre del centro, con &ldquo;Resolver&rdquo; cambias solo ese día (hora, sala o instructor) o lo
          omites. Al editar después una clase de la serie eliges si el cambio vale solo para esa, para esa y las
          siguientes o para toda la serie (lo ya dado no se toca), y lo mismo al cancelar, desde el
          &ldquo;⋯&rdquo; de la clase — ver <Link href="/ayuda/reservas/editar-o-cancelar-una-clase" style={{ color: 'inherit', textDecoration: 'underline' }}>editar o cancelar una clase</Link>.
          {' '}Una serie dura las semanas que elijas. Cuando le queda un mes aparece en Resumen para que la renueves (o
          digas que no), y también puedes renovarla cuando quieras desde la propia clase, en su &ldquo;⋯&rdquo; → &ldquo;Renovar serie&rdquo;:
          se alarga la misma clase con su horario, sala, tipo, instructor, aforo y notas, las clases que ya están en
          el calendario no se tocan, los días de cierre del centro se saltan y los clientes con clase fija siguen en su hueco. Si no la renuevas, te avisamos a
          las dos semanas y a la semana del final (y el último día, también por email). Y si prefieres no depender
          de acordarte, marca &ldquo;Renovar sola&rdquo; al renovarla: un mes antes del final se renueva con las mismas
          semanas y te avisa.
        </p>
        <p>
          Las clases de una serie llevan la marca ↻ y, al abrirlas, dicen hasta cuándo se repiten. Y la vista
          &ldquo;Horario&rdquo; (junto a Día y Semana) reúne todas las que se repiten por día de la semana:
          hasta cuándo va cada una, si se renueva sola y cuántos clientes tienen clase fija, con los botones para
          renovarla o dar una clase fija a un cliente sin salir de ahí. Más detalle en{' '}
          <Link href="/ayuda/reservas/clases-que-se-repiten" style={{ color: 'inherit', textDecoration: 'underline' }}>clases que se repiten</Link>.
        </p>
      </AyudaPaso>

      <AyudaResultado>
        La clase aparece en tu Calendario y, si no está oculta, en la app de tus clientes y en tu página de reservas — al momento, sin
        publicar nada aparte.
      </AyudaResultado>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>En el ordenador: ampliarlo o llevarlo en una ventana</h2>
      <p>
        Junto al título «Calendario» hay dos botones pequeños. El de las flechas lo{' '}
        <strong>amplía a toda la pantalla</strong>: esconde el menú y la barra de arriba para que quepan más horas y
        más días; con el mismo botón, o con <strong>Esc</strong>, vuelve a su tamaño. Ese mismo botón lo tienen
        Clientes, Cobros, Informes, Mensajería y Equipo.
      </p>
      <p>
        El otro saca la agenda del día a una <strong>ventana flotante</strong> que se queda a mano mientras vas a
        Clientes, Cobros o cualquier otra pantalla. La mueves arrastrándola por su barra y se queda donde la dejes,
        también si recargas. Desde la propia ventana cambias de día, la pliegas para que solo quede la barra, o pulsas
        una clase para abrirla en el Calendario; con sus flechas la agrandas para ver la semana entera sin que deje de flotar, y con las mismas vuelve a pequeña. Solo aparece en un ordenador, no en el móvil ni en la tablet.
      </p>
    </>
  );
}
