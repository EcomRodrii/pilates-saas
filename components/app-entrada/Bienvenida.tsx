'use client';

import Link from 'next/link';
import { LogoTentare } from '@/components/marca/logo-tentare';

// La primera pantalla de la app «Tentare» sin sesión: la marca a pantalla completa y dos botones (elegida por el fundador,
// 5-dic-2026). Detrás, el mismo paso de siempre (email y código, Apple o Google): registrarse e iniciar sesión comparten puerta.

// Manchas de color en la paleta de Tentare (azul y magenta de la marca sobre tinta).
const FONDO = [
  'radial-gradient(90% 60% at 18% 34%, #F2B8A2 0%, rgba(242,184,162,0) 62%)',
  'radial-gradient(80% 55% at 62% 20%, #D4769E 0%, rgba(212,118,158,0) 64%)',
  'radial-gradient(95% 65% at 92% 62%, #3E6A82 0%, rgba(62,106,130,0) 70%)',
  'radial-gradient(90% 55% at 40% 92%, #4C9CB0 0%, rgba(76,156,176,0) 70%)',
  'linear-gradient(160deg, #12161B 0%, #963A62 48%, #222A33 100%)',
].join(', ');

const boton = {
  width: '100%', height: 56, borderRadius: 16, border: 'none', fontSize: 17, fontWeight: 800,
} as const;

export function Bienvenida({ onRegistro, onEntrar }: { onRegistro: () => void; onEntrar: () => void }) {
  return (
    <main data-testid="bienvenida" style={{
      minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: FONDO, color: '#fff',
      padding: 'calc(24px + var(--safe-top, 0px)) 20px calc(20px + var(--safe-bottom, 0px))',
    }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, paddingBottom: 60 }}>
        <LogoTentare alto={48} tinta="blanco" />
        <p style={{ margin: 0, fontSize: 17, opacity: 0.92, textAlign: 'center' }}>Tus clases, en tu bolsillo</p>
      </div>
      <div style={{ width: '100%', maxWidth: 440, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <button type="button" className="tap" onClick={onRegistro} style={{ ...boton, background: '#F7F4EE', color: '#222A33' }}>Registrarse</button>
        <button type="button" className="tap" onClick={onEntrar} style={{ ...boton, background: '#12161B', color: '#F7F4EE' }}>Iniciar sesión</button>
        <p style={{ margin: 0, textAlign: 'center', fontSize: 12, opacity: 0.85 }}>
          <Link href="/privacidad" target="_blank" style={{ color: 'inherit' }}>Política de privacidad</Link>
          {' · '}
          <Link href="/terminos" target="_blank" style={{ color: 'inherit' }}>Condiciones</Link>
        </p>
      </div>
    </main>
  );
}
