import localFont from 'next/font/local';

// La letra de Tentare Editions: Archivo (Omnibus-Type, licencia SIL OFL 1.1 — app/_fuentes/archivo/OFL.txt), una sola
// familia variable con dos ejes: peso (100–900) y anchura (62–125 %). La edición vive de ese eje de anchura: la versión
// más estrecha y negra (62 %, 900) para los titulares de cartel, la normal para el texto. Un solo fichero por alfabeto en
// vez de tres familias. Original sin recortar: brand/editions/2027/originales/fuente/.
//
// Módulo aparte, como fuentes-panel.ts: solo lo importa app/editions/layout.tsx, así que ninguna otra página precarga
// nada de aquí. next/font solo acepta literales: el rango latin-ext va escrito en su sitio.

const Archivo = localFont({
  src: [{ path: './archivo/archivo-latin.woff2', weight: '100 900', style: 'normal' }],
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
  display: 'swap',
  adjustFontFallback: 'Arial',
  variable: '--fe-archivo-latin',
});
const ArchivoExt = localFont({
  src: [{ path: './archivo/archivo-latin-ext.woff2', weight: '100 900', style: 'normal' }],
  declarations: [
    { prop: 'font-stretch', value: '62% 125%' },
    { prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1E9F, U+20A0-20AB, U+20AD-20C0, U+2C60-2C7F, U+A720-A7FF' },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  variable: '--fe-archivo-ext',
});

export const variablesEditions = [Archivo.variable, ArchivoExt.variable].join(' ');
