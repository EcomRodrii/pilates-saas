import type { Metadata } from 'next';
// Las dos letras de la marca, sin precargar: la app de la alumna sigue con la suya.
import { variablesTipografiaAltaNueva } from '../../crear-estudio/fuentes-alta-nueva';
import { SoloAppTentare } from '@/components/app-descubrir/SoloAppTentare';
import { UnSoloBuscador } from '@/components/app-descubrir/UnSoloBuscador';
import './descubrir.css';

export const metadata: Metadata = { title: 'Descubrir estudios' };

export default function DescubrirLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`dsc ${variablesTipografiaAltaNueva}`}>
      <SoloAppTentare><UnSoloBuscador>{children}</UnSoloBuscador></SoloAppTentare>
    </div>
  );
}
