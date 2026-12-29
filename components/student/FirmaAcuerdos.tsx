'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Sheet } from '@/components/student/ui/Sheet';
import { useEstudio } from '@/components/student/contexto';
import { StudioHeader } from '@/components/student/shell/StudioHeader';
import { Button } from '@/components/student/ui/Button';
import { useOnline } from '@/lib/student/useOnline';
import { enviarFirma, getEstadoFirma, type EstadoFirmaRemoto } from '@/lib/student/firma-acuerdos';
import { validarTrazo, type Trazo } from '@/lib/firma-acuerdos';

/**
 * Los acuerdos del estudio, antes de dejarla reservar: lee el texto, firma con el dedo y se guarda en el
 * servidor. Se abre sola cuando reservar devuelve `falta-firma`; al firmar vuelve a lo que estaba haciendo.
 *
 * El trazo se guarda en una cuadrícula 0..1000 (independiente del tamaño de pantalla). «Firmar» no se activa
 * hasta que hay una firma de verdad (`validarTrazo`, la misma función que el servidor).
 *
 * `enHoja`: dentro de la «Reserva» (su fila «Acuerdos»), en vez de ocupar la app: se firma ANTES de pagar y no después de
 * que el cobro lo rechace, que se llevaba por delante la tarjeta ya escrita. Mismo texto, mismo trazo y mismo servidor.
 */
