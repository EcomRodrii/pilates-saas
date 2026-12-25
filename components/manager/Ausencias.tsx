'use client';

// Ausencias del instructor. Lo que decide vive en `/api/portal/instructora/ausencias`.

import { useCallback, useState } from 'react';
import { useManager } from './contexto';
import { HojaAcciones } from './hojas';
import { Cabecera, Esqueleto, Pantalla, Seccion } from './piezas';
import { Fallo, useServidor } from './use-servidor';
import { useEnLinea } from './usos';
import { ErrorGestion } from '@/lib/gestion/cliente';
import { borrarAusencia, crearAusencia, leerAusencias } from '@/lib/gestion/cliente-instructor';
import {
  TIPOS_AUSENCIA_APP, ausenciasVigentes, errorRangoAusencia, etiquetaTipoAusencia, textoAusenciaGuardada,
  type AusenciaVista, type TipoAusencia,
} from '@/lib/student/perfil-instructora';
import { fechaCorta, hoyISO } from '@/lib/student/formato';

export function Ausencias() {
  const { sesion, alCaducar } = useManager();
  const enLinea = useEnLinea();
  const hoy = hoyISO();
  const [vuelta, setVuelta] = useState(0);
  const cargar = useCallback(() => { void vuelta; return leerAusencias(sesion); }, [sesion, vuelta]);
  const { datos, error, reintentar } = useServidor(cargar);

  const [tipo, setTipo] = useState<TipoAusencia>('VACACIONES');
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(hoy);
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; mal: boolean } | null>(null);
  const [quitar, setQuitar] = useState<AusenciaVista | null>(null);
  const vigentes = ausenciasVigentes(datos ?? [], hoy);

  const fallo = (e: unknown, respaldo: string) => {
    if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
    setAviso({ mal: true, texto: e instanceof ErrorGestion ? e.message : respaldo });
  };

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (guardando) return;
    const invalido = errorRangoAusencia(desde, hasta);
    if (invalido) { setAviso({ mal: true, texto: invalido }); return; }
    setGuardando(true);
    setAviso(null);
    try {
      const clases = await crearAusencia(sesion, { tipo, desde, hasta, motivo });
      setMotivo('');
      setAviso({ mal: false, texto: textoAusenciaGuardada(clases) });
      setVuelta((v) => v + 1);
    } catch (e) {
      fallo(e, 'No hemos podido guardar tu ausencia. Vuelve a intentarlo.');
    }
    setGuardando(false);
  };

  const confirmarQuitar = async (a: AusenciaVista) => {
    setAviso(null);
    try {
      await borrarAusencia(sesion, a.id);
      setAviso({ mal: false, texto: 'Ausencia quitada' });
      setVuelta((v) => v + 1);
    } catch (e) {
      fallo(e, 'No hemos podido quitar la ausencia. Vuelve a intentarlo.');
    }
  };

  return (
    <Pantalla>
      <Cabecera atras titulo="Ausencias" sub="Mientras estés fuera no te pedirán cubrir clases" />
      <form className="gm-formulario gm-seccion" onSubmit={guardar} aria-label="Nueva ausencia">
        <div className="gm-campos">
          <label className="gm-campo">Tipo
            <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoAusencia)}>
              {TIPOS_AUSENCIA_APP.map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}
            </select>
          </label>
          <div className="gm-campos-fila">
            <label className="gm-campo">Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
            <label className="gm-campo">Hasta<input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} /></label>
          </div>
          <label className="gm-campo">Motivo (opcional, sin detalles de salud)
            <input value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} />
          </label>
        </div>
        {aviso && <p role={aviso.mal ? 'alert' : 'status'} className="gm-nota" data-error={aviso.mal || undefined}>{aviso.texto}</p>}
        <div className="gm-formulario-pie">
          <button type="submit" className="gm-boton" disabled={!enLinea || guardando}>{guardando ? 'Guardando…' : 'Guardar ausencia'}</button>
        </div>
        <p className="gm-nota">Tus clases de esas fechas siguen a tu nombre: si necesitas que alguien las dé, avisa al estudio.</p>
      </form>

      {error ? <Fallo error={error} reintentar={reintentar} /> : !datos ? <Esqueleto filas={2} /> : vigentes.length > 0 && (
        <Seccion titulo="Apuntadas">
          {vigentes.map((a) => (
            <li key={a.id}>
              <button type="button" className="gm-fila gm-fila-boton" disabled={!enLinea} onClick={() => setQuitar(a)}>
                <span className="gm-fila-centro">
                  <span className="gm-fila-titulo">{etiquetaTipoAusencia(a.tipo)}</span>
                  <span className="gm-fila-detalle">{fechaCorta(a.desde)} – {fechaCorta(a.hasta)}</span>
                </span>
                <span className="gm-fila-dato">Quitar</span>
              </button>
            </li>
          ))}
        </Seccion>
      )}

      <HojaAcciones
        confirmar
        abierta={quitar != null}
        titulo="¿Quitar esta ausencia?"
        sub={quitar ? `${fechaCorta(quitar.desde)} – ${fechaCorta(quitar.hasta)}` : undefined}
        acciones={[{ texto: 'Quitar ausencia', peligro: true, alElegir: () => { if (quitar) void confirmarQuitar(quitar); } }]}
        alCerrar={() => setQuitar(null)}
      />
    </Pantalla>
  );
}
