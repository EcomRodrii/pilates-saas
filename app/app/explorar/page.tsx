import { notFound } from 'next/navigation';
import { entradaNuevaActiva } from '@/lib/app-nativa/explorar';
import { AppInicio, type Pestana } from '@/components/app-entrada/AppInicio';

export const dynamic = 'force-dynamic';

const PESTANAS: readonly Pestana[] = ['explorar', 'estudios', 'perfil'];

export default async function Explorar({ searchParams }: { searchParams: Promise<{ pestana?: string }> }) {
  if (!entradaNuevaActiva()) notFound();
  const { pestana } = await searchParams;
  return <AppInicio pestanaInicial={PESTANAS.find((p) => p === pestana) ?? 'explorar'} />;
}
