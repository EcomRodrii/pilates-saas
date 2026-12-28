// «Atrás» cierra la hoja abierta sobre una pantalla, sin salir de ella. La hoja ocupa una entrada del historial con la
// misma dirección; cerrarla desde la X la consume, para que no quede ninguna de más.

const MARCA = 'hojaAbierta';

export interface Ventana {
  history: { state: unknown; pushState(estado: unknown, titulo: string): void; back(): void };
  addEventListener(tipo: 'popstate', f: () => void): void;
  removeEventListener(tipo: 'popstate', f: () => void): void;
}

const marcada = (v: Ventana) => !!(v.history.state as Record<string, unknown> | null)?.[MARCA];

export function atarAtras(v: Ventana, { alCerrar, bloqueada }: { alCerrar: () => void; bloqueada: () => boolean }) {
  // Se conserva lo que haya en el estado: el router guarda ahí lo suyo.
  const marcar = () => v.history.pushState({ ...(v.history.state as object | null), [MARCA]: true }, '');
  if (!marcada(v)) marcar();
  let cerrando = false;
  const atras = () => {
    cerrando = false;
    // Con un pago en marcha no se cierra: se repone la entrada.
    if (bloqueada()) marcar();
    else alCerrar();
  };
  v.addEventListener('popstate', atras);
  return {
    cerrar() {
      if (cerrando) return; // dos toques seguidos no retroceden dos veces
      if (!marcada(v)) { alCerrar(); return; }
      cerrando = true;
      v.history.back();
    },
    soltar: () => v.removeEventListener('popstate', atras),
  };
}
