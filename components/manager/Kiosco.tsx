'use client';

// El modo kiosco de Tentare Manager: un móvil o una tableta en la puerta, y cada persona enseña su QR a la pantalla.
//
// Es el mismo escáner del equipo (`useEscaneoAcceso`, contra las clases de ahora) sin nadie delante que decida: no
// aprueba, no abre la puerta ni deshace, y quien no pasa solo lee que vaya a recepción (`lib/gestion/kiosco-reglas.ts`).
// Mientras está encendido, ShellManager no pinta otra cosa; se sale con el PIN o cerrando la sesión.

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ConciergeBell } from 'lucide-react';
import { useRouter } from './enlace';
import { useManager } from './contexto';
import { AccesoConQr } from './AccesoConQr';
import { ConfirmarSalida } from './ConfirmarSalida';
import { CasillasPin } from './formulario';
import { HojaCompleta } from './hojas';
import { Cabecera, Pantalla, Vacio } from './piezas';
import { SoloSi } from './SoloSi';
import { guardarKiosco } from './use-kiosco';
import { useEnLinea } from './usos';
import { useEscaneoAcceso } from '@/components/acceso/use-escaneo-acceso';
import { callarDispositivo, reanudarAvisos } from '@/lib/gestion/avisos-dispositivo';
import { transporteEscaneo } from '@/lib/gestion/cliente';
import { crearMarca, lineaDeClase, NO_ES_TU_QR, pinValido, probarPin, textoKiosco, textoPuerta, type MarcaKiosco } from '@/lib/gestion/kiosco-reglas';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';

/** Lo que se queda cada respuesta antes de dejar paso: quien no pasa tiene que leer más, y elegir clase lleva su rato. */
const PASA_MS = 4_000;
const NO_PASA_MS = 7_000;
const ELEGIR_MS = 20_000;
/** Sin cámara (otra app la tiene, se quitó el permiso): se vuelve a probar sola. */
const CAMARA_MS = 10_000;

/** Solo cifras, y no más de cuatro. */
const soloPin = (texto: string) => texto.replace(/\D/g, '').slice(0, 4);

/** `/manager/kiosco`: encenderlo. */
export function PantallaKiosco() {
  const { sesion } = useManager();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function empezar() {
    if (!pinValido(pin)) { setError('Escribe las 4 cifras del PIN.'); return; }
    const encendido = guardarKiosco(await crearMarca(sesion.userId, pin));
    setError(encendido ? null : 'Este navegador no deja guardar el PIN. Prueba fuera del modo privado.');
    // En la puerta no se leen los avisos del equipo (llevan nombres). Al salir con el PIN vuelven.
    if (encendido) await callarDispositivo();
  }

  return (
    <SoloSi puede={sesion.capacidades.equipo}>
      <Pantalla>
        <Cabecera atras titulo="Modo kiosco" />
        {!sesion.qrAcceso ? (
          <>
            <Vacio titulo="El control de acceso con QR está desactivado" texto={sesion.rol === 'PROPIETARIO' ? 'El kiosco lee ese QR: actívalo y elige el PIN.' : 'Lo activa la propietaria en Configuración.'} />
            {sesion.rol === 'PROPIETARIO' && <ul className="gm-lista"><AccesoConQr /></ul>}
          </>
        ) : (
          <form className="gm-kiosco-encender" onSubmit={(e) => { e.preventDefault(); void empezar(); }}>
            <h2 className="gm-vacio-titulo">Inventa un PIN para salir</h2>
            <p>Este dispositivo se queda en la puerta y cada persona le enseña su QR. Para volver a Tentare se pide este PIN.</p>
            <CasillasPin nombre="PIN de 4 cifras para salir" valor={pin} alCambiar={(texto) => { setPin(soloPin(texto)); setError(null); }} />
            {error && <p role="alert" data-error>{error}</p>}
            <button type="submit" className="gm-boton">Empezar</button>
            <p>En un iPad, enciende también Acceso Guiado: así nadie sale a otra aplicación.</p>
          </form>
        )}
      </Pantalla>
    </SoloSi>
  );
}

