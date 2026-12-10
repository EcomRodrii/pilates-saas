import { Suspense } from 'react';
import { PantallaClasesOnline } from '@/components/ondemand/pantalla-clases-online';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PantallaClasesOnline />
    </Suspense>
  );
}
