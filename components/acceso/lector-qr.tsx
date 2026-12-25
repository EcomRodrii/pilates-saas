'use client';

// La cámara que lee QR. Sacada del lector del panel (/calendario/pase) para que
// la use también la app de la instructora sin copiarla.
//
// Dos motores, porque la cámara falla más de lo que parece:
//
//  · `BarcodeDetector`, nativo en Chrome y Edge (escritorio y Android). **Safari
//    NO lo implementa en ninguna versión**, y en iOS todos los navegadores son
//    WebKit, así que en iPhone y iPad no existe — tampoco en «Chrome para
//    iPhone». Verificado el 2026-07-30 en vivo (el comentario anterior decía
//    «y Safari 17+» y era FALSO, escrito de memoria).
//  · jsQR sobre un canvas, en todos los demás. El mostrador de un estudio suele
//    ser un iPad: sin esto, en el dispositivo más probable la cámara nunca lee.

import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

interface DetectorCodigos {
  detect(fuente: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opciones?: { formats?: string[] }) => DetectorCodigos;
  }
}

export type EstadoCamara = 'apagada' | 'pidiendo' | 'activa' | 'sin-permiso';

/** El mismo QR vuelve a contar pasado este rato (otra alumna, o la misma otra vez). */
const REPETIR_TRAS_MS = 4000;
/** Un QR retenido se da por fuera de la imagen tras estas lecturas seguidas sin verlo (~1,5 s). */
const LECTURAS_SIN_VERLO = 12;

const soltar = (stream: MediaStream | null | undefined) => stream?.getTracks().forEach(t => t.stop());

/**
 * `pausado` = hay un resultado en pantalla: la cámara sigue encendida (volver a
 * leer es instantáneo) pero no dispara lecturas nuevas.
 */
export function useLectorQr({ pausado, onLectura }: { pausado: boolean; onLectura: (valor: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const montado = useRef(true);
  const [camara, setCamara] = useState<EstadoCamara>('apagada');
  /** La cámara se ve antes de que se lea nada: la primera detección puede tardar segundos. */
  const [leyendo, setLeyendo] = useState(false);
  const ultimo = useRef<{ valor: string; en: number; retenido?: boolean; sinVerlo?: number }>({ valor: '', en: 0 });
  const pausadoRef = useRef(pausado);
  const onLecturaRef = useRef(onLectura);
  useEffect(() => { pausadoRef.current = pausado; onLecturaRef.current = onLectura; });

  /** La de atrás, para quien escanea a otra persona; `frontal`, para quien enseña su móvil a la pantalla (el kiosco). */
  const encender = useCallback(async (frontal = false) => {
    setCamara('pidiendo');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: frontal ? 'user' : 'environment' } });
      // Se salió de la pantalla mientras se pedía el permiso: nadie la apagaría.
      if (!montado.current) { soltar(stream); return; }
      // Desenchufada, o se quitó el permiso: apagada, y no el último fotograma congelado.
      stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (videoRef.current?.srcObject === stream) setCamara('apagada'); });
      if (videoRef.current) {
        soltar(videoRef.current.srcObject as MediaStream | null);
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamara('activa');
    } catch {
      setCamara('sin-permiso');
    }
  }, []);

  /** Tras cerrar un resultado: el mismo QR puede volver a leerse ya. */
  const olvidarUltimo = useCallback(() => { ultimo.current = { valor: '', en: 0 }; }, []);
  /** Lo contrario: el último QR no vuelve a contar mientras no salga de la imagen, por mucho que tarde. */
  const retenerUltimo = useCallback(() => { ultimo.current = { ...ultimo.current, retenido: true, sinVerlo: 0 }; }, []);

  // Bucle de lectura con `requestAnimationFrame` y UN detector reutilizado:
  // crear uno por fotograma es lo que convierte esto en un calentador de móvil.
  useEffect(() => {
    if (camara !== 'activa') return;
    const detector = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    const lienzo = detector ? null : document.createElement('canvas');
    const ctx = lienzo ? lienzo.getContext('2d', { willReadFrequently: true }) : null;
    let vivo = true;
    let ultimoFotograma = 0;

    const leerConJsQR = (video: HTMLVideoElement): string | null => {
      if (!lienzo || !ctx) return null;
      // A 480 px de ancho como mucho: a resolución completa el bucle se come la
      // CPU de una tablet y baja de 8 lecturas por segundo.
      const escala = Math.min(1, 480 / (video.videoWidth || 480));
      lienzo.width = Math.round(video.videoWidth * escala);
      lienzo.height = Math.round(video.videoHeight * escala);
      if (!lienzo.width || !lienzo.height) return null;
      ctx.drawImage(video, 0, 0, lienzo.width, lienzo.height);
      const datos = ctx.getImageData(0, 0, lienzo.width, lienzo.height);
      return jsQR(datos.data, datos.width, datos.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
    };

    const mirar = async (ts: number) => {
      if (!vivo) return;
      // Ocho lecturas por segundo bastan y dejan el resto al navegador.
      // Con un resultado en pantalla no se lee nada nuevo, pero a un QR retenido se le sigue mirando:
      // hay que saber si ha salido de la imagen.
      if ((!pausadoRef.current || ultimo.current.retenido) && ts - ultimoFotograma > 125 && videoRef.current && videoRef.current.readyState >= 2) {
        ultimoFotograma = ts;
        try {
          const valor = detector
            ? (await detector.detect(videoRef.current))[0]?.rawValue
            : leerConJsQR(videoRef.current);
          if (vivo) setLeyendo(true);
          const ahora = Date.now();
          // El mismo QR sigue delante de la cámara muchos fotogramas seguidos:
          // sin esta guarda saldrían decenas de peticiones por lectura.
          const u = ultimo.current;
          if (u.retenido) {
            if (valor === u.valor) u.sinVerlo = 0;
            else if ((u.sinVerlo = (u.sinVerlo ?? 0) + 1) >= LECTURAS_SIN_VERLO) ultimo.current = { valor: '', en: 0 };
          }
          const cuenta = !!valor && (valor !== ultimo.current.valor || (!ultimo.current.retenido && ahora - ultimo.current.en > REPETIR_TRAS_MS));
          if (!pausadoRef.current && valor && cuenta) {
            ultimo.current = { valor, en: ahora };
            onLecturaRef.current(valor);
          }
        } catch { /* un fotograma ilegible no es un error */ }
      }
      requestAnimationFrame(mirar);
    };
    requestAnimationFrame(mirar);
    return () => { vivo = false; };
  }, [camara]);

  // Apagar la cámara al salir. Sin esto el piloto se queda encendido y quien
  // escanea piensa que la estamos grabando — con razón.
  useEffect(() => {
    const video = videoRef.current;
    montado.current = true;
    return () => {
      montado.current = false;
      soltar(video?.srcObject as MediaStream | null);
    };
  }, []);

  return { videoRef, camara, preparando: camara === 'activa' && !leyendo, encender, olvidarUltimo, retenerUltimo };
}
