import { AvatarSocia } from '@/components/student/domain/AvatarSocia';
import { MarcoAvatar } from '@/components/student/domain/MarcoAvatar';

/** Ella, tal como la ven: marco, color del nombre y título. */
export function TarjetaIdentidad({ nombre, fotoUrl, nivel, color, marco, titulo }: {
  nombre: string; fotoUrl?: string | null; nivel: number; color?: string | null; marco?: string | null; titulo?: string | null;
}) {
  const [primero, ...resto] = nombre.split(' ');
  return (
    <div data-testid="tarjeta-identidad" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <MarcoAvatar marco={marco} lado={92} grosor={4} separacion={4} reservaHueco>
        <AvatarSocia nombre={primero} apellidos={resto.join(' ')} fotoUrl={fotoUrl} size={92} />
      </MarcoAvatar>
      <span className="t-h2" style={{ color: color ?? undefined }}>{nombre}</span>
      <span className="t-meta">{titulo ? `${titulo} · ` : ''}Nivel {nivel}</span>
    </div>
  );
}
