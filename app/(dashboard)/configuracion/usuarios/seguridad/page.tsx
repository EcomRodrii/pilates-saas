'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { Bloque, BOTON_SUAVE, Cargando, PaginaUsuarios, TARJETA } from '@/components/usuarios/piezas';
import { pedirUsuarios, useUsuarios } from '@/components/usuarios/use-usuarios';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cn } from '@/lib/utils';

const TEXTO = 'text-[length:var(--pn-letra,0.8125rem)] text-muted-foreground';

export default function SeguridadUsuariosPage() {
  const { datos } = useUsuarios();
  const [exigir, setExigir] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preguntar, setPreguntar] = useState(false);
  const soyPropietaria = datos?.yo.rol === 'PROPIETARIO';

  const leer = useCallback(() => pedirUsuarios<{ exigir: boolean }>('/api/estudio/doble-factor')
    .then(r => { if (r.ok) setExigir(r.datos.exigir === true); else setError(r.error); }), []);
  useEffect(() => { if (soyPropietaria) void leer(); }, [soyPropietaria, leer]);

  async function cambiar() {
    setError(null);
    const r = await pedirUsuarios<{ exigir: boolean }>('/api/estudio/doble-factor', { method: 'PUT', body: { exigir: !exigir } });
    if (r.ok) setExigir(r.datos.exigir === true); else setError(r.error);
  }

  if (!datos) return <Cargando />;
  const Escudo = exigir ? ShieldCheck : ShieldAlert;

  return (
    <PaginaUsuarios titulo="Seguridad" migas={[{ nombre: 'Usuarios', href: '/configuracion/usuarios' }]}>
      {!soyPropietaria ? (
        <div className={cn(TARJETA, 'p-4', TEXTO)}>La seguridad de las cuentas la cambia el propietario.</div>
      ) : (
        <>
          <Bloque
            titulo={exigir === null ? 'Verificación en dos pasos' : exigir ? 'La verificación en dos pasos es obligatoria' : 'La verificación en dos pasos no es obligatoria'}
            accion={<button type="button" className={BOTON_SUAVE} disabled={exigir === null} onClick={() => setPreguntar(true)}>Cambiar</button>}
          >
            <div className={cn(TARJETA, 'flex gap-2.5 p-4')}>
              <Escudo size={16} aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
              <p className={TEXTO}>Se exige a todo el equipo a la vez, no persona por persona. Cada uno la activa en «Mi perfil».</p>
            </div>
            {error && <p role="alert" className="text-[length:var(--pn-letra,0.8125rem)] text-destructive">{error}</p>}
          </Bloque>
          <Bloque titulo="Registros de actividad de usuario">
            <div className={cn(TARJETA, 'flex items-center justify-between gap-3 p-4')}>
              <p className={TEXTO}>Revisa lo que ha hecho cada usuario.</p>
              <Link href="/configuracion/usuarios/actividad" className={BOTON_SUAVE}>Ver</Link>
            </div>
          </Bloque>
        </>
      )}
      <ConfirmDialog
        open={preguntar}
        onOpenChange={setPreguntar}
        titulo={exigir ? '¿Dejar de exigirla?' : '¿Exigirla a todo el equipo?'}
        descripcion={exigir ? 'Cada persona podrá entrar solo con su contraseña o con Google.' : 'Quien no la tenga activada tendrá que activarla para entrar al panel.'}
        textoConfirmar={exigir ? 'Dejar de exigirla' : 'Exigirla'}
        onConfirm={() => void cambiar()}
      />
    </PaginaUsuarios>
  );
}
