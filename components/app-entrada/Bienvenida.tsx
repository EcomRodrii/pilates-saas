'use client';

import Link from 'next/link';
import { LogoTentare } from '@/components/marca/logo-tentare';

// La primera pantalla de la app «Tentare» sin sesión: la marca a pantalla completa y dos botones (elegida por el fundador,
// 5-dic-2026). Detrás, el mismo paso de siempre (email y código, Apple o Google): registrarse e iniciar sesión comparten puerta.

// La portada elegida por el fundador: la misma que `.acc-bienvenida`.
const FONDO = [
  'radial-gradient(105% 46% at 2% 50%, #ffc591 0%, #fca98f 28%, rgba(252,169,143,0) 72%)',
  'radial-gradient(80% 40% at 52% 28%, #ee6fb0 0%, rgba(238,111,176,0) 68%)',
  'radial-gradient(90% 45% at 100% 58%, #006af0 0%, rgba(0,106,240,0) 72%)',
  'radial-gradient(100% 40% at 55% 100%, #0050cc 0%, rgba(0,80,204,0) 70%)',
  'linear-gradient(170deg, #17142a 0%, #5a2c78 26%, #a763d0 52%, #2f6fe6 78%, #0a63e8 100%)',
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
        <p style={{ margin: 0, fontSize: 17, opacity: 0.92, textAlign: 'center' }}>Tu nueva era empieza aquí.</p>
      </div>
      <div style={{ width: '100%', maxWidth: 440, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <button type="button" className="tap" onClick={onRegistro} style={{ ...boton, background: '#ffffff', color: '#0c0b1d' }}>Registrarse</button>
        <button type="button" className="tap" onClick={onEntrar} style={{ ...boton, background: '#5b4de0', color: '#ffffff' }}>Iniciar sesión</button>
        <p style={{ margin: 0, textAlign: 'center', fontSize: 12, opacity: 0.85 }}>
          <Link href="/privacidad" target="_blank" style={{ color: 'inherit' }}>Política de privacidad</Link>
          {' · '}
          <Link href="/terminos" target="_blank" style={{ color: 'inherit' }}>Condiciones</Link>
        </p>
      </div>
    </main>
  );
}
