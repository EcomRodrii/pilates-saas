import type { Metadata } from 'next';
import { variablesTipografiaAltaNueva } from '../../crear-estudio/fuentes-alta-nueva';
import { SoloAppTentare } from '@/components/app-descubrir/SoloAppTentare';
import '../descubrir/descubrir.css';
import './gestion.css';

export const metadata: Metadata = { title: 'Mi estudio' };

export default function GestionLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`dsc ges ${variablesTipografiaAltaNueva}`}>
      <SoloAppTentare>{children}</SoloAppTentare>
    </div>
  );
}
