// «Atrás» cierra la hoja abierta sobre una pantalla, sin salir de ella. La hoja ocupa una entrada del historial con la
// misma dirección; cerrarla desde la X la consume, para que no quede ninguna de más.

const MARCA = 'hojaAbierta';

export interface Ventana {
  history: { state: unknown; pushState(estado: unknown, titulo: string): void; back(): void };
  addEventListener(tipo: 'popstate', f: () => void): void;
  removeEventListener(tipo: 'popstate', f: () => void): void;
}

export const marcada = (v: Ventana) => !!(v.history.state as Record<string, unknown> | null)?.[MARCA];

export function atarAtras(v: Ventana, { alCerrar, retiene }: { alCerrar: () => void; retiene: (conLaX: boolean) => boolean }) {
  // Se conserva lo que haya en el estado: el router guarda ahí lo suyo.
  const marcar = () => v.history.pushState({ ...(v.history.state as object | null), [MARCA]: true }, '');
  if (!marcada(v)) marcar();
  // Que hay una entrada nuestra se recuerda aquí y no se lee del historial: cualquier navegación o refresco del
  // router reescribe el estado de la entrada y se llevaría la marca, pero la entrada sigue estando.
  let puesta = true;
  let cerrando = false;
  const atras = () => {
    const conLaX = cerrando;
    cerrando = false;
    // La hoja se queda con este «atrás»: se repone la entrada. Se pregunta también con la X, que solo puede pararla un pago
    // que ha empezado mientras se cerraba; el gesto, además, una hoja encima o el segundo paso (vuelve al primero).
    if (retiene(conLaX)) marcar();
    else { puesta = false; alCerrar(); }
  };
  v.addEventListener('popstate', atras);
  return {
    cerrar() {
      if (cerrando) return; // dos toques seguidos no retroceden dos veces
      if (!puesta) { alCerrar(); return; }
      cerrando = true;
      v.history.back();
    },
    soltar: () => v.removeEventListener('popstate', atras),
  };
}
