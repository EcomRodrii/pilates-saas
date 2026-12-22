import Link from 'next/link';
import { AyudaAntesDeEmpezar, AyudaResultado } from '@/components/ayuda/AyudaPasos';

// 20-dic-2026: sin captura. La del 28-ago enseñaba el formulario y el menú de
// entonces; los campos se comprobaron contra `formulario-editar-clase.tsx`.
export default function Contenido() {
  return (
    <>
      <AyudaAntesDeEmpezar>
        Editar y cancelar viven en el mismo sitio: abre la clase desde el Calendario para las dos acciones.
      </AyudaAntesDeEmpezar>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '24px 0 12px' }}>Editar una clase</h2>
      <p>
        Al tocar una clase en el Calendario se abre su ficha, y en su &ldquo;⋯&rdquo;, &ldquo;Editar esta clase&rdquo; abre
        &ldquo;Editar clase&rdquo;, con las mismas secciones que al crearla: &ldquo;Qué clase&rdquo; (el tipo),
        &ldquo;Cuándo&rdquo; (fecha, hora de inicio y de fin), &ldquo;Dónde y con quién&rdquo; (sala, instructor y
        plazas) y las notas. Si la sala o el instructor ya están ocupados a esa hora, no te deja guardar hasta que
        cambias la hora, la sala o el instructor.
      </p>
      <p>
        Si la clase forma parte de una serie recurrente, al guardar eliges &ldquo;Guardar solo esta clase&rdquo; o
        &ldquo;Guardar esta y las siguientes&rdquo;. Para cancelar pasa lo mismo, también en el &ldquo;⋯&rdquo; de la
        clase: &ldquo;Cancelar esta clase&rdquo; quita solo esa, y &ldquo;Cancelar esta y las siguientes&rdquo;, esa y
        las que vienen detrás. Si antes de esa clase quedan otras por dar, tienes además &ldquo;Guardar toda la
        serie&rdquo; y &ldquo;Cancelar toda la serie&rdquo;. Una clase que ya ha empezado no se cancela ni se borra: su asistencia es la historia
        de tus clientes.
      </p>
      <p>
        &ldquo;Guardar esta y las siguientes&rdquo; no guarda al pulsarlo: antes te enseña qué va a pasar. Cuántas
        clases cambian y desde qué fecha, qué cambia (hora, sala, instructor&hellip;), cuántas reservas confirmadas
        se ven afectadas y a cuántos clientes se avisará (una vez a cada una, aunque cambien varias de sus clases),
        qué clientes tienen clase fija en esas clases, quién está en lista de espera y qué reservas se hicieron
        con una recuperación. Solo se guarda —y se avisa— cuando confirmas. Si cambias únicamente el aforo o las
        notas, no se avisa a nadie.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Cancelar una clase</h2>
      <p>
        Al cancelar, la clase se marca como cancelada y cada cliente con una reserva CONFIRMADA en ella recibe un
        aviso. Por defecto recuperan además la sesión en su bono; si prefieres que no, desactiva &ldquo;Devolver la
        sesión al cancelar una clase entera&rdquo; en Configuración &gt; Cómo reservan mis clientes. Ese mismo
        ajuste decide qué pasa cuando una clase se cancela sola por no llegar al mínimo de asistentes o por un cierre
        del centro.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Qué NO cambia sola</h2>
      <p>
        Editar la hora de una clase no reordena su lista de espera ni fuerza nuevas reglas de antelación sobre
        reservas que ya existían — esas reglas se comprueban al reservar, no otra vez después. Tampoco avisa a la
        gente en lista de espera: solo se avisa a quien tiene la plaza confirmada.
      </p>

      <AyudaResultado>
        Cada cliente con reserva ve el cambio o la cancelación en su portal, con su notificación correspondiente. Si
        crees que a alguien no le ha llegado el aviso, revisa{' '}
        <Link href="/ayuda/problemas/no-llega-un-email" style={{ color: 'inherit', textDecoration: 'underline' }}>no llega un email</Link>.
      </AyudaResultado>
    </>
  );
}
