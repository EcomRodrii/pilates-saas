'use client';

import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio } from '@/components/student/contexto';
import { useToast } from '@/components/student/ui/Toast';
import { Icono } from '@/components/student/ui/Icono';
import { Interruptor } from '@/components/student/ui/Interruptor';
import { ErrorState, ListSkeleton } from '@/components/student/ui/States';
import { TarjetaIdentidad } from '@/components/student/domain/TarjetaIdentidad';
import { useMiCara, usePerfilGlobal } from '@/lib/student/perfil-global';
import { MARCO_CORDON, marcoDe, marcoReto } from '@/lib/student/reto';
import { imagenDeMarco } from '@/components/student/domain/MarcoAvatar';
import { MarcoCordon } from '@/components/student/domain/Reto';
import { COLORES, MARCOS, TITULOS, type Cosmetico } from '@/lib/student/nivel';

const CAMPOS = [['titulo', 'Título', TITULOS], ['marco', 'Marco', MARCOS], ['color', 'Color de tu nombre', COLORES]] as const;

/** Elegir título, marco y color viéndolo puesto. */
export default function IdentidadPage() {
  const { estudio } = useEstudio();
  const cara = useMiCara(estudio.slug, estudio.id);
  const { datos: d, guardar, error, recargar } = usePerfilGlobal(estudio.id);
  const { toast } = useToast();
  const cambiar = async (c: Parameters<typeof guardar>[0]) => {
    if (!(await guardar(c))) toast('No se ha podido guardar.', { variant: 'error' });
  };
  const nombre = cara.nombre || 'Tú';
  const valorDe = (l: readonly Cosmetico[], id: string | null | undefined) => l.find((c) => c.id === id)?.valor;

  return (
    <StudentShell>
      <PageHeader titulo="Editar perfil" />
      <div className="px" style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 14 }}>
        {!d ? (error ? <ErrorState onRetry={recargar} /> : <ListSkeleton />) : (
          <>
            <TarjetaIdentidad nombre={nombre} fotoUrl={cara.fotoUrl} nivel={d.nivel} color={valorDe(COLORES, d.color)} marco={marcoDe(d.marco)?.valor} titulo={valorDe(TITULOS, d.titulo)} />
            {CAMPOS.map(([campo, titulo, opciones]) => (
              <section key={campo} aria-label={titulo}>
                <p className="t-label" style={{ margin: '0 0 7px' }}>{titulo}</p>
                <div className="card" style={{ overflow: 'hidden' }}>
                  {(campo === 'marco' ? [...opciones, ...(d.retos ?? []).flatMap((id) => marcoReto(id) ?? [])] : opciones).map((o) => {
                    const libre = d.nivel >= o.nivel;
                    const puesto = d[campo] === o.id;
                    const muestra = campo !== 'titulo' && (o.valor === MARCO_CORDON && campo === 'marco'
                      ? <span aria-hidden style={{ flex: 'none', display: 'flex' }}><MarcoCordon tamano={26} /></span>
                      : campo === 'marco' && imagenDeMarco(o.valor)
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img aria-hidden alt="" src={imagenDeMarco(o.valor)!} width={30} height={30} style={{ flex: 'none', opacity: libre ? 1 : 0.45 }} />
                        : <span aria-hidden style={{ width: 26, height: 26, borderRadius: 99, flex: 'none', opacity: libre ? 1 : 0.45, ...(campo === 'marco' ? { border: `4px solid ${o.valor}` } : { background: o.valor }) }} />
                    );
                    const contenido = (
                      <>
                        {muestra}
                        <span style={{ flex: 1, textAlign: 'left' }}>
                          <span style={{ display: 'block', fontWeight: 600 }}>{o.nombre}</span>
                          {!libre && <span className="t-meta">Se desbloquea en el nivel {o.nivel}</span>}
                        </span>
                        {puesto && <span className="t-meta">Puesto</span>}
                        {!libre && <Icono nombre="candado" tamano={16} />}
                      </>
                    );
                    const estilo: React.CSSProperties = { width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 15px', minHeight: 52, border: 'none', borderBottom: '1px solid var(--muted)', background: 'transparent', color: 'var(--foreground)' };
                    return libre
                      ? <button key={o.id} type="button" className="tap" aria-pressed={puesto} style={estilo} onClick={() => void cambiar({ [campo]: puesto ? null : o.id })}>{contenido}</button>
                      : <div key={o.id} style={estilo}>{contenido}</div>;
                  })}
                </div>
              </section>
            ))}
            <section aria-label="Privacidad" className="card" style={{ overflow: 'hidden' }}>
              <Interruptor on={d.visible} onChange={(v) => void cambiar({ visible: v })} label="Que se vea en mis estudios"
                sub="Tus amigas y «Quién va» verán tu marco, color y título; el equipo, tu marco, color y nivel. Todo ello da una idea de cuánto entrenas en total. También en estudios a los que te apuntes." />
            </section>
          </>
        )}
      </div>
    </StudentShell>
  );
}
