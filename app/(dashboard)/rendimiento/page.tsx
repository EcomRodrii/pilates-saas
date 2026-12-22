import { Suspense } from 'react';
import { PantallaRendimiento } from '@/components/rendimiento/pantalla';

// `useSearchParams` (la pestaña vive en la dirección) pide su <Suspense>.
export default function RendimientoPage() {
  return <Suspense fallback={null}><PantallaRendimiento /></Suspense>;
}
