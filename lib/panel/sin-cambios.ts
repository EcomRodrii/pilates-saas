'use client';
import { useState } from 'react';

/** `true` mientras un formulario de edición está como se abrió. En el teléfono, «Guardar» se ve entonces en gris (`data-sin-cambios`, movil.css);
 *  no lo desactiva. `abierto` false olvida la foto, para la siguiente vez que se abra. */
export function useSinCambios(valor: unknown, abierto = true): true | undefined {
  const texto = JSON.stringify(valor);
  const [foto, setFoto] = useState<string | null>(abierto ? texto : null);
  if (abierto && foto === null) setFoto(texto);
  if (!abierto && foto !== null) setFoto(null);
  return (abierto && (foto === null || foto === texto)) || undefined;
}
