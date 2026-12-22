import Link from 'next/link';
import { AyudaResultado } from '@/components/ayuda/AyudaPasos';

// Verificado contra: components/membresias/contratadas.tsx (cifras, filtros, detalle y acciones),
// components/membresias/gestion-membresia.tsx (diálogos de asignar, cambiar y dar de baja, compartidos con la ficha),
// lib/membresias/contratadas.ts (estados y «Próximo cobro») y lib/billing/alta-bajas.ts (un bono convive con la cuota).

const titulo = { fontSize: 18, fontWeight: 700, margin: '28px 0 12px' } as const;
const lista = { margin: '0 0 20px', paddingLeft: 22, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, lineHeight: 1.6 } as const;

export default function Contenido() {
  return (
    <>
      <p>
        En el menú, <strong>Membresías</strong> tiene dos partes: <strong>Catálogo</strong>, donde defines las cuotas,
        bonos y clases sueltas que vendes, y <strong>Clientas con plan</strong>, donde ves la que tiene cada cliente. Cambiar
        una tarifa del catálogo no cambia lo que ya contrataron.
      </p>

      <h2 style={titulo}>Qué ves en Clientas con plan</h2>
      <ul style={lista}>
        <li>Arriba, cuántas están <strong>En vigor</strong>, cuántas <strong>Requieren atención</strong> (pago pendiente, bono agotado, vencida o con baja programada), cuántas están <strong>En pausa</strong> y cuántas cuotas <strong>Renuevan en 7 días</strong>.</li>
        <li>Una fila por membresía: cliente, tarifa, estado, lo que le queda y su <strong>próximo cobro</strong>.</li>
        <li>Filtros por estado, buscador por cliente o tarifa y selector de tipo (cuotas, bonos o clases sueltas).</li>
      </ul>

      <h2 style={titulo}>El próximo cobro</h2>
      <p>
        Una cuota se renueva el día siguiente al último día cubierto, al precio de su tarifa. Si la cobra Stripe, pone
        «Lo cobra Stripe». Un bono, una clase suelta, una cortesía o una cuota con la baja programada no tienen cobro
        siguiente.
      </p>

      <h2 style={titulo}>Qué puedes hacer desde una fila</h2>
      <p>
        Al pulsarla se abre su detalle, con sus recibos y su historial. Las acciones son las mismas que en la ficha del
        cliente y avisan de lo que pasa antes de confirmar:
      </p>
      <ul style={lista}>
        <li><strong>Cambiar de tarifa</strong> o <strong>Asignar otra</strong>: cada opción dice si sustituye a su cuota o se suma a ella. Un bono o una clase suelta se suman: no cancelan su cuota ni cambian su próximo cobro. Para sustituir una cuota, elige otra cuota.</li>
        <li><strong>Pausar</strong> y <strong>Reanudar</strong>: <Link href="/ayuda/bonos/pausar-la-membresia" style={{ color: 'inherit', textDecoration: 'underline' }}>cómo funciona una pausa</Link>.</li>
        <li><strong>Reactivar</strong> una membresía cancelada. Si ya caducó, usa <strong>Asignar otra</strong>.</li>
        <li><strong>Cambiar fecha de renovación</strong> de una cuota que no cobra Stripe.</li>
        <li><strong>Dar de baja</strong>: al final del periodo pagado o en el momento. Si tiene sesiones sin usar o recibos pendientes, se dice antes.</li>
      </ul>
      <p>
        Con <strong>Asignar membresía</strong> eliges un cliente y le asignas una tarifa del catálogo, con su matrícula
        o como cortesía si tu rol lo permite.
      </p>

      <h2 style={titulo}>Quién la ve</h2>
      <p>
        Clientas con plan enseña saldos, deudas y recibos: la ven la propietaria y recepción, como la pestaña «Pagos» de la
        ficha. Gerencia e instructores ven el Catálogo, pero no Clientas con plan.
      </p>

      <AyudaResultado>
        Si buscas a todos los clientes de una tarifa concreta, en el Catálogo pulsa la cifra de cuántos la tienen: se
        abre Clientas con plan filtrada por esa tarifa.
      </AyudaResultado>
    </>
  );
}
