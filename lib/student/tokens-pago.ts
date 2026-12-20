import { MODO_TOKENS, type ModoTokens } from '../portal-paleta.ts';

// El pago embebido (Stripe Elements) no lee variables CSS: se le dan los colores en literal. Con la capa nueva
// son los de la app (`student-tokens.css`); con la antigua, la paleta clara del widget de siempre.
export const APP: ModoTokens = {
  ...MODO_TOKENS.dia,
  bg: '#f1f1f3', surface: '#ffffff', surface2: '#f1f1f3', line: '#e6e6e6',
  ink: '#222226', muted: '#4b4a53', muted2: '#4b4a53', micro: '#6d6c75',
  accentInk: '#ffffff', bar: '#e6e5ea', heroAccent: '#594bd6',
};

export function tokensDePago(capaNueva: boolean): ModoTokens {
  return capaNueva ? APP : MODO_TOKENS.dia;
}
