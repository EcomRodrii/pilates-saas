import localFont from 'next/font/local';

// Los titulares del directorio /estudios: Bricolage Grotesque (licencia SIL OFL 1.1 — app/_fuentes/bricolagegrotesque/OFL.txt).
// Módulo aparte, como fuentes-editions.ts: solo lo importa app/estudios/page.tsx, así que ninguna otra página carga nada de aquí.

const Bricolage = localFont({
  src: [{ path: './bricolagegrotesque/bricolagegrotesque-latin.woff2', weight: '500 700', style: 'normal' }],
  display: 'swap',
  adjustFontFallback: 'Arial',
  variable: '--fe-bricolage-latin',
});
const BricolageExt = localFont({
  src: [{ path: './bricolagegrotesque/bricolagegrotesque-latin-ext.woff2', weight: '500 700', style: 'normal' }],
  declarations: [
    { prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1E9F, U+20A0-20AB, U+20AD-20C4, U+2C60-2C7F, U+A720-A7FF' },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  variable: '--fe-bricolage-ext',
});

export const variablesEstudios = [Bricolage.variable, BricolageExt.variable].join(' ');
