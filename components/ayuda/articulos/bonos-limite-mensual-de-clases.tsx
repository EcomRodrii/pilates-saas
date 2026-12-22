import Link from 'next/link';
import { AyudaPaso, AyudaResultado } from '@/components/ayuda/AyudaPasos';

export default function Contenido() {
  return (
    <>
      <p>
        Si una cuota incluye varias clases, puedes limitar cuántas reserva cada cliente durante el mes. El máximo
        mensual es opcional y se puede combinar con el máximo semanal; cuando no lo activas, la cuota conserva su
        comportamiento actual.
      </p>

      <AyudaPaso numero={1} titulo="Abre o crea una cuota mensual">
        <p>
          En el panel, ve a <strong>Membresías → Catálogo</strong>, pestaña <strong>Cuotas</strong>, y crea una cuota o edita una existente. El
          máximo mensual solo aparece en planes de tipo <strong>Cuota</strong> con renovación mensual.
        </p>
      </AyudaPaso>

      <AyudaPaso numero={2} titulo="Activa el máximo y escribe el número de clases">
        <p>
          En los límites de reserva, activa <strong>Máximo por mes</strong> e indica un número mayor que cero. Si también
          activas <strong>Máximo por semana</strong>, se tienen que cumplir los dos límites.
        </p>
      </AyudaPaso>

      <h2>Qué cuenta como una clase del mes</h2>
      <p>
        Cuenta el mes natural, en hora de Madrid, y solo las clases de los tipos que cubre esa cuota. Se cuentan las
        reservas confirmadas, la asistencia y las ausencias marcadas; las clases canceladas no cuentan. Una clase que
        todavía espera aprobación no consume el límite hasta que se confirma.
      </p>
      <p>
        El mismo límite se comprueba al reservar desde el portal o la app, al aceptar una oferta de la lista de espera
        y cuando Tentare promociona una plaza. Así, el cliente no recibe una plaza que ya superaría su cuota.
      </p>

      <h2>Plazas fijas y recuperaciones</h2>
      <p>
        De serie, las plazas fijas quedan fuera del máximo mensual: son un hueco semanal ya concedido y se le reserva también la quinta semana. Si prefieres que se pare en el máximo, en la cuota elige «Se para en su máximo»: se le reservan las primeras clases del mes hasta llegar a él, solo para lo que se reserve desde que lo actives. Una recuperación tampoco
        permite reservar por encima del máximo mensual. Si el límite se alcanza, el cliente puede elegir otra clase el
        mes siguiente o consultar contigo si necesita un plan distinto.
      </p>

      <AyudaResultado>
        Este ajuste limita las reservas de la cuota, no cambia su precio ni la fecha de renovación. Para revisar las
        demás reglas, consulta{' '}
        <Link href="/ayuda/bonos/crear-un-plan" style={{ color: 'inherit', textDecoration: 'underline' }}>cómo crear un plan</Link>{' '}
        y las <Link href="/ayuda/reservas/reglas-de-reserva-por-clase" style={{ color: 'inherit', textDecoration: 'underline' }}>reglas de reserva</Link>.
      </AyudaResultado>
    </>
  );
}
