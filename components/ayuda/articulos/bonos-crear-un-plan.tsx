import Link from 'next/link';
import { AyudaPaso, AyudaResultado } from '@/components/ayuda/AyudaPasos';
import { AyudaPlataformas } from '@/components/ayuda/AyudaPlataformas';

// Sin captura desde el 13-sep: la que había era de Configuración → Planes y
// tarifas, pantalla que se quitó al dejar las tarifas solo en Paquetes. Mejor
// ninguna imagen que una de una pantalla que ya no existe.
export default function Contenido() {
  return (
    <>
      <AyudaPaso numero={1} titulo="Ve a Membresías">
        <AyudaPlataformas
          escritorio={<p>En el menú de la izquierda, <strong>Membresías</strong>.</p>}
          movil={<p>Pulsa el botón de menú de la barra de abajo (<strong>Abrir el menú</strong>) y elige <strong>Membresías</strong>.</p>}
        />
        <p style={{ marginTop: 10 }}>
          Se abre en <strong>Catálogo</strong> (debajo, en el menú, según tu permiso, también salen Clientas con plan, Tarjeta regalo y Productos de la caja), con tus tarifas, que puedes filtrar por Cuotas, Bonos y Clases sueltas, y el botón <strong>Crear tarifa</strong> para una nueva.
        </p>
      </AyudaPaso>

      <AyudaPaso numero={2} titulo="Elige el tipo y complétalo">
        <p style={{ margin: 0 }}>
          Primero el tipo —Cuota, Bono de sesiones o Clase suelta, ver{' '}
          <Link href="/ayuda/bonos/tipos-de-bono" style={{ color: 'inherit', textDecoration: 'underline' }}>tipos de bono</Link>—; luego nombre, precio, sesiones, caducidad o cada cuánto se cobra según el tipo, y en qué clases vale.
        </p>
      </AyudaPaso>

      <AyudaPaso numero={3} titulo="Opcional: limita las clases de una cuota mensual">
        <p style={{ margin: 0 }}>
          En una cuota mensual puedes activar <strong>Máximo por semana</strong>, <strong>Máximo por mes</strong> o los
          dos. El límite mensual cuenta el mes natural y solo las clases que cubre esa cuota. De serie, las plazas fijas no lo
          consumen; si eliges «Se para en su máximo» en la cuota, se reservan solo hasta llegar a él.{' '}
          <Link href="/ayuda/bonos/limite-mensual-de-clases" style={{ color: 'inherit', textDecoration: 'underline' }}>Ver cómo se cuenta el máximo mensual</Link>.
        </p>
      </AyudaPaso>

      <AyudaResultado>
        En cuanto lo guardas con «Disponible para vender» encendido (viene así), el plan ya está disponible para
        asignar a un cliente o para que ella lo compre desde el checkout de tu portal.
      </AyudaResultado>
    </>
  );
}
