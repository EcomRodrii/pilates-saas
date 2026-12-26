import { Cabecera, Esqueleto, Pantalla } from '@/components/manager/piezas';

// La ficha de un cliente. El mismo hueco que pinta la pantalla mientras lee: al tocar la fila se entra ya, sin esperar al servidor.
export default function Cargando() {
  return <Pantalla><Cabecera atras titulo="Cliente" /><Esqueleto /></Pantalla>;
}
