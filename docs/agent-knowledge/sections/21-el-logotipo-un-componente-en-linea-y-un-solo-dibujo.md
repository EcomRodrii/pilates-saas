<!-- content-sha256: 45c7ec6d2bc8327801e5292466902086838658d1c09572b70d5e804e64e5e646; original lines: 445-457 -->
## El logotipo: un componente en línea, y un solo dibujo

Desde diciembre de 2026 la marca es el símbolo de tres bandas + «tentare» (vector aprobado por el fundador).
`<LogoTentare>` lo pinta en línea; el dibujo vive en `components/marca/trazados.ts` y cómo se pinta (tintas,
encuadres) en `components/marca/dibujo.ts`, que también usan el certificado y el kit. Tintas: rosa (`color`,
`negativo`, `auto`), blanco con volumen (`blanco`) y negro con volumen (`tinta`).

- Cada instancia necesita ids de degradado propios (`useId`): la barra móvil y la de escritorio conviven en el DOM.
- Todo derivado sale del mismo dibujo: `generar-kit-marca.mjs` (SVG de `docs/marca/`), `regenerar-marca.mjs`
  (iconos, favicons, logo de correos, que conserva la proporción 132×35 de las plantillas de Supabase),
  `exportar-redes.mjs` e `npm run iconos:ios`.
- Fuera a propósito: los correos a socias (marca del ESTUDIO), `/portal/[slug]` (marca blanca) y `/interno`.

<!-- verified-notes -->
