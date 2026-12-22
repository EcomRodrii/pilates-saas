'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Download, Plus, ShieldAlert, ShieldCheck } from 'lucide-react';
import { BOTON_PRINCIPAL, BOTON_SUAVE, Cargando, ENCABEZADO_TABLA, EtiquetaEstado, Fallo, PaginaUsuarios, TARJETA } from '@/components/usuarios/piezas';
import { pedirUsuarios, useUsuarios } from '@/components/usuarios/use-usuarios';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';
import { ETIQUETA_ESTADO_USUARIO } from '@/lib/usuarios/reglas';
import { descargarCsv } from '@/lib/usuarios/csv';
import type { Usuario } from '@/lib/usuarios/tipos';
import { cn } from '@/lib/utils';

const rolDe = (u: Usuario) => (u.esDuena ? `${ETIQUETA_ROL[u.rol].label} (cuenta propietaria)` : ETIQUETA_ROL[u.rol].label);
const CASILLA = 'size-4 rounded accent-[var(--pn-boton,#101010)]';

export default function UsuariosPage() {
  const { datos, error, recargar } = useUsuarios();
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set());
  // La verificación en dos pasos es un ajuste del estudio y solo lo lee la propietaria.
  const [exigida, setExigida] = useState<boolean | null>(null);
  const soyPropietaria = datos?.yo.rol === 'PROPIETARIO';
  useEffect(() => {
    if (!soyPropietaria) return;
    void pedirUsuarios<{ exigir: boolean }>('/api/estudio/doble-factor').then(r => { if (r.ok) setExigida(r.datos.exigir === true); });
  }, [soyPropietaria]);

  if (error) return <PaginaUsuarios titulo="Usuarios"><Fallo mensaje={error} reintentar={recargar} /></PaginaUsuarios>;
  if (!datos) return <Cargando />;

  const usuarios = datos.usuarios;
  const todos = usuarios.length > 0 && usuarios.every(u => marcados.has(u.id));
  const alternar = (id: string) => setMarcados(prev => {
    const s = new Set(prev);
    if (!s.delete(id)) s.add(id);
    return s;
  });
  const exportar = () => descargarCsv('usuarios.csv', [
    ['Nombre', 'Correo', 'Estado', 'Rol', 'Da clases'],
    ...usuarios.filter(u => marcados.size === 0 || marcados.has(u.id))
      .map(u => [u.nombre, u.email ?? '', ETIQUETA_ESTADO_USUARIO[u.estado], rolDe(u), u.daClases ? 'Sí' : 'No']),
  ]);
  const Escudo = exigida ? ShieldCheck : ShieldAlert;
  const textoEscudo = exigida ? 'Se le exige la verificación en dos pasos' : 'No se le exige la verificación en dos pasos';

  return (
    <PaginaUsuarios
      titulo="Usuarios"
      acciones={<>
        <button type="button" onClick={exportar} className={BOTON_SUAVE}><Download size={14} aria-hidden />{marcados.size ? `Exportar (${marcados.size})` : 'Exportar'}</button>
        <Link href="/configuracion/usuarios/nuevo" className={BOTON_PRINCIPAL}><Plus size={14} aria-hidden />Usuarios</Link>
      </>}
    >
      <div className={cn(TARJETA, 'p-2')}>
        <div role="table" aria-label="Usuarios" className="text-[length:var(--pn-letra,0.8125rem)]">
          <div role="row" className={cn(ENCABEZADO_TABLA, 'flex items-center gap-3 rounded-lg px-2 py-1.5')}>
            <span role="columnheader">
              <input type="checkbox" className={CASILLA} aria-label="Elegir todos" checked={todos}
                onChange={() => setMarcados(todos ? new Set() : new Set(usuarios.map(u => u.id)))} />
            </span>
            <span role="columnheader" className="flex-1 sm:w-48 sm:flex-none">Usuario</span>
            <span role="columnheader" className="w-24">Estado</span>
            <span role="columnheader" className="hidden flex-1 sm:block">Rol</span>
          </div>
          {usuarios.map(u => (
            <div role="row" key={u.id} className="flex items-center gap-3 border-b border-border px-2 py-2.5 last:border-0 hover:bg-muted/50">
              <span role="cell"><input type="checkbox" className={CASILLA} aria-label={`Elegir a ${u.nombre}`} checked={marcados.has(u.id)} onChange={() => alternar(u.id)} /></span>
              <span role="cell" className="min-w-0 flex-1 sm:w-48 sm:flex-none">
                <Link href={`/configuracion/usuarios/${u.id}`} className="block truncate font-medium text-foreground hover:underline">{u.nombre}</Link>
                <span className="block truncate text-muted-foreground">{u.email ?? 'Sin correo'}</span>
                <span className="block truncate text-muted-foreground sm:hidden">{rolDe(u)}</span>
              </span>
              <span role="cell" className="flex w-24 items-center gap-2">
                <EtiquetaEstado estado={u.estado} />
                {exigida !== null && <Escudo size={14} role="img" aria-label={textoEscudo} className={exigida ? 'text-success' : 'text-destructive'} />}
              </span>
              <span role="cell" className="hidden min-w-0 flex-1 text-foreground sm:block">{rolDe(u)}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="text-center text-[length:var(--pn-letra-s,0.75rem)] text-muted-foreground">
        Aquí está quién puede entrar. El horario, la tarifa y las clases de cada persona se llevan en <Link href="/equipo" className="underline">Equipo</Link>.
      </p>
    </PaginaUsuarios>
  );
}
