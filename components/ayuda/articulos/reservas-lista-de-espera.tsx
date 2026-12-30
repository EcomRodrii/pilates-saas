import Link from 'next/link';
import { AyudaAntesDeEmpezar, AyudaResultado } from '@/components/ayuda/AyudaPasos';

export default function Contenido() {
  return (
    <>
      <AyudaAntesDeEmpezar>
        La lista de espera viene encendida para todo el estudio (Configuración &gt; Cómo reservan mis
        clientes), y cada tipo de clase puede llevarle la contraria: apagarla en unas clases y dejarla en otras
        (ver <Link href="/ayuda/reservas/reglas-de-reserva-por-clase" style={{ color: 'inherit', textDecoration: 'underline' }}>reglas de reserva por tipo de clase</Link>).
      </AyudaAntesDeEmpezar>

      <p>
        Cuando una clase está completa, un cliente que intenta reservar entra en lista de espera en vez de quedarse
        sin plaza. Si más tarde alguien cancela, la plaza no se pierde: se ofrece automáticamente a la primera de la
        lista.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '24px 0 12px' }}>Confirmación instantánea o con plazo</h2>
      <p>
        Por defecto, la primera de la lista pasa a CONFIRMADA al momento en cuanto se libera el hueco. Si tu estudio
        tiene configurado un plazo de aceptación, en vez de confirmarse sola se le abre una oferta con tiempo límite:
        si no la acepta a tiempo, pierde el turno por completo (no pasa al final de la cola) y la plaza se ofrece a
        la siguiente.
      </p>
      <p>
        Se elige en la fila &ldquo;Lista de espera&rdquo;, con una de tres opciones: sin lista de espera, se da a la
        primera al momento, o se le ofrece durante los minutos que pongas.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Si apruebas tú cada reserva</h2>
      <p>
        En las clases donde has elegido aprobar cada reserva a mano, de la lista de espera tampoco sube nadie solo. Cuando
        se libera una plaza, te sale en el panel, en &ldquo;Lo que espera tu visto bueno&rdquo; o en &ldquo;por
        decidir&rdquo; del calendario. Abre la clase y pulsa &ldquo;Ofrecer la plaza libre a la lista de
        espera&rdquo;: es para la primera de la lista que pueda cogerla. Si no pides plan para reservar, o ahora no tienes
        ninguno a la venta, no se comprueba que lo tenga. Mientras tanto, quien espera conserva su puesto y lo que haya
        pagado.
      </p>
      <p>
        Si alguien ya tenía una oferta con plazo, puede aceptarla. Hasta que conteste o se le pase, esa plaza no se ofrece a
        otra persona de la lista ni se la quita una reserva que apruebes. Si apuntas tú a alguien directamente, sí puede
        ocuparla, salvo que tengas activado &ldquo;Guardar la plaza ofrecida mientras corre el plazo&rdquo;.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Qué ve el cliente</h2>
      <p>
        En su portal, una reserva en lista de espera se distingue claramente de una CONFIRMADA. Si tiene una oferta
        de plaza pendiente de aceptar, se le muestra el plazo que le queda.
      </p>

      <AyudaResultado>
        El orden de la lista es de llegada: quien pidió antes la clase, sube antes cuando se libera un hueco. Quien ya
        pagó esa clase va delante, por orden de pago; si entró en la lista al pagar, siempre que no tardara más de 20
        minutos en hacerlo. Si un cliente dice que no le ha llegado su plaza, comprueba primero{' '}
        <Link href="/ayuda/problemas/una-reserva-no-aparece" style={{ color: 'inherit', textDecoration: 'underline' }}>una reserva no aparece</Link>.
      </AyudaResultado>
    </>
  );
}
