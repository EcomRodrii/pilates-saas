'use client';

// Escanear un QR de acceso: cámara → servidor → 🟢/🟠/🔴 → decidir, abrir la puerta o deshacer. Una sola
// máquina para las tres puertas que lo usan —el mostrador del panel (/calendario/pase), la lista de la
// instructora en la app del estudio y Tentare Manager— y para el kiosco de Manager. Cada una pone su
// pantalla y su `transporte` (a qué ruta va y con qué sesión); lo que pasa con cada respuesta es lo mismo
// en todas (`lib/acceso/escaneo-reglas.ts`).
//
// Nada optimista: la tarjeta enseña lo que contesta el servidor, y quién puede qué lo decide él.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLectorQr } from './lector-qr';
import { leerTokenQr } from '@/lib/acceso/qr-formato';
import {
  NO_ES_QR_DE_ACCESO, aplicarDecision, aplicarDeshacer, aplicarMarcado, seCierraSolo, type RespuestaAcceso, type TransporteEscaneo,
} from '@/lib/acceso/escaneo-reglas';
import type { AccionAcceso, RespuestaEscaneo } from '@/lib/acceso/escanear-servidor';

export type { RespuestaAcceso, TransporteEscaneo };

const SIN_RED = 'Sin conexión. Inténtalo otra vez.';

async function aSalvo<T>(p: () => Promise<RespuestaAcceso<T>>): Promise<RespuestaAcceso<T>> {
  try {
    return await p();
  } catch {
    return { ok: false, error: SIN_RED };
  }
}

