import localFont from 'next/font/local';

// El titular del héroe de la portada: Poppins en negrita (fundador, 26-dic-2026; licencia SIL OFL 1.1, app/_fuentes/poppins/OFL.txt).
// Módulo aparte, como fuentes-estudios.ts: solo lo importa app/page.tsx. La Poppins de fuentes.ts es la del tema de los estudios y no se
// precarga; esta sí (8 KB), porque es lo primero que se lee.

const PoppinsTitular = localFont({
  src: [{ path: './poppins/poppins-latin-700.woff2', weight: '700', style: 'normal' }],
  display: 'swap',
  adjustFontFallback: 'Arial',
  variable: '--lf-titular',
});

export const variablePortada = PoppinsTitular.variable;