export function FirmaAcuerdos({ sesionId, onCerrar, enHoja }: {
  sesionId: string | null; onCerrar: () => void;
  enHoja?: { abierta: boolean; inicial: EstadoFirmaRemoto; /** Lo demás que acepta (las condiciones del estudio). */ antes?: ReactNode; onFirmado: () => void };
}) {
  const { estudio } = useEstudio();
  const { online } = useOnline();
  const [estado, setEstado] = useState<EstadoFirmaRemoto | null | undefined>(enHoja?.inicial);
  const [trazo, setTrazo] = useState<Trazo>([]);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const dibujando = useRef(false);

  const yaLeido = !!enHoja;
  useEffect(() => {
    if (yaLeido) return;
    let vivo = true;
    void getEstadoFirma(estudio.id, sesionId).then((e) => { if (vivo) setEstado(e); });
    return () => { vivo = false; };
  }, [estudio.id, sesionId, yaLeido]);

  // Ya no hace falta firmar (otra pestaña, el estudio lo apagó): se cierra sola.
  const alFirmar = enHoja?.onFirmado ?? onCerrar;
  useEffect(() => { if (estado && !estado.necesita) alFirmar(); }, [estado, alFirmar]);

  const pintar = (t: Trazo) => {
    const c = lienzo.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5 * (c.width / c.clientWidth || 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1b1b1f';
    for (const linea of t) {
      ctx.beginPath();
      linea.forEach(([x, y], i) => {
        const px = (x / 1000) * c.width, py = (y / 1000) * c.height;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      if (linea.length === 1) ctx.lineTo((linea[0][0] / 1000) * c.width + 0.1, (linea[0][1] / 1000) * c.height);
      ctx.stroke();
    }
  };
  useEffect(() => {
    const c = lienzo.current;
    if (!c) return;
    c.width = c.clientWidth * (window.devicePixelRatio || 1);
    c.height = c.clientHeight * (window.devicePixelRatio || 1);
    pintar(trazo);
  });

  const punto = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    const cl = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
    return [cl(((e.clientX - r.left) / r.width) * 1000), cl(((e.clientY - r.top) / r.height) * 1000)];
  };
  const empezar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dibujando.current = true;
    setError('');
    const p = punto(e);
    setTrazo((t) => [...t, [p]]);
  };
  const mover = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dibujando.current) return;
    const p = punto(e);
    setTrazo((t) => {
      if (t.length === 0) return t;
      const ult = t[t.length - 1];
      if (ult.length >= 800) return t;
      return [...t.slice(0, -1), [...ult, p]];
    });
  };
  const terminar = () => { dibujando.current = false; };

  const firmable = validarTrazo(trazo).ok;

  const firmar = async () => {
    if (enviando || !estado?.hash) return;
    const v = validarTrazo(trazo);
    if (!v.ok) { setError(v.error); return; }
    setEnviando(true);
    const r = await enviarFirma(estudio.id, sesionId, estado.hash, v.trazo, estado.plantillaId ?? null);
    setEnviando(false);
    if (r.ok) {
      // Puede quedar otro documento obligatorio: el servidor lo dice en la misma respuesta. Si no queda ninguno
      // (o no se sabe), se cierra; el servidor sigue siendo quien cierra la puerta al reservar.
      if (r.estado?.necesita) {
        // El mismo documento otra vez: la firma no ha contado. Se dice, en vez de repetir la pantalla en silencio.
        if (r.estado.hash === estado.hash && (r.estado.plantillaId ?? null) === (estado.plantillaId ?? null)) {
          setError('No hemos podido dar por buena tu firma. Inténtalo de nuevo.');
          return;
        }
        setTrazo([]); setEstado(r.estado); return;
      }
      alFirmar();
      return;
    }
    setError(r.error);
    // El estudio cambió el texto mientras firmaba: se recarga para que lea el nuevo.
    if (r.textoCambiado) {
      setTrazo([]);
      // Si no se puede releer, se queda el que había: al volver a firmar se reintenta (sin él, el botón no hacía nada).
      const nuevo = await getEstadoFirma(estudio.id, sesionId);
      if (nuevo) setEstado(nuevo);
    }
  };

  const nombre = estado?.plantillaId && estado.nombre ? estado.nombre : `Acuerdos de ${estudio.nombre}`;
  const explicacion = (
    <>
      Lee y firma con el dedo para poder reservar.
      {(estado?.pendientes ?? 0) > 1 ? ` Te faltan ${estado?.pendientes} documentos.` : ''}
      {estado?.modo === 'una_vez' ? ' Solo lo pedimos una vez.' : ''}
    </>
  );
  const firma = (
    <div>
      <p className="t-meta" style={{ margin: '0 0 6px 2px', fontWeight: 700 }}>Tu firma</p>
      <canvas
        ref={lienzo}
        role="img"
        aria-label="Zona para firmar con el dedo"
        data-testid="firma-lienzo"
        onPointerDown={empezar}
        onPointerMove={mover}
        onPointerUp={terminar}
        onPointerCancel={terminar}
        style={{ width: '100%', height: 160, touchAction: 'none', borderRadius: 14, border: '1.5px dashed var(--line, #c9c9d0)', background: '#fff' }}
      />
      <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 6 }} onClick={() => { setTrazo([]); setError(''); }} disabled={trazo.length === 0}>
        Borrar firma
      </button>
    </div>
  );
  const avisos = (
    <>
      {error && <p role="alert" className="note note--danger">{error}</p>}
      {!online && <p className="note note--warn">Necesitas conexión para firmar.</p>}
    </>
  );
  const boton = <Button full loading={enviando} disabled={!firmable || !online} onClick={() => void firmar()}>{enHoja ? 'Firmar y aceptar' : 'Firmar'}</Button>;

  if (enHoja) {
    return (
      <Sheet open={enHoja.abierta} onClose={() => { if (!enviando) onCerrar(); }} label="Acuerdos" alta={{ titulo: 'Acuerdos', pie: boton }}>
        <div className="reserva__acuerdos" data-testid="firma-acuerdos">
          {enHoja.antes}
          <h3>{nombre}</h3>
          <p className="reserva__acuerdos-nota">{explicacion}</p>
          <p tabIndex={0} aria-label="Texto de los acuerdos">{estado?.texto}</p>
          {firma}
          {avisos}
        </div>
      </Sheet>
    );
  }

  return (
    <div className="shell" role="dialog" aria-modal="true" aria-labelledby="firma-titulo" data-testid="firma-acuerdos">
      <StudioHeader />
      <main className="page" style={{ paddingBottom: 'calc(var(--s-6) + var(--safe-bottom))' }}>
        <div className="px stack a-up" style={{ ['--gap' as string]: 'var(--s-4)', marginTop: 18, maxWidth: 520 }}>
          <div>
            <h1 id="firma-titulo" className="t-h1">{nombre}</h1>
            <p className="t-body t-dim" style={{ marginTop: 8 }}>{explicacion}</p>
          </div>

          {estado === undefined && <p className="t-body t-dim" aria-busy="true">Cargando…</p>}
          {estado === null && <p role="alert" className="note note--danger">No hemos podido cargar los acuerdos. Inténtalo de nuevo.</p>}

          {estado?.texto && (
            <>
              <section
                tabIndex={0}
                aria-label="Texto de los acuerdos"
                className="t-body"
                style={{ whiteSpace: 'pre-wrap', maxHeight: '38vh', overflowY: 'auto', padding: 14, borderRadius: 14, background: 'var(--surface-2, #f4f4f6)' }}
              >
                {estado.texto}
              </section>
              {firma}
              {avisos}
              {boton}
            </>
          )}
          <Button variant="ghost" full onClick={onCerrar}>Ahora no</Button>
        </div>
      </main>
      <div id="student-portal-host" />
    </div>
  );
}
