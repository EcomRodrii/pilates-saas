'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { olvidarVistasGuardadas, useAsync } from '@/lib/student/useAsync';
import { useOnline } from '@/lib/student/useOnline';
import { useToast } from '@/components/student/ui/Toast';
import { Interruptor } from '@/components/student/ui/Interruptor';
import { ErrorState, ListSkeleton } from '@/components/student/ui/States';
import { AvatarSocia } from '@/components/student/domain/AvatarSocia';
import { useFotoUrl } from '@/lib/foto-signed-url';
import { MarcoAvatar } from '@/components/student/domain/MarcoAvatar';
import { usePerfilGlobal } from '@/lib/student/perfil-global';
import { marcoDe } from '@/lib/student/reto';
import { NombreUsuario } from '@/components/student/domain/NombreUsuario';
import { getAlumna } from '@/lib/student/datos';
import { getAmigas, guardarAjustes, type MisAjustes } from '@/lib/student/amigas';

export default function MiPerfilPage() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const { online } = useOnline();
  const { toast } = useToast();
  const cargar = useCallback(async () => {
    // Si Amigas no carga, su perfil sale igual: desde aquí se cambian la foto y los datos.
    const [alumna, amigas] = await Promise.all([getAlumna(estudio.slug), getAmigas(estudio.id).catch(() => null)]);
    return { alumna, amigas };
  }, [estudio.slug, estudio.id]);
  const { data, estado, reintentar } = useAsync(cargar, () => false, `cliente:${estudio.slug}:mi-perfil`);
  const { datos: perfilGlobal } = usePerfilGlobal(estudio.id);
  const { url: foto } = useFotoUrl(data?.alumna?.fotoUrl ? data.alumna.id : null, estudio.id, 'portal');
  // Lo que ella acaba de cambiar, encima de lo que se leyó.
  const [cambios, setCambios] = useState<Partial<MisAjustes>>({});
  const [guardando, setGuardando] = useState<keyof MisAjustes | null>(null);

  const yo = data?.amigas?.activo ? { ...data.amigas.yo, ...cambios } : null;

  const cambiar = async (clave: keyof MisAjustes, valor: boolean) => {
    if (!yo) return;
    const antes = yo[clave];
    setCambios((c) => ({ ...c, [clave]: valor }));
    setGuardando(clave);
    const r = await guardarAjustes(estudio.id, { [clave]: valor });
    setGuardando(null);
    // Esta pantalla edita: al volver no puede pintarse (ni tocarse) el ajuste de antes.
    if (r.ok) olvidarVistasGuardadas();
    // Un ajuste de privacidad nunca se queda enseñando algo que no se guardó.
    if (!r.ok) {
      setCambios((c) => ({ ...c, [clave]: antes }));
      toast(r.error, { variant: 'error' });
    }
  };

  return (
    <StudentShell>
      <PageHeader titulo="Mi perfil" sub="Your Space, Your Rules" back />
      <div className="px lista-amigas">
        {estado === 'loading' && <ListSkeleton n={2} h={90} />}
        {(estado === 'error' || estado === 'offline') && <ErrorState onRetry={reintentar} />}

        {data?.alumna && (
          <div className="perfil-cabeza">
            <MarcoAvatar marco={marcoDe(perfilGlobal?.marco)?.valor} lado={84} reservaHueco>
              <AvatarSocia nombre={data.alumna.nombre} apellidos={data.alumna.apellidos} fotoUrl={foto} size={84} />
            </MarcoAvatar>
            <p className="t-h2">{[data.alumna.nombre, data.alumna.apellidos].filter(Boolean).join(' ')}</p>
            <Link href={href('/perfil/datos')} className="t-meta tap">Cambiar foto o datos</Link>
          </div>
        )}

        {data?.alumna && <NombreUsuario studioId={estudio.id} />}

        {data && !data.amigas && <ErrorState cuerpo="No hemos podido cargar tus ajustes de amigas." onRetry={reintentar} />}
        {data?.amigas && !data.amigas.activo && <p className="t-meta">{estudio.nombre} no tiene activadas las amigas.</p>}

        {yo && (
          <section>
            <p className="t-label">Lo que ven las demás</p>
            <div className="card">
              <Interruptor label="Que mis amigas vean a qué clases voy" sub="Solo tus amigas de este estudio" on={yo.verMisClases} disabled={!online || guardando === 'verMisClases'} onChange={(v) => void cambiar('verMisClases', v)} />
              <Interruptor label="Salir en «Quién va»" sub="Otros clientes ven tu nombre de pila" on={yo.salirEnQuienVa} disabled={!online || guardando === 'salirEnQuienVa'} onChange={(v) => void cambiar('salirEnQuienVa', v)} />
              <Interruptor label="Mostrar cuándo estoy en línea" sub="Tus amigas ven «En línea» o tu última vez" on={yo.mostrarConexion} disabled={!online || guardando === 'mostrarConexion'} onChange={(v) => void cambiar('mostrarConexion', v)} />
            </div>
            <p className="t-meta">Nadie ve tu bono, tus pagos ni tus datos de salud.</p>
          </section>
        )}
      </div>
    </StudentShell>
  );
}