export function useEscaneoAcceso({
  transporte, sesionId, cierreMs, textoNoEsQr = NO_ES_QR_DE_ACCESO, retenerSiempre = false, alRegistrar, alCaducar,
}: {
  transporte: TransporteEscaneo;
  /** La clase contra la que se comprueba; `null` = cualquiera de las de ahora (solo el equipo). */
  sesionId: string | null;
  /** Cuánto se queda un 🟢 en pantalla antes de dejar paso a la siguiente. */
  cierreMs: number;
  textoNoEsQr?: string;
  /** Sin nadie que mire (el kiosco): tampoco un 🟠 o un 🔴 se relee mientras su QR siga delante. Cada lectura queda en el historial. */
  retenerSiempre?: boolean;
  /** Tras cada escaneo o decisión guardados: refrescar el historial, apuntar la llegada en la lista… */
  alRegistrar?: (r: RespuestaEscaneo) => void;
  alCaducar?: () => void;
}) {
  const [resultado, setResultado] = useState<RespuestaEscaneo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [decidiendo, setDecidiendo] = useState<AccionAcceso | null>(null);
  const [errorDecision, setErrorDecision] = useState<string | null>(null);
  const [abriendoPuerta, setAbriendoPuerta] = useState(false);
  const [deshaciendo, setDeshaciendo] = useState(false);
  const [marcando, setMarcando] = useState(false);
  /** Se ha tocado «Deshacer» en esta tarjeta: ya no se cierra sola (el resultado, o el error, se tiene que ver). */
  const [retenida, setRetenida] = useState(false);
  /** …y salió bien: la tarjeta lo dice. */
  const [deshecha, setDeshecha] = useState(false);
  /** El último error fue del servidor o de la red, con un QR de verdad: tiene sentido volver a mandarlo. */
  const [reintentable, setReintentable] = useState(false);
  const ultimaLectura = useRef('');
  /** Un envío a la vez: elegir clase dos veces seguidas no manda dos escaneos. */
  const enVuelo = useRef(false);
  // Lo que cambia en cada render (el transporte suele crearse en línea) se lee de aquí al usarlo.
  const vivo = useRef({ transporte, sesionId, textoNoEsQr, alRegistrar, alCaducar });
  useEffect(() => { vivo.current = { transporte, sesionId, textoNoEsQr, alRegistrar, alCaducar }; });

  /** Un fallo: la sesión caducada se va a entrar otra vez; lo demás se dice donde toca. */
  const fallo = useCallback((r: { error: string; sesionCaducada?: boolean }, decir: (e: string) => void) => {
    if (r.sesionCaducada && vivo.current.alCaducar) vivo.current.alCaducar();
    else decir(r.error);
  }, []);

  const escanear = useCallback(async (lectura: string, clase: string | null) => {
    if (enVuelo.current) return;
    enVuelo.current = true;
    ultimaLectura.current = lectura;
    setEnviando(true);
    setError(null);
    setErrorDecision(null);
    setReintentable(false);
    const r = await aSalvo(() => vivo.current.transporte.escanear(lectura, clase));
    enVuelo.current = false;
    setEnviando(false);
    if (!r.ok) { setReintentable(!r.sesionCaducada); fallo(r, setError); return; }
    setRetenida(false);
    setDeshecha(false);
    setResultado(r.datos);
    vivo.current.alRegistrar?.(r.datos);
  }, [fallo]);

  const { videoRef, camara, preparando, encender, olvidarUltimo, retenerUltimo } = useLectorQr({
    pausado: resultado !== null || enviando,
    onLectura: (valor) => {
      // Solo van al servidor los QR de acceso. Cualquier otro código que vea la cámara —el de una caja, el
      // de la web del estudio— se contesta aquí: no es un intento de entrar y no llena el historial.
      if (!leerTokenQr(valor)) {
        // «Reintentar» mandaría el QR de ANTES: aquí no hay nada que reintentar.
        ultimaLectura.current = '';
        setReintentable(false);
        setError(vivo.current.textoNoEsQr);
        return;
      }
      void escanear(valor, vivo.current.sesionId);
    },
  });

  // Tras un 🟢 su QR queda retenido: mientras siga delante no se relee, y así la propia entrada no
  // avisa de «ya había entrado». Si sale de la imagen y vuelve (el mismo móvil u otro con una copia),
  // cuenta como siempre. Si la asistencia falló no se retiene: releer es como se reintenta.
  const retiene = resultado !== null && (retenerSiempre || (resultado.veredicto === 'PERMITIDO' && !resultado.errorAsistencia));
  useEffect(() => { if (retiene) retenerUltimo(); }, [retiene, retenerUltimo]);

  const cerrar = useCallback(() => {
    setResultado(null);
    setError(null);
    setErrorDecision(null);
    setReintentable(false);
    setRetenida(false);
    setDeshecha(false);
    if (!retiene) olvidarUltimo();
  }, [olvidarUltimo, retiene]);

  // 🟢: se cierra solo para la siguiente de la cola, salvo que se haya tocado «Deshacer» (en curso, hecho o
  // fallido: lo que haya pasado se tiene que poder leer).
  const seCierra = !!resultado && !retenida && seCierraSolo(resultado);
  useEffect(() => {
    if (!seCierra) return;
    const id = setTimeout(cerrar, cierreMs);
    return () => clearTimeout(id);
  }, [seCierra, resultado, cerrar, cierreMs]);

  const decidir = useCallback(async (accion: AccionAcceso) => {
    const antes = resultado;
    if (!antes?.escaneoId) return;
    setDecidiendo(accion);
    setErrorDecision(null);
    const r = await aSalvo(() => vivo.current.transporte.decidir(antes.escaneoId!, accion));
    setDecidiendo(null);
    if (!r.ok) { fallo(r, setErrorDecision); return; }
    // La decisión es un escaneo nuevo: la tarjeta cuenta lo que ha pasado de verdad.
    setResultado((x) => (x && x.escaneoId === antes.escaneoId ? aplicarDecision(x, r.datos) : x));
    vivo.current.alRegistrar?.(aplicarDecision(antes, r.datos));
  }, [resultado, fallo]);

  const abrirPuerta = useCallback(async () => {
    const antes = resultado;
    const abrir = vivo.current.transporte.abrirPuerta;
    if (!antes?.escaneoId || !abrir) return;
    setAbriendoPuerta(true);
    setErrorDecision(null);
    const r = await aSalvo(() => abrir(antes.escaneoId!));
    setAbriendoPuerta(false);
    if (!r.ok) { fallo(r, setErrorDecision); return; }
    setResultado((x) => (x && x.escaneoId === antes.escaneoId ? { ...x, puerta: r.datos.puerta } : x));
  }, [resultado, fallo]);

  const deshacer = useCallback(async () => {
    const antes = resultado;
    const quitar = vivo.current.transporte.deshacer;
    if (!antes?.reservaId || !antes.asistenciaMarcada || !quitar) return;
    setRetenida(true);
    setDeshaciendo(true);
    setErrorDecision(null);
    const r = await aSalvo(() => quitar(antes));
    setDeshaciendo(false);
    if (!r.ok) { fallo(r, setErrorDecision); return; }
    setDeshecha(true);
    setResultado((x) => (x && x.reservaId === antes.reservaId ? aplicarDeshacer(x) : x));
  }, [resultado, fallo]);

  /** Solo desde la confirmación de la tarjeta: leer el QR, las veces que sea, no llega aquí. */
  const marcar = useCallback(async () => {
    const antes = resultado;
    if (!antes?.porMarcar || !antes.reservaId) return;
    setRetenida(true);
    setMarcando(true);
    setErrorDecision(null);
    const r = await aSalvo(() => vivo.current.transporte.marcar(antes));
    setMarcando(false);
    if (!r.ok) { fallo(r, setErrorDecision); return; }
    setDeshecha(false);
    setResultado((x) => (x && x.reservaId === antes.reservaId ? aplicarMarcado(x) : x));
    vivo.current.alRegistrar?.(aplicarMarcado(antes));
  }, [resultado, fallo]);

  /** Otra vez lo último leído, contra la clase de ahora (tras un error) o contra la que se elija. */
  const reintentar = useCallback(() => {
    if (ultimaLectura.current) void escanear(ultimaLectura.current, vivo.current.sesionId);
  }, [escanear]);
  const elegirClase = useCallback((id: string) => {
    if (ultimaLectura.current) void escanear(ultimaLectura.current, id);
  }, [escanear]);

  return {
    videoRef, camara, preparando, encender,
    resultado, error, reintentable, enviando, decidiendo, errorDecision, abriendoPuerta, deshaciendo, deshecha, marcando,
    /** El 🟢 en pantalla se va a cerrar solo (para la cuenta atrás). */
    seCierra,
    decidir, abrirPuerta, deshacer, marcar, cerrar, reintentar, elegirClase,
  };
}
