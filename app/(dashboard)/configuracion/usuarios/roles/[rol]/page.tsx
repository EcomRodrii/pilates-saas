'use client';

import { use, useState } from 'react';
import { notFound } from 'next/navigation';
import { ChevronDown, Search } from 'lucide-react';
import { Bloque, Cargando, Fallo, PaginaUsuarios, TARJETA, BOTON_SUAVE, CAMPO } from '@/components/usuarios/piezas';
import { useUsuarios } from '@/components/usuarios/use-usuarios';
import { useStudio } from '@/lib/studio-context';
import { Toast, useToast } from '@/components/ui/toast';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';
import { AREAS_DE_PERMISOS, AJUSTES_DE_ROL, contarPermisos } from '@/lib/permisos-areas';
import { ROLES_EN_ORDEN, DESCRIPCION_ROL, DONDE_TRABAJA } from '@/lib/usuarios/roles';
import { cn } from '@/lib/utils';
import type { Rol } from '@/lib/types';

export default function RolPage({ params }: { params: Promise<{ rol: string }> }) {
  const rol = use(params).rol as Rol;
  if (!ROLES_EN_ORDEN.includes(rol)) notFound();
  return <Rolcito rol={rol} />;
}

function Rolcito({ rol }: { rol: Rol }) {
  const { datos, error, recargar } = useUsuarios();
  const { updateStudio } = useStudio();
  const { message, variant, show, showError, dismiss } = useToast();
  const [busca, setBusca] = useState('');
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set());
  const [guardando, setGuardando] = useState(false);

  if (error) return <PaginaUsuarios titulo={ETIQUETA_ROL[rol].label}><Fallo mensaje={error} reintentar={recargar} /></PaginaUsuarios>;
  if (!datos) return <Cargando />;

  const ajuste = AJUSTES_DE_ROL[rol];
  const puedeTocar = datos.yo.rol === 'PROPIETARIO';
  const q = busca.trim().toLowerCase();
  const areas = AREAS_DE_PERMISOS
    .map(a => ({ area: a, filas: a.permisos.filter(p => !q || p.nombre.toLowerCase().includes(q) || a.nombre.toLowerCase().includes(q)) }))
    .filter(a => a.filas.length > 0);
  const todoAbierto = areas.length > 0 && areas.every(a => abiertas.has(a.area.id));

  async function cambiarAjuste(valor: boolean) {
    if (!ajuste) return;
    setGuardando(true);
    const res = await updateStudio({ [ajuste]: valor });
    setGuardando(false);
    if (!res.ok) { showError(res.error); return; }
    show('Permiso guardado');
    recargar();
  }

  return (
    <PaginaUsuarios
      titulo={ETIQUETA_ROL[rol].label}
      migas={[{ nombre: 'Usuarios', href: '/configuracion/usuarios' }, { nombre: 'Roles', href: '/configuracion/usuarios/roles' }]}
    >
      <div className={cn(TARJETA, 'space-y-3 p-4')}>
        <div><p className="text-[length:var(--pn-letra,0.8125rem)] font-medium">Nombre</p><p className="text-sm text-muted-foreground">{ETIQUETA_ROL[rol].label}</p></div>
        <div><p className="text-[length:var(--pn-letra,0.8125rem)] font-medium">Descripción</p><p className="text-sm text-muted-foreground">{DESCRIPCION_ROL[rol]}</p></div>
      </div>

      <Bloque titulo="Permisos" frase={ajuste ? 'Rol de Tentare: solo se puede cambiar la casilla marcada como ajustable.' : 'Rol de Tentare: sus permisos no se pueden cambiar.'}>
        <div className={cn(TARJETA, 'space-y-2 p-3')}>
          <p className="text-[length:var(--pn-letra-s,0.75rem)] text-muted-foreground">Trabaja en: {DONDE_TRABAJA[rol]}</p>
          <label className="relative block">
            <Search size={14} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar permiso" placeholder="Buscar" className={cn(CAMPO, 'pl-8')} />
          </label>
          <div className="flex justify-end">
            <button type="button" className={BOTON_SUAVE} onClick={() => setAbiertas(todoAbierto ? new Set() : new Set(areas.map(a => a.area.id)))}>
              {todoAbierto ? 'Contraer todo' : 'Expandir todo'}
            </button>
          </div>
          <ul className="overflow-hidden rounded-[var(--pn-radio-control,0.75rem)] bg-[var(--pn-superficie-2,var(--muted))]">
            {areas.map(({ area, filas }) => {
              const { concedidos, total } = contarPermisos(rol, area, datos.ajustes);
              const abierta = abiertas.has(area.id) || q !== '';
              return (
                <li key={area.id} className="border-t border-border first:border-0">
                  <button
                    type="button"
                    aria-expanded={abierta}
                    onClick={() => setAbiertas(s => { const n = new Set(s); if (n.has(area.id)) n.delete(area.id); else n.add(area.id); return n; })}
                    className="flex min-h-10 w-full items-center gap-2.5 px-3 text-left text-[length:var(--pn-letra,0.8125rem)]"
                  >
                    <Casilla marcada={concedidos === total} parcial={concedidos > 0 && concedidos < total} etiqueta={area.nombre} />
                    <span className="flex-1 font-medium">{area.nombre}</span>
                    <span className="tabular-nums text-muted-foreground">{concedidos}/{total}</span>
                    <ChevronDown size={14} aria-hidden className={cn('transition-transform', abierta && 'rotate-180')} />
                  </button>
                  {abierta && (
                    <ul className="space-y-1 pb-2 pl-9 pr-3">
                      {filas.map(p => {
                        const si = p.lo(rol, datos.ajustes);
                        const editable = p.ajuste === rol && puedeTocar;
                        return (
                          <li key={p.id}>
                            <label className="flex min-h-8 items-center gap-2.5 text-[length:var(--pn-letra,0.8125rem)]">
                              <input type="checkbox" checked={si} disabled={!editable || guardando} onChange={e => void cambiarAjuste(e.target.checked)} className="size-4 accent-[var(--pn-boton,#101010)]" />
                              <span className={cn('flex-1', !si && 'text-muted-foreground')}>{p.nombre}</span>
                              {p.ajuste === rol && <span className="rounded-full bg-info/15 px-2 py-0.5 text-[length:var(--pn-letra-s,0.75rem)] font-medium text-info">Ajustable</span>}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          {areas.length === 0 && <p className="p-3 text-center text-sm text-muted-foreground">Ningún permiso con ese nombre.</p>}
        </div>
      </Bloque>
      {message && <Toast message={message} variant={variant} onDismiss={dismiss} />}
    </PaginaUsuarios>
  );
}

function Casilla({ marcada, parcial, etiqueta }: { marcada: boolean; parcial: boolean; etiqueta: string }) {
  return (
    <span
      role="img"
      aria-label={`${etiqueta}: ${marcada ? 'todos' : parcial ? 'algunos' : 'ninguno'}`}
      className={cn('flex size-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold leading-none', marcada || parcial ? 'border-transparent bg-foreground text-background' : 'border-input bg-card')}
    >
      {marcada ? '✓' : parcial ? '−' : ''}
    </span>
  );
}
