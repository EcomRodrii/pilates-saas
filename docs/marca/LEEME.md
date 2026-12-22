# Marca Tentare

Un símbolo de tres bandas entrelazadas y la palabra «tentare» en curvas (vector
aprobado por el fundador, diciembre de 2026). La forma no cambia nunca: entre
variantes solo cambian color y encuadre.

## De dónde sale cada cosa

| Qué | Dónde |
|---|---|
| El dibujo (trazados y degradados) | `components/marca/trazados.ts` |
| Cómo se pinta (tintas y encuadres) | `components/marca/dibujo.ts` |
| En la app | `<LogoTentare>` |
| SVG de esta carpeta | `node --experimental-strip-types scripts/generar-kit-marca.mjs` |
| Iconos, favicons y logo de correos | `node --experimental-strip-types scripts/regenerar-marca.mjs` |
| PNG de redes | `node --experimental-strip-types scripts/exportar-redes.mjs` |
| App de iOS | `npm run iconos:ios` |

## Acabados

- **Rosa** (principal): sobre claro con la palabra en `#060815`; sobre oscuro, en blanco.
- **Blanco con volumen** (interior gris): sobre rosa o sobre oscuro.
- **Negro con volumen** (interior gris oscuro): a una tinta sobre claro.

Colores del logo: Rosa `#FF4FA3`, Fucsia `#E6007E`, Ink `#0B0B1F`.

`animaciones/` conserva las animaciones del logo anterior y ya no se usa.
