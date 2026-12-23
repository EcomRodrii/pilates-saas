// Las pantallas de Manager pisadas en este documento. En memoria: al recargar se empieza de cero.
import { apilar, pestanaActiva } from '@/lib/gestion/navegacion';

let pila: string[] = [];

export function anotarPantalla(ruta: string): void { pila = apilar(pila, ruta); }
export const hayPantallaAnterior = () => pila.length > 1;
export const pestanaDe = (ruta: string) => pestanaActiva(pila, ruta);
