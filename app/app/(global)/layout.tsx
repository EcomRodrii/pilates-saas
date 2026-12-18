// La capa global de la app Tentare: la marca es la nuestra, nunca la de un estudio.
import { variablesTipografiaAltaNueva } from '../../crear-estudio/fuentes-alta-nueva';
import { SoloAppTentare } from '@/components/app-descubrir/SoloAppTentare';
import './global.css';
import { TransicionApp } from '@/components/app-global/TransicionApp';

export default function CapaGlobalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`gl ${variablesTipografiaAltaNueva}`}>
      <SoloAppTentare><TransicionApp>{children}</TransicionApp></SoloAppTentare>
    </div>
  );
}
