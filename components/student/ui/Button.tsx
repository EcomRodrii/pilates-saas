import type { ButtonHTMLAttributes, ReactNode } from 'react';

// Literal del paquete (`components/ui/Button.tsx`). Las clases (.btn, .btn--*)
// las define `student.css`, así que aquí no hay ni un estilo en línea salvo el
// spinner.
type Variante = 'primary' | 'secondary' | 'ghost' | 'danger' | 'light';

export function Button({
  variant = 'primary', size, full, loading, children, className = '', ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variante; size?: 'sm'; full?: boolean; loading?: boolean; children: ReactNode;
}) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || loading}
      aria-busy={loading || undefined}
      className={['btn', 'btn--' + variant, size ? 'btn--' + size : '', full ? 'btn--full' : '', className].filter(Boolean).join(' ')}
    >
      {loading && (
        <span aria-hidden style={{ width: 14, height: 14, border: '2px solid currentColor', borderRightColor: 'transparent', borderRadius: 99, animation: 'apSpin .7s linear infinite' }} />
      )}
      {/* «Un momento…» es el copy exacto del handoff §G para el estado
          `submitting`: mientras el servidor decide, el botón no promete nada. */}
      {/* Cada texto va en SU elemento (`contents`: se ve igual). Un traductor o una extensión cambian los nodos de
          texto, y React, al quitarlos o insertar delante, tiraba la pantalla entera (`removeChild`). Con `key` se
          cambia el elemento completo, que sigue siendo hijo del botón. */}
      {loading
        ? <span key="espera" style={{ display: 'contents' }}>Un momento…</span>
        : <span key="texto" style={{ display: 'contents' }}>{children}</span>}
    </button>
  );
}
