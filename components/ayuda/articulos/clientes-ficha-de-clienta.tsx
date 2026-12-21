import Link from 'next/link';
import { AyudaResultado } from '@/components/ayuda/AyudaPasos';

// 20-dic-2026: sin captura. La del 28-ago enseñaba pestañas que ya no están
// («Comunicaciones») y el menú de entonces; las de hoy, de `ficha-clienta.tsx`.
export default function Contenido() {
  return (
    <>
      <p>
        La ficha de un cliente reúne todo lo que hay de ella en un sitio: sus datos, su plan o bono activo, el
        historial de clases a las que ha asistido o faltado, sus pagos y facturas, y las notas que tu equipo va
        dejando sobre su progreso.
      </p>

      <p>
        Arriba tienes sus pestañas: Resumen (su plan o bono, su clase fija y sus recuperaciones), Historia,
        Reservas, Pagos, Salud, Documentos y Datos y permisos. Cada una sale solo a quien puede verla: Pagos, a quien
        ve el dinero del estudio; Salud, a quien puede ver la ficha de salud; y Documentos y Datos y permisos, a
        quien gestiona clientes.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Notas de progreso</h2>
      <p>
        Sirven para dejar constancia de cómo va un cliente sesión a sesión — no son una valoración del cliente,
        son un apunte de seguimiento pensado para que tú o sus instructores retoméis el hilo. Como son datos de
        salud, exigen su consentimiento, y recepción no las ve: ve solo las notas internas.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Ficha de salud: quién la ve</h2>
      <p>
        Si usas la ficha de salud (lesiones, zonas y adaptaciones), es un dato sensible con visibilidad restringida a
        propósito: el propietario ve el detalle de todas; cada instructor, solo el de sus clientes; recepción y
        responsable de sede solo ven el semáforo de color (si hay algo que tener en cuenta o no), nunca el motivo. No es un descuido de la interfaz — es la regla, y
        está igual de protegida en el servidor.
      </p>

      <AyudaResultado>
        Todo lo que ves en la ficha viene de acciones reales (reservas, cobros, notas que ha escrito tu equipo) —
        nada se calcula ni se estima. Relacionado:{' '}
        <Link href="/ayuda/bonos/tipos-de-bono" style={{ color: 'inherit', textDecoration: 'underline' }}>bonos y membresías</Link> y{' '}
        <Link href="/ayuda/instructores/permisos-por-rol" style={{ color: 'inherit', textDecoration: 'underline' }}>permisos por rol</Link>.
      </AyudaResultado>
    </>
  );
}
