import { redirect } from 'next/navigation';
import { conQuery } from '@/lib/student/con-query';

// La página «Clases fijas» se retiró el 4-oct-2026: había cuatro caminos para pedir lo mismo y el estudio y sus
// alumnas se perdían. Una clase se hace fija desde su ficha (el interruptor «Clase fija») y las suyas se ven en
// «Mis clases → Fija». Esta ruta solo queda para los enlaces viejos (avisos ya enviados, apps en caché).
export default async function ClasesFijasRetirada({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  redirect(conQuery(`/portal/${encodeURIComponent(slug)}/mis-reservas?tab=fijas`, await searchParams));
}
