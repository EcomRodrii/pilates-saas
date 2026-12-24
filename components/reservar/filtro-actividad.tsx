'use client';

// El filtro por actividad en un desplegable, en lugar de la fila de botones (opción del estudio, Configuración › Mi web).
export interface ChipDeActividad { id: string; label: string; activo: boolean; onClick: () => void }

const TODAS = '__todas';

export function FiltroActividad({ chips }: { chips: readonly ChipDeActividad[] }) {
  // Con una sola actividad no hay nada que filtrar («Todas» + ella).
  if (chips.length < 3) return null;
  const activa = chips.find(c => c.activo && c.id !== TODAS);
  return (
    <select
      aria-label="Filtrar por actividad"
      value={activa?.id ?? TODAS}
      // «Todas» apaga la actividad puesta (su botón alterna): no toca el filtro de instructor.
      onChange={e => (e.target.value === TODAS ? activa : chips.find(c => c.id === e.target.value))?.onClick()}
      style={{
        width: '100%', maxWidth: 320, minHeight: 44, padding: '0 12px', borderRadius: 12,
        border: '1px solid var(--portal-line)', background: 'var(--portal-surface)', color: 'var(--portal-ink)',
        // 16 px: por debajo, iOS hace zoom al abrirlo.
        fontSize: 16, fontWeight: 600, fontFamily: 'inherit',
      }}
    >
      {chips.map(c => <option key={c.id} value={c.id}>{c.id === TODAS ? 'Todas las actividades' : c.label}</option>)}
    </select>
  );
}
