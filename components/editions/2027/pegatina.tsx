import { LogoEdicion } from '@/components/editions/logo-edicion';
import { edicionPorSlug } from '@/lib/editions/registro';

// La pegatina de la edición: su logo, con el nombre alrededor. Gira con el scroll, como una rueda: nada se mueve si la
// persona no se mueve, así que no hace falta un botón de pausa. Quieta con movimiento reducido.
export function Pegatina({ className }: { className?: string }) {
  const texto = 'Tentare Editions · Conecta a tu cliente · 2027 · ';
  return (
    <div className={`fe27-pegatina ${className ?? ''}`} aria-hidden="true">
      <svg viewBox="0 0 200 200" className="fe27-pegatina-giro">
        <defs><path id="fe27-circulo" d="M100,100 m-78,0 a78,78 0 1,1 156,0 a78,78 0 1,1 -156,0" /></defs>
        <text><textPath href="#fe27-circulo" textLength="486">{texto.toUpperCase()}</textPath></text>
      </svg>
      <span className="fe27-pegatina-centro"><LogoEdicion src={edicionPorSlug('2027')!.logo} /></span>
    </div>
  );
}
