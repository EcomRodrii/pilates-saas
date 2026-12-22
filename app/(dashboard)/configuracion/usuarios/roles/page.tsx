'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Download, Search } from 'lucide-react';
import { BOTON_SUAVE, CAMPO, ENCABEZADO_TABLA, PaginaUsuarios, TARJETA } from '@/components/usuarios/piezas';
import { useUsuarios } from '@/components/usuarios/use-usuarios';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';
import { AREAS_DE_PERMISOS, contarPermisos } from '@/lib/permisos-areas';
import { descargarCsv } from '@/lib/usuarios/csv';
import { ROLES_EN_ORDEN, DONDE_TRABAJA } from '@/lib/usuarios/roles';
import { cn } from '@/lib/utils';

export default function RolesPage() {
  const { datos } = useUsuarios();
  const [busca, setBusca] = useState('');
  const filas = ROLES_EN_ORDEN
    .filter(r => ETIQUETA_ROL[r].label.toLowerCase().includes(busca.trim().toLowerCase()))
    .map(r => ({
      rol: r,
      nombre: ETIQUETA_ROL[r].label,
      donde: DONDE_TRABAJA[r],
      personas: datos ? datos.usuarios.filter(u => u.rol === r && u.estado !== 'DE_BAJA').length : null,
    }));

  function exportar() {
    descargarCsv('roles.csv', [
      ['Rol', 'Área', 'Permiso', 'Concedido'],
      ...ROLES_EN_ORDEN.flatMap(r => AREAS_DE_PERMISOS.flatMap(a => a.permisos.map(p => [
        ETIQUETA_ROL[r].label, a.nombre, p.nombre, datos ? (p.lo(r, datos.ajustes) ? 'Sí' : 'No') : '',
      ]))),
    ]);
  }

  return (
    <PaginaUsuarios
      titulo="Roles"
      migas={[{ nombre: 'Usuarios', href: '/configuracion/usuarios' }]}
      acciones={<button type="button" onClick={exportar} disabled={!datos} className={BOTON_SUAVE}><Download size={14} aria-hidden />Exportar</button>}
    >
      <div className={TARJETA}>
        <div className="flex items-center gap-2 p-2">
          <span className="rounded-full bg-[var(--pn-superficie-3,var(--muted))] px-3 py-1 text-[length:var(--pn-letra,0.8125rem)] font-medium">Todos</span>
          <label className="relative ml-auto block w-48">
            <Search size={14} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar rol" placeholder="Buscar" className={cn(CAMPO, 'pl-8')} />
          </label>
        </div>
        <table className="w-full">
          <thead className={ENCABEZADO_TABLA}>
            <tr><th className="px-4 py-1.5">Nombre</th><th className="px-2 py-1.5">Trabaja en</th><th className="px-2 py-1.5 text-right">Permisos</th><th className="px-4 py-1.5 text-right">Personas</th></tr>
          </thead>
          <tbody>
            {filas.map(f => {
              const total = datos && AREAS_DE_PERMISOS.reduce((n, a) => n + contarPermisos(f.rol, a, datos.ajustes).concedidos, 0);
              return (
                <tr key={f.rol} className="border-t border-border hover:bg-muted/50">
                  <td className="px-4 py-2.5"><Link href={`/configuracion/usuarios/roles/${f.rol}`} className="block font-medium text-foreground hover:underline">{f.nombre}</Link></td>
                  <td className="px-2 py-2.5 text-muted-foreground">{f.donde}</td>
                  <td className="px-2 py-2.5 text-right text-muted-foreground">{total ?? '—'}</td>
                  <td className="px-4 py-2.5 text-right text-muted-foreground">{f.personas ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {filas.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Ningún rol con ese nombre.</p>}
      </div>
      <p className="text-[length:var(--pn-letra,0.8125rem)] text-muted-foreground">Son los roles de Tentare. Para ver qué puede hacer cada uno, ábrelo.</p>
    </PaginaUsuarios>
  );
}