/** El kiosco encendido, a pantalla completa. Con el estudio cerrado sigue aquí, sin cámara: quien pase por la puerta no sale de él. */
export function Kiosco({ marca, cerrado }: { marca: MarcaKiosco; cerrado: boolean }) {
  const { sesion } = useManager();
  const [vez, setVez] = useState(0);
  const [saliendo, setSaliendo] = useState(false);
  const cerrar = useCallback(() => setSaliendo(false), []);

  // Al volver (se bloqueó, o se pasó por otra app) el sistema puede haber parado la cámara: se enciende de nuevo.
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible') setVez((n) => n + 1); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, []);
  // La pantalla no se apaga mientras esté en la puerta. Donde no se pueda, manda el ajuste del dispositivo.
  useEffect(() => {
    let vivo = true;
    let bloqueo: WakeLockSentinel | null = null;
    navigator.wakeLock?.request('screen').then((b) => { if (vivo) bloqueo = b; else void b.release(); }).catch(() => {});
    return () => { vivo = false; void bloqueo?.release(); };
  }, [vez]);

  return (
    <main>
      <div className="gm-kiosco">
        <p className="gm-kiosco-estudio">{sesion.estudio}</p>
        {sesion.qrAcceso && !cerrado ? <Puerta key={vez} /> : <Rotulo {...textoPuerta({ cerrado, qrAcceso: sesion.qrAcceso, enLinea: true, sinCamara: false, error: null })} />}
        <button type="button" className="gm-kiosco-salir" onClick={() => setSaliendo(true)}>Salir del kiosco</button>
      </div>
      <SalirDelKiosco marca={marca} abierta={saliendo} alCerrar={cerrar} />
    </main>
  );
}

/** El mismo hueco siempre: así un lector de pantalla dice lo que cambia. */
function Rotulo({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="gm-kiosco-texto" role="status">
      <h1>{titulo}</h1>
      <p className="gm-kiosco-ayuda">{texto}</p>
    </div>
  );
}

