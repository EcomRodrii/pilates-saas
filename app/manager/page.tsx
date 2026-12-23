import type { Metadata } from 'next';
import Link from 'next/link';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { BotonesPortada } from '@/components/app-manager/BotonesPortada';
import './portada.css';

// La portada de la app para quien lleva un estudio . Misma idea que la de la app de la alumna
// (`components/app-entrada/AccesoNuevo`): la marca sobre un degradado a pantalla completa y dos botones; aquí en
// verdes y dorado para que no se confundan. Es solo la puerta: entrar y crear un estudio siguen siendo /login y
// /crear-estudio, sin tocar nada de ellos.
export const metadata: Metadata = {
  title: 'Tentare',
  robots: { index: false, follow: false },
};

export default function PortadaManager() {
  return (
    <main className="pm" data-testid="portada-manager">
      <div className="pm-marca">
        <h1><LogoTentare formato="palabra" tinta="blanco" alto={50} titulo="Tentare" /></h1>
        <p>Tu pasión merece crecer.</p>
      </div>
      <BotonesPortada />
      <p className="pm-pie">
        <Link href="/privacidad" target="_blank">Política de privacidad</Link>
        {' · '}
        <Link href="/terminos" target="_blank">Condiciones</Link>
      </p>
    </main>
  );
}
