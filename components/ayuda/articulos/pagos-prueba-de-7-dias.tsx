import Link from 'next/link';
import { AyudaResultado } from '@/components/ayuda/AyudaPasos';
import { PLAN_INFO } from '@/lib/billing/entitlements';
import { COMPLEMENTOS_DE_PAGO, GRATIS_MARGEN_DIAS, GRATIS_RESERVAS_MES, PRECIO_FOUNDING_PAGO } from '@/lib/landing/founding-gratis';
import { MARGEN_DIAS_ANTERIOR } from '@/lib/billing/plan-gratis';

// Desde el 15-oct-2026 no hay prueba de 7 días: Founding Studio es gratis
// (decisión del fundador; reglas en lib/billing/plan-gratis.ts). El artículo
// conserva su dirección (`pagos/prueba-de-7-dias`) porque lo enlazan el panel
// (lib/ayuda/pantallas.ts) y otros artículos. Las cifras salen de la misma
// fuente que /precios (lib/landing/founding-gratis.ts).
export default function Contenido() {
  return (
    <>
      <p>
        Al crear tu estudio empiezas en {PLAN_INFO.BASE.nombre}, gratis, sin tarjeta y con el portal web instalable
        con tu marca. El plan gratis no incluye varias sedes. Se mantiene gratis mientras el uso no supere{' '}
        {GRATIS_RESERVAS_MES} reservas en los últimos 30 días.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '24px 0 12px' }}>Qué pasa si te pasas</h2>
      <p>
        Si te pasas, sigues en {PLAN_INFO.BASE.nombre} por {PRECIO_FOUNDING_PAGO} € al mes, con
        IVA incluido y sin tope de clientes ni de reservas. En ese plan de pago, {COMPLEMENTOS_DE_PAGO} van aparte,
        como complementos. Te avisamos al acercarte al límite y, si lo superas, tienes{' '}
        {GRATIS_MARGEN_DIAS} días para elegir un plan de pago desde Suscripción si lo superas desde el 1 de diciembre
        de 2026; para excesos anteriores se mantienen {MARGEN_DIAS_ANTERIOR} días. Si no lo eliges, se cierra el panel,
        pero el portal de tus clientes sigue funcionando.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Cómo se cuentan</h2>
      <p>
        Se cuentan las reservas de clases de los últimos 30 días, no las del mes natural. Las canceladas, de la lista de
        espera y pendientes de aprobación no cuentan; las de plaza fija sí. Si hay más de un estudio gratis de la misma
        propietaria, se suman.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Tus datos se quedan</h2>
      <p>
        Si el panel se cierra, no se borra nada: tus clases, clientes y configuración siguen ahí en cuanto eliges
        plan.
      </p>

      <AyudaResultado>
        No hay letra pequeña: sin tarjeta, nada se cobra hasta que eliges un plan.
        Relacionado: <Link href="/ayuda/empezar/crear-tu-cuenta" style={{ color: 'inherit', textDecoration: 'underline' }}>crear tu cuenta</Link>.
      </AyudaResultado>
    </>
  );
}
