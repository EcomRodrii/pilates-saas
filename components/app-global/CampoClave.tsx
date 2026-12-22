'use client';

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/** Campo de contraseña de la capa global, con el ojo para verla (sin «repítela»: se comprueba viéndola). */
export function CampoClave({ etiqueta, valor, alCambiar, nueva, minimo }: {
  etiqueta: string; valor: string; alCambiar: (v: string) => void; nueva?: boolean; minimo?: number;
}) {
  const [ver, setVer] = useState(false);
  return (
    <label className="gl-dato gl-clave">
      <span>{etiqueta}</span>
      <span className="gl-clave__caja">
        <input type={ver ? 'text' : 'password'} value={valor} onChange={(e) => alCambiar(e.target.value)}
          autoComplete={nueva ? 'new-password' : 'current-password'} minLength={minimo} maxLength={72}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <button type="button" onClick={() => setVer(!ver)} aria-label={ver ? 'Ocultar contraseña' : 'Ver contraseña'}>
          {ver ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
        </button>
      </span>
    </label>
  );
}
