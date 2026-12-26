import type { ReactNode } from 'react';
import { variablesEditions } from '@/app/_fuentes/fuentes-editions';
import { ActivarRevelado } from '@/components/editions/revelar';
import { MedicionPaginasPublicas } from '@/components/seo/MedicionPaginasPublicas';
import { PieWeb } from '@/components/web/PieWeb';
import './editions.css';

// Tentare Editions: todo lo de /editions cuelga de `.fe` (sus fuentes y su hoja), para no tocar nada del resto de la web.
// La puerta de publicación no está aquí: la decide proxy.ts antes de renderizar (lib/editions/puerta.ts).
export default function LayoutEditions({ children }: { children: ReactNode }) {
  return (
    <div className={`fe ${variablesEditions}`}>
      <a href="#contenido" className="fe-saltar">Saltar al contenido</a>
      <ActivarRevelado />
      {/* Qué edición trae cada alta: los mismos eventos que el resto de páginas públicas, sin nada nuevo que medir. */}
      <MedicionPaginasPublicas />
      {children}
      <PieWeb />
    </div>
  );
}
