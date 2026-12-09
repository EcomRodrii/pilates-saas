import Link from 'next/link';
import { AyudaResultado } from '@/components/ayuda/AyudaPasos';
import { APP_STORE_URL } from '@/lib/landing/app-store';

// Verificado contra: app/app (entrada con email y código, «te reconocemos» por el correo de la ficha) e ios/App
// (avisos, widget, Siri y Face ID). La app de App Store se llama Tentare: no hay una con el nombre de cada estudio.

const titulo = { fontSize: 18, fontWeight: 700, margin: '28px 0 12px' } as const;
const lista = { margin: '0 0 20px', paddingLeft: 22, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, lineHeight: 1.6 } as const;
const enlace = { color: 'inherit', textDecoration: 'underline' } as const;

export default function Contenido() {
  return (
    <>
      <p>
        Tus clientes con iPhone pueden usar la app <strong>Tentare</strong>, gratis en el{' '}
        <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" style={enlace}>App Store</a>. Dentro ven tu
        estudio, con tu logo y tus colores.
      </p>

      <h2 style={titulo}>Cómo entra un cliente</h2>
      <ol style={lista}>
        <li>Descarga «Tentare» desde el App Store.</li>
        <li>Entra con su correo, el mismo que tiene en su ficha de tu estudio: así se le reconoce y llega a lo suyo.</li>
        <li>Escribe el código que le llega a ese correo.</li>
      </ol>
      <p>
        Si entra con Apple y elige ocultar su correo, no coincidirá con el de su ficha. En ese caso, que entre con el
        correo que te dio a ti.
      </p>

      <h2 style={titulo}>Qué gana frente al navegador</h2>
      <ul style={lista}>
        <li>Avisos en el iPhone sin tener que añadir nada a la pantalla de inicio.</li>
        <li>Su próxima clase en un widget, o preguntándosela a Siri.</li>
        <li>Sus próximas clases aunque se quede sin conexión.</li>
        <li>Bloqueo con Face ID o con el código del iPhone, si lo activa.</li>
      </ul>

      <h2 style={titulo}>¿Y en Android?</h2>
      <p>
        No hay app en Google Play. Usan{' '}
        <Link href="/ayuda/portal/que-es-el-portal" style={enlace}>el enlace de tu app</Link> desde el navegador y pueden
        añadirla a la pantalla de inicio, con el nombre y el icono de tu estudio.
      </p>

      <AyudaResultado>
        Con decir «descarga Tentare y entra con tu correo» basta para quien tiene iPhone; para el resto, comparte tu enlace.
      </AyudaResultado>
    </>
  );
}
