import { AvatarSocia } from '@/components/student/domain/AvatarSocia';

/** Ella, tal como la ven: marco, color del nombre y título. */
export function TarjetaIdentidad({ nombre, fotoUrl, nivel, color, marco, titulo }: {
  nombre: string; fotoUrl?: string | null; nivel: number; color?: string | null; marco?: string | null; titulo?: string | null;
}) {
  const [primero, ...resto] = nombre.split(' ');
  return (
    <div data-testid="tarjeta-identidad" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <span style={{ display: 'flex', padding: 4, borderRadius: 999, border: `4px solid ${marco ?? 'transparent'}` }}>
        <AvatarSocia nombre={primero} apellidos={resto.join(' ')} fotoUrl={fotoUrl} size={92} />
      </span>
      <span className="t-h2" style={{ color: color ?? undefined }}>{nombre}</span>
      <span className="t-meta">{titulo ? `${titulo} · ` : ''}Nivel {nivel}</span>
    </div>
  );
}
