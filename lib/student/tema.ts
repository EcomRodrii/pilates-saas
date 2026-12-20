// Puente entre los dos vocabularios de tema que conviven en este repo.
//
// El paquete de diseño (`tentare-student-pwa-design.zip`) nombra sus tokens
// `--primary`, `--accent`, `--background`… y los aplica EN CLIENTE, dentro de
// un `useEffect` (`lib/theme.ts` → `aplicarTema`). El repo emite otros 39 con
// prefijo `--portal-*` desde `lib/theme-runtime.ts` y los inyecta EN SERVIDOR
// como `<style>` (`components/theme-style.tsx`), que es lo que evita el
// destello de tema.
//
// DESIGN CONFLICT resuelto aquí, y documentado:
//   · Pide el diseño: `aplicarTema(studio.tema)` en un efecto de cliente.
//   · Impone el backend: el tema publicado vive en `studio_theme` y se resuelve
//     en servidor; aplicarlo tras hidratar significa pintar la primera pasada
//     con la paleta de "Studio Alma" y cambiarla a la vista de la alumna.
//   · Solución: se conservan los NOMBRES y los VALORES del diseño, pero se
//     emiten en servidor. `aplicarTema` no se porta.
//
// Qué se sobrescribe por estudio: la familia de ACENTO. Es exactamente lo que
// `config/studio.ts` del paquete documenta como sobrescribible (su ejemplo
// comentado son `--accent`, `--accent-soft`, `--accent-soft-foreground` y
// `--accent-deep`). `--primary` sigue siendo la tinta del kit: en el diseño el
// CTA principal es negro en TODAS las pantallas, y cambiarlo por el color del
// estudio rompería el contraste calculado de los botones sobre foto.

import { hexToHsl, hslToHex, colorLegibleSobre } from '../color-utils.ts';
import { ratioContraste } from '../wcag-contrast.ts';

/** Los cuatro tokens de acento que un estudio puede teñir. */
export interface AcentoStudent {
  accent: string;
  accentForeground: string;
  accentSoft: string;
  accentSoftForeground: string;
  accentDeep: string;
  accentDeepForeground: string;
  accentDeepMuted: string;
}

