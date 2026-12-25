'use client';

// «Más» de Tentare Manager: quién eres y dónde, cambiar de sede, ir al panel completo (lo estructural y
// avanzado se queda allí) y cerrar sesión.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronRight } from 'lucide-react';
import { useManager } from './contexto';
import { Cabecera, Seccion } from './piezas';
import { BloqueoManager } from '@/components/app-manager/BloqueoManager';
import { guardarSedeActiva, leerSedes, type SedeGestion } from '@/lib/gestion/cliente';
import { vaciarCache } from '@/lib/gestion/cache-lectura';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';
import { cambiarDeSede } from '@/lib/cambio-de-sede';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';

function almacen(tipo: 'local' | 'session'): Storage | null {
  try { return tipo === 'local' ? window.localStorage : window.sessionStorage; } catch { return null; }
}

export function Mas() {
  const { sesion, salir } = useManager();
  const [sedes, setSedes] = useState<SedeGestion[]>([]);
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void leerSedes().then((s) => { if (vivo) setSedes(s); });
    return () => { vivo = false; };
  }, []);

  const elegirSede = async (s: SedeGestion) => {
    if (s.id === sesion.studioId || cambiando) return;
    setCambiando(s.id);
    setError(null);
    vaciarCache(almacen('local'));
    const ok = await cambiarDeSede(
      { guardar: guardarSedeActiva, sesion: almacen('session'), local: almacen('local'), ir: (u) => window.location.assign(u) },
      sesion.userId, s.id, s.nombre, INICIO_MANAGER,
    );
    if (!ok) { setCambiando(null); setError('No se ha podido cambiar de sede. Vuelve a intentarlo.'); }
  };

  const yo = (
    <span className="gm-fila-centro">
      <span className="gm-fila-titulo">{sesion.nombre || 'Tu cuenta'}</span>
      <span className="gm-fila-detalle">{ETIQUETA_ROL[sesion.rol]?.label ?? ''} · {sesion.estudio}</span>
    </span>
  );

  return (
    <main className="gm-pantalla">
      <Cabecera titulo="Más" />
      <Seccion etiqueta="Tu cuenta">
        {sesion.rol === 'INSTRUCTOR' ? (
          <li>
            <Link href="/manager/perfil" className="gm-fila gm-fila-boton">
              {yo}
              <span className="gm-fila-dato">Editar perfil</span>
              <ChevronRight aria-hidden className="gm-chevron" size={18} />
            </Link>
          </li>
        ) : <li className="gm-fila">{yo}</li>}
      </Seccion>

      {sesion.rol === 'INSTRUCTOR' && (
        <Seccion titulo="Tu trabajo">
          {[['/manager/fichar', 'Fichar'], ['/manager/disponibilidad', 'Disponibilidad'], ['/manager/ausencias', 'Ausencias']].map(([href, texto]) => (
            <li key={href}>
              <Link href={href} className="gm-fila gm-fila-boton">
                <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span></span>
                <ChevronRight aria-hidden className="gm-chevron" size={18} />
              </Link>
            </li>
          ))}
        </Seccion>
      )}

      {sedes.length > 1 && (
        <Seccion titulo="Sede">
          {sedes.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="gm-fila gm-fila-boton"
                aria-pressed={s.id === sesion.studioId}
                aria-busy={cambiando === s.id || undefined}
                disabled={cambiando != null}
                onClick={() => void elegirSede(s)}
              >
                <span className="gm-fila-centro"><span className="gm-fila-titulo">{s.nombre}</span></span>
                {s.id === sesion.studioId && <Check aria-hidden size={18} className="gm-check" />}
              </button>
            </li>
          ))}
        </Seccion>
      )}
      {error && <p role="alert" className="gm-nota" data-error>{error}</p>}

      {/* En la app de iOS no se salta al panel: allí hay pantallas de compra que Apple no deja enseñar. */}
      {sesion.capacidades.abrirPanel && (
        <div data-fuera-manager>
          <Seccion etiqueta="Panel">
            <li><a href="/dashboard" className="gm-fila gm-fila-boton"><span className="gm-fila-centro"><span className="gm-fila-titulo">Abrir el panel completo</span></span></a></li>
          </Seccion>
        </div>
      )}

      <BloqueoManager />

      <Seccion etiqueta="Sesión">
        <li>
          <button type="button" className="gm-fila gm-fila-boton gm-peligro" onClick={() => void salir()}>
            <span className="gm-fila-centro"><span className="gm-fila-titulo">Cerrar sesión</span></span>
          </button>
        </li>
      </Seccion>
    </main>
  );
}
