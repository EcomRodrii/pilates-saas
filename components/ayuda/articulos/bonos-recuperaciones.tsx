import Link from 'next/link';
import { AyudaResultado, AyudaAntesDeEmpezar } from '@/components/ayuda/AyudaPasos';

const enlace = { color: 'inherit', textDecoration: 'underline' } as const;
const h2 = { fontSize: 18, fontWeight: 700, margin: '28px 0 12px' } as const;

export default function Contenido() {
  return (
    <>
      <AyudaAntesDeEmpezar>
        Una recuperación es una clase que le debes a un cliente. No es una sesión de bono ni un plan: vive
        aparte, tiene su propia fecha de caducidad y se ve en su ficha.
      </AyudaAntesDeEmpezar>

      <h2 style={{ ...h2, marginTop: 4 }}>Cuándo nace una recuperación</h2>
      <p>Las formas más habituales, y conviene distinguirlas:</p>
      <ul style={{ paddingLeft: 20, lineHeight: 1.7 }}>
        <li><strong>Se la concedes tú</strong> desde su ficha, con el botón «Dar recuperación». Es lo normal cuando avisa de que no puede venir y quieres compensarla.</li>
        <li><strong>Se genera sola</strong> cuando cancela <strong>a tiempo</strong> una clase que tenía por su clase fija, desde su app o desde el mostrador, si su plan le limita las clases por semana. Ahí no se le devuelve sesión de bono, porque no se le había descontado ninguna: la recuperación es la compensación. Sin límite semanal no se crea, porque puede volver a reservar cuando quiera y no le serviría de nada. Y si tienes activado el reparto al cerrar la semana (el punto siguiente), tampoco se crea al cancelar: le llega al cerrarla, y solo si no volvió a usar ese hueco.</li>
        <li><strong>Sola al cerrar la semana</strong>, si activas «Dar recuperaciones solas al cerrar la semana»: a quien canceló a tiempo, o perdió una clase porque el centro cerró (festivo, puente), y no pudo recuperar el hueco. Se abona el lunes siguiente a esa semana, una por clase perdida y solo por los huecos que quedaron sin usar. Solo en planes con límite semanal: con bono se le devuelve la sesión, y sin límite semanal puede volver a reservar cuando quiera. Dura lo que tengas configurado (más abajo) y se cuenta desde el día en que se abona. Se canjea en cualquier otra clase con plaza libre que su plan cubra.</li>
      </ul>
      <p>
        Cancelar una clase normal a tiempo con bono <strong>no</strong> genera recuperación: le devuelve la sesión a
        su bono, que es lo que esperaría. Puedes leer cómo funciona esa ventana en{' '}
        <Link href="/ayuda/reservas/reglas-de-reserva-por-clase" style={enlace}>reglas de reserva</Link>.
      </p>

      <h2 style={h2}>Cuánto duran</h2>
      <p>
        Lo decides tú en <strong>Configuración → Cómo reservan mis clientes</strong>, en la fila «Cancelar y
        recuperar». Tres opciones: al final del mes siguiente (lo que viene puesto), al final de ese mes, o un número de días que elijas.
      </p>
      <p>
        Ese plazo se cuenta desde el <strong>día de la clase que se pierde</strong>: quien cancela en diciembre una
        clase de enero tiene el plazo de enero. Si la clase ya ha pasado, o concedes la recuperación sin clase,
        cuenta desde el día en que la concedes.
      </p>

      <h2 style={h2}>Cuando un caso concreto necesita otra fecha</h2>
      <p>
        Al conceder una recuperación puedes ponerle una <strong>fecha de caducidad propia</strong>, solo para
        esa. Sirve para el caso de siempre: «se va tres meses y vuelve», y no quieres cambiar la política de
        todo el estudio para una persona. Si dejas la fecha en blanco, manda la política.
      </p>
      <p>
        Lo único que no se puede es ponerle una fecha ya pasada: nacería caducada y además ocuparía sitio en su
        cupo.
      </p>

      <h2 style={h2}>Cuántas puede guardar</h2>
      <p>
        De serie, un cliente puede tener <strong>como máximo cuatro recuperaciones vivas a la vez</strong>. Al
        intentar darle una más te avisa y no la crea. Lo cambias en Configuración → Cómo reservan mis clientes →
        Recuperaciones, de 1 a 20. Si bajas el número, quien ya tenga más las conserva; solo no se le da otra
        hasta que baje del tope.
      </p>

      <AyudaResultado>
        Las recuperaciones vivas aparecen en la ficha del cliente, y en Rendimiento, en la pestaña Oportunidades,
        cuando les quedan menos de siete días, para que puedas avisarla antes de que la pierda. También se traen desde tu
        software anterior al{' '}
        <Link href="/ayuda/clientes/importar-clientes" style={enlace}>importar tus datos</Link>.
      </AyudaResultado>
    </>
  );
}