function Puerta() {
  const { sesion } = useManager();
  const enLinea = useEnLinea();
  const { videoRef, camara, encender, resultado, error, enviando, seCierra, cerrar, elegirClase } = useEscaneoAcceso({
    transporte: transporteEscaneo(sesion, null),
    sesionId: null,
    cierreMs: PASA_MS,
    textoNoEsQr: NO_ES_TU_QR,
    retenerSiempre: true,
    // Sin `alCaducar`: el servidor contesta «sin sesión» también cuando le falla una lectura, y se iría a la pantalla de
    // entrar con la sesión viva. Si de verdad se ha acabado, lo dice auth y lo atiende ShellManager.
  });
  // Sin nadie que toque «Encender»: arranca sola, y si se corta o no se la dejan, lo intenta otra vez.
  useEffect(() => {
    if (camara === 'apagada') { void encender(true); return; }
    if (camara !== 'sin-permiso') return;
    const id = setTimeout(() => void encender(true), CAMARA_MS);
    return () => clearTimeout(id);
  }, [camara, encender]);

  // Se queda dicho hasta que haya imagen: cada reintento pasa un momento por «pidiendo» y el texto bailaría.
  const [sinCamara, setSinCamara] = useState(false);
  if (camara === 'sin-permiso' && !sinCamara) setSinCamara(true);
  if (camara === 'activa' && sinCamara) setSinCamara(false);

  // Aquí nadie toca «Escanear otra»: todo se cierra solo, también lo que en el escáner espera a alguien.
  const espera = resultado ? (seCierra ? 0 : resultado.candidatas.length > 0 ? ELEGIR_MS : NO_PASA_MS) : error ? NO_PASA_MS : 0;
  useEffect(() => {
    if (!espera) return;
    const id = setTimeout(cerrar, espera);
    return () => clearTimeout(id);
  }, [espera, resultado, error, cerrar]);

  const respuesta = resultado && textoKiosco(resultado);
  const Icono = respuesta?.tono === 'bien' ? CheckCircle2 : ConciergeBell;
  return (
    <>
      <div className="gm-visor gm-kiosco-visor">
        <video ref={videoRef} playsInline muted />
        {camara === 'activa' && <div className="gm-visor-marco" aria-hidden />}
        {camara !== 'activa' && (
          <div className="gm-visor-estado">
            {sinCamara ? (
              <>
                <p>No podemos usar la cámara. Si llevas el estudio, revisa su permiso en los ajustes del dispositivo.</p>
                <button type="button" className="gm-boton" onClick={() => void encender(true)}>Probar otra vez</button>
              </>
            ) : <p>Encendiendo la cámara…</p>}
          </div>
        )}
        {enviando && <p className="gm-visor-comprobando" role="status">Comprobando…</p>}
      </div>
      <Rotulo {...textoPuerta({ cerrado: false, qrAcceso: true, enLinea, sinCamara, error })} />

      {resultado && respuesta && (
        <section className="gm-kiosco-respuesta" data-testid="kiosco-respuesta" data-tono={respuesta.tono} role="alert">
          <Icono aria-hidden className="gm-kiosco-icono" strokeWidth={1.6} />
          <p className="gm-kiosco-titulo">{respuesta.titulo}</p>
          {respuesta.texto && <p>{respuesta.texto}</p>}
          {resultado.candidatas.map((c) => (
            <button key={c.id} type="button" className="gm-kiosco-clase" disabled={enviando} onClick={() => elegirClase(c.id)}>
              {lineaDeClase(c)}
            </button>
          ))}
          {error && <p>No hemos podido apuntarte. Pasa por recepción.</p>}
        </section>
      )}
    </>
  );
}

function SalirDelKiosco({ marca, abierta, alCerrar }: { marca: MarcaKiosco; abierta: boolean; alCerrar: () => void }) {
  const { sesion, salir } = useManager();
  const router = useRouter();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [olvidado, setOlvidado] = useState(false);
  const cerrar = useCallback(() => { setPin(''); setError(null); setOlvidado(false); alCerrar(); }, [alCerrar]);

  // Abierta tapa la cámara: si alguien la abre y se va, se quita sola.
  useEffect(() => {
    if (!abierta) return;
    const id = setTimeout(cerrar, ELEGIR_MS);
    return () => clearTimeout(id);
  }, [abierta, pin, olvidado, cerrar]);

  async function escribir(texto: string) {
    const nuevo = soloPin(texto);
    setPin(nuevo);
    setError(null);
    if (!pinValido(nuevo)) return;
    const r = await probarPin(marca, nuevo, Date.now());
    if (r.ok) { router.replace(INICIO_MANAGER); guardarKiosco(null); void reanudarAvisos(sesion.studioId); return; }
    guardarKiosco(r.marca);
    setPin('');
    setError(r.error);
  }

  return (
    <>
      <HojaCompleta abierta={abierta && !olvidado} titulo="Salir del kiosco" alCerrar={() => { if (!olvidado) cerrar(); }}>
        <div className="gm-kiosco-pin">
          <p>Las 4 cifras que elegiste al encenderlo.</p>
          <CasillasPin nombre="PIN" oculto primero valor={pin} alCambiar={(texto) => void escribir(texto)} />
          {error && <p role="alert" data-error>{error}</p>}
          <button type="button" className="gm-enlace" onClick={() => { setPin(''); setOlvidado(true); }}>No sé el PIN</button>
        </div>
      </HojaCompleta>
      <ConfirmarSalida
        sinPin
        abierta={abierta && olvidado}
        alCerrar={() => setOlvidado(false)}
        salir={() => { cerrar(); return salir(); }}
      />
    </>
  );
}
