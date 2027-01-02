import type { CSSProperties } from 'react';

// El texto ocupa un elemento propio para que React pueda retirar el elemento
// completo aunque un traductor haya sustituido sus nodos de texto.
export function AvisoRegistroCompra({ mensaje, mostrarRegistro, onRegistro, estiloBoton }: {
  mensaje: string;
  mostrarRegistro: boolean;
  onRegistro: () => void;
  estiloBoton: CSSProperties;
}) {
  return <>
    <span>{mensaje}</span>
    {mostrarRegistro && (
      <button type="button" onClick={onRegistro} style={estiloBoton}>
        <span>Registrarme</span>
      </button>
    )}
  </>;
}
