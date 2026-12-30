import Link from 'next/link';
import { AyudaCaptura } from '@/components/ayuda/AyudaCaptura';
import { AyudaPaso, AyudaAntesDeEmpezar, AyudaResultado } from '@/components/ayuda/AyudaPasos';
import { PLAN_INFO } from '@/lib/billing/entitlements';
import { COMPLEMENTOS_CORTO, LIMITES_GRATIS, PRECIO_FOUNDING_PAGO } from '@/lib/landing/founding-gratis';
import { TEXTO_BAJAR_DE_PLAN } from '@/lib/billing/texto-bajada-de-plan';

// Capturas reales del alta (27-dic-2026), con un estudio de ejemplo en un servidor local con FOUNDING_GRATIS encendido.
const ENLACE = { color: 'inherit', textDecoration: 'underline' } as const;

export default function Contenido() {
  return (
    <>
      <AyudaAntesDeEmpezar>
        No hace falta tarjeta de crédito ni permanencia. Solo tu correo y el nombre de tu estudio: empiezas gratis en{' '}
        {PLAN_INFO.BASE.nombre}, con todo menos varias sedes (ver <Link href="/ayuda/pagos/prueba-de-7-dias" style={ENLACE}>cómo funciona {PLAN_INFO.BASE.nombre} gratis</Link>).
      </AyudaAntesDeEmpezar>

      <AyudaPaso numero={1} titulo="Entra en tentare.app/crear-estudio y escribe tu correo">
        <p style={{ margin: '0 0 12px' }}>
          Crea una contraseña de 8 caracteres o más: te decimos si sirve mientras la escribes. Te mandamos un código de 6
          cifras; escríbelo en la misma pantalla y sigues. También puedes entrar con Google o, si te sale el botón, con Apple.
        </p>
        <AyudaCaptura
          src="/help/empezar/crear-estudio-paso-1.png"
          alt="Alta de un estudio en Tentare: el correo electrónico y, debajo, entrar con Google"
          caption="Empieza con tu correo."
        />
      </AyudaPaso>

      <AyudaPaso numero={2} titulo="Ponle nombre a tu estudio">
        <p style={{ margin: '0 0 12px' }}>
          El nombre del estudio, que es el que verán tus clientes, y el tuyo. El logo y la dirección son opcionales: puedes
          ponerlos ahora o más tarde, en Configuración.
        </p>
        <AyudaCaptura
          src="/help/empezar/crear-estudio-paso-2.png"
          alt="Nombre del estudio, tu nombre, adjuntar el logo y añadir la dirección, los dos últimos opcionales"
          caption="Con dos nombres ya puedes empezar."
        />
      </AyudaPaso>

      <AyudaPaso numero={3} titulo="Mira con qué plan empiezas y dinos en qué te ayudamos">
        <p style={{ margin: '0 0 12px' }}>
          Empiezas en {PLAN_INFO.BASE.nombre}, gratis {LIMITES_GRATIS}. Si tu estudio pasa de ahí, sigues en el mismo
          plan por {PRECIO_FOUNDING_PAGO} €/mes. Para subir de plan, entra desde la web en Configuración → Plan de Tentare y pulsa
          «Cambiar plan»: no pierdes nada de lo que hayas configurado. {TEXTO_BAJAR_DE_PLAN} En ese plan de pago, {COMPLEMENTOS_CORTO} van aparte, como complementos.
        </p>
        <p style={{ margin: '0 0 12px' }}>
          Después elige en qué te podemos ayudar. Con eso ordenamos lo que ves primero en tu panel. Puedes omitirlo.
        </p>
        <AyudaCaptura
          src="/help/empezar/crear-estudio-paso-3.png"
          alt="«¿Cómo podemos ayudarte?», con diez opciones para elegir las que quieras"
          caption="Elige las que quieras, o ninguna."
        />
      </AyudaPaso>

      <AyudaResultado>
        Entras directo a tu panel, con tu estudio ya creado. Si cierras antes de terminar, al volver a entrar sigues donde
        lo dejaste. El siguiente paso natural es <Link href="/ayuda/empezar/configurar-tu-estudio" style={ENLACE}>configurar los datos de tu estudio</Link>.
      </AyudaResultado>
    </>
  );
}
