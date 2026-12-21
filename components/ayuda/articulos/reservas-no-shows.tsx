import Link from 'next/link';
import { AyudaAntesDeEmpezar, AyudaResultado } from '@/components/ayuda/AyudaPasos';

export default function Contenido() {
  return (
    <>
      <AyudaAntesDeEmpezar>
        Esto describe el comportamiento por defecto. La penalización económica de la sección final solo aplica si
        tu estudio la ha activado explícitamente.
      </AyudaAntesDeEmpezar>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '24px 0 12px' }}>Cómo se marca un no-show</h2>
      <p>
        Cada noche se cierran las clases del día. En una clase en la que se pasa lista, la reserva que nadie marcó
        como asistida pasa a «no vino» marcada por el sistema: es un «sin comprobar», no algo que haya visto una
        persona. En una clase sin lista, toda reserva confirmada cuenta como asistida. También puedes marcar «no
        vino» a mano desde la lista de asistentes de la clase.
      </p>
      <p>
        Si corriges una asistencia, manda tu corrección. Un «no vino» que quitas se queda quitado: ni el cierre de
        la noche ni el marcado automático lo vuelven a cambiar. Una asistencia que quitas por error no vuelve a
        marcarse sola; si al terminar el día nadie la ha vuelto a marcar, el cierre la deja como «sin comprobar», que
        nunca se cobra en una clase sin lista. Cada corrección queda en el historial de cambios, con quién la hizo y
        cuándo.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Cancelación tardía</h2>
      <p>
        Cada tipo de clase tiene su propia ventana de cancelación: cancelar dentro de ese margen antes del inicio se
        cuenta como tardía, igual que un no-show, a efectos de si el bono se devuelve o no.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Penalización económica (opcional)</h2>
      <p>
        Si tu estudio la ha activado, un no-show o una cancelación tardía puede generar un cargo a la tarjeta
        guardada del cliente — con cobro automático o pendiente de tu aprobación, según cómo lo hayas configurado.
        De serie solo se cobra el «no vino» que marca alguien de tu equipo: el que deja el cierre de la noche porque
        nadie pasó lista no se cobra, salvo que actives «Cobrar también si nadie pasa lista». Si quitas un «no vino»
        cuyo cargo ya tenía recibo o estaba cobrado, el recibo no se anula solo: te avisamos para que lo resuelvas en
        Cobros.
        Los que esperan tu aprobación aparecen en Resumen, en «Lo que espera tu visto bueno», con el nombre del
        cliente y el importe: se aprueban ahí mismo con «Aprobar y cobrar». Si se corta la conexión a mitad, puedes
        volver a pulsarlo: un cargo que ya entró no se cobra dos veces.
        No se cobra nunca sin que el cliente haya aceptado antes las condiciones que incluyen esa penalización.
        Una clase que cancela el propio estudio (por ejemplo, por mínimo de asistentes no alcanzado) nunca genera
        penalización a nadie.
      </p>

      <AyudaResultado>
        Un no-show no bloquea al cliente para reservar de nuevo — es un registro en su historial, no una
        restricción automática. Si un cobro por penalización falla, sigue el mismo camino que cualquier otro cobro:
        ver <Link href="/ayuda/pagos/cobros-fallidos" style={{ color: 'inherit', textDecoration: 'underline' }}>cobros fallidos</Link>.
      </AyudaResultado>
    </>
  );
}