/** Valores del paquete, para cuando el estudio no tiene color propio. */
const ACENTO_POR_DEFECTO: AcentoStudent = {
  accent: '#3E6B4A',
  accentForeground: '#FFFFFF',
  accentSoft: '#EAF0E7',
  accentSoftForeground: '#2E5A3A',
  accentDeep: '#12291A',
  accentDeepForeground: '#EAF0E7',
  accentDeepMuted: '#A8D0A9',
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Deriva la familia de acento desde el color de marca del estudio.
 *
 * Las luminosidades salen de los valores del propio paquete medidos en HSL, no
 * de números redondos: el verde de referencia `#3E6B4A` es L=33, su `soft`
 * L=93, el `soft-foreground` L=27 y el `deep` L=12.
 *
 * ⚠️ Y la SATURACIÓN cuenta tanto como la luminosidad. Esta función conservaba
 * la segunda y no la primera: dejaba pasar `s` hasta 70 cuando toda la familia
 * del paquete vive entre 23 y 39 (`accent` S=27, `accent-soft` S=23,
 * `accent-deep` S=39). Con la marca de un estudio real —indigo `#6366f1`,
 * S=84— salía `#2023B6`: **2,6 veces la saturación del diseño**. El resultado
 * era literalmente el mismo marcado con otro carácter: enlaces, badges y
 * monogramas en azul eléctrico sobre crema, donde el paquete pone un verde
 * apagado. Nadie que viera las dos pantallas diría que son la misma app, y no
 * porque cambiara un pixel de posición.
 *
 * Los topes de abajo son los del PROPIO paquete medidos en HSL, no una
 * preferencia: cualquier marca conserva su TONO y entra en el rango de
 * saturación del diseño. Un estudio con marca gris (S baja) sigue saliendo
 * gris; uno con marca fluorescente sale apagado, que es justo el contrato.
 *
 * `accent-soft-foreground` no se calcula por fórmula sino con
 * `colorLegibleSobre`, que es la función que este repo ya usa para garantizar
 * contraste de texto — medido contra `accentSoft`, que es su fondo real.
 */
export function acentoDeEstudio(colorPrimario: string | null | undefined): AcentoStudent {
  const hsl = colorPrimario ? hexToHsl(colorPrimario) : null;
  if (!hsl) return ACENTO_POR_DEFECTO;

  // S máx 38 ≈ el `accent-deep` del paquete (39), que es el más saturado de la
  // familia. Mín 16: por debajo el acento deja de leerse como color de marca.
  // ⚠️ L≤42 no basta en los tonos luminosos: un amarillo a L42 lleva el texto
  // blanco de encima a ~3:1. Se baja la luz solo mientras no llegue a AA, así
  // que cualquier otro color sale exactamente igual que antes.
  const s = clamp(hsl.s, 16, 38);
  let l = clamp(hsl.l, 26, 42);
  let accent = hslToHex({ h: hsl.h, s, l });
  while (l > 10 && (ratioContraste(accent, '#FFFFFF') ?? 0) < 4.5) accent = hslToHex({ h: hsl.h, s, l: (l -= 2) });
  return {
    accent,
    // El acento es siempre oscuro (L≤42), así que el texto encima es claro.
    accentForeground: '#FFFFFF',
    accentSoft: hslToHex({ h: hsl.h, s: clamp(hsl.s * 0.45, 10, 26), l: 93 }),
    // Contra `accentSoft`, no contra blanco: es el fondo sobre el que se pinta
    // de verdad, y es más oscuro que el blanco, así que medirlo contra blanco
    // daba por bueno un contraste que la pantalla no tenía.
    accentSoftForeground: colorLegibleSobre(accent, hslToHex({ h: hsl.h, s: clamp(hsl.s * 0.45, 10, 26), l: 93 })),
    accentDeep: hslToHex({ h: hsl.h, s: clamp(hsl.s * 0.9, 20, 42), l: 12 }),
    accentDeepForeground: hslToHex({ h: hsl.h, s: clamp(hsl.s * 0.35, 8, 24), l: 93 }),
    accentDeepMuted: hslToHex({ h: hsl.h, s: clamp(hsl.s * 0.5, 12, 32), l: 74 }),
  };
}

/**
 * El `<style>` que se inyecta en el layout de servidor. Solo emite los tokens
 * que cambian por estudio: el resto vive en `student.css`, que es estático y
 * cacheable.
 *
 * Se acota a `.student-app` igual que la hoja, para no filtrar el acento del
 * estudio al panel si alguna vez comparten pantalla.
 */
/** El verde oliva de fábrica de Tentare: tenerlo es no haber elegido color. */
const COLOR_DE_FABRICA = '#343825';

export const haElegidoColor = (color: string | null | undefined): boolean =>
  !!color && !!hexToHsl(color) && color.trim().toLowerCase() !== COLOR_DE_FABRICA;

/** El acento tal y como lo lee la capa nueva (`student-tokens.css`). Solo con un color elegido de verdad. */
export function acentoElegidoDecl(a: AcentoStudent): string[] {
  return [
    `--studio-accent:${a.accent}`, `--studio-accent-foreground:${a.accentForeground}`, `--studio-ring:${a.accent}`,
    `--studio-accent-soft:${a.accentSoft}`, `--studio-accent-soft-foreground:${a.accentSoftForeground}`,
    `--studio-primary:${a.accent}`, `--studio-primary-foreground:${a.accentForeground}`,
    `--studio-primary-pulsado:color-mix(in srgb, ${a.accent} 82%, black)`,
    `--studio-primary-apagado:color-mix(in srgb, ${a.accent} 32%, white)`,
    `--studio-progreso-pendiente:color-mix(in srgb, ${a.accent} 55%, white)`,
  ];
}

export function acentoCssText(colorPrimario: string | null | undefined, aplicarEleccion = true): string {
  const a = acentoDeEstudio(colorPrimario);
  return `.student-app{` +
    `--accent:${a.accent};` +
    `--accent-foreground:${a.accentForeground};` +
    `--accent-soft:${a.accentSoft};` +
    `--accent-soft-foreground:${a.accentSoftForeground};` +
    `--accent-deep:${a.accentDeep};` +
    `--accent-deep-foreground:${a.accentDeepForeground};` +
    `--accent-deep-muted:${a.accentDeepMuted};` +
    (aplicarEleccion && haElegidoColor(colorPrimario) ? acentoElegidoDecl(a).join(';') + ';' : '') +
    `}`;
}
