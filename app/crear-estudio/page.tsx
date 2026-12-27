import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { intencionDe } from '@/lib/alta/intencion-plan';
import { foundingGratisEnAltas } from '@/lib/alta/founding-gratis-alta';
import { versionDelAlta } from '@/lib/alta/registro';
import { Alta } from './alta';

// La pantalla del alta es de cliente (alta.tsx). Esta página solo decide en el SERVIDOR lo que el navegador no puede saber,
// porque las variables no le llegan: si un estudio nuevo empieza gratis (lib/alta/founding-gratis-alta.ts), si «Apple» está
// encendido (`LOGIN_APPLE`, como en /login) y con qué versión se apunta el alta en el embudo.
//
// `searchParams` es una promesa (Next 16) y la hace dinámica: los interruptores se leen en cada petición, no al compilar.
//
// Sin indexar (NOINDEX_PROPIO, lib/seo/no-indexables.ts): es el alta, no contenido.
export const metadata: Metadata = {
  title: 'Crea tu estudio | Tentare',
  robots: { index: false, follow: true },
};

// La letra del panel (Inter), precargada: aquí es lo primero que se pinta. Variable y solo latin, que es todo lo que escribe el alta.
const inter = localFont({
  src: '../_fuentes/inter/inter-latin-wght-normal.woff2',
  weight: '100 900',
  // El nombre real: el dibujo de la entrada (entrada-panel.css) sigue puesto en el panel, que declara la misma familia.
  declarations: [{ prop: 'font-family', value: "'Inter'" }],
  variable: '--font-inter-alta',
  display: 'swap',
});

export default async function CrearEstudioPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { alta, plan, intervalo, sesion } = await searchParams;
  return (
    <div className={`${inter.variable} contents`}>
      <Alta
        intencion={intencionDe(plan, intervalo)}
        version={versionDelAlta(process.env.ALTA_NUEVA_REGISTRO, alta)}
        foundingGratis={foundingGratisEnAltas()}
        conApple={(process.env.LOGIN_APPLE ?? '').trim().toLowerCase() === 'on'}
        // Solo adelanta lo que se dibuja mientras se comprueba: sin sesión de verdad, sale el registro.
        vieneConSesion={sesion === '1'}
      />
    </div>
  );
}
