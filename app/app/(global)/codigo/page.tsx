'use client';

// Quien aún no va a ningún estudio elige entre tres caminos (fundador, 8-dic-2026): unirse al suyo
// con su QR o código, mirar los estudios cerca, o entrar como centro.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, MapPin, QrCode, Store, X } from 'lucide-react';
import { useLectorQr } from '@/components/acceso/lector-qr';
import { leerEntradaDeEstudio, normalizarCodigo } from '@/lib/app-nativa/codigo-estudio';
import { CLAVE_SIN_ESTUDIO } from '@/lib/app-nativa/capa-global';

type Encontrado = { slug: string };

function Escaner({ alLeer, cerrar }: { alLeer: (valor: string) => void; cerrar: () => void }) {
  const { videoRef, camara, encender } = useLectorQr({ pausado: false, onLectura: alLeer });
  useEffect(() => { void encender(); }, [encender]);
  return (
    <div className="gl-escaner" role="dialog" aria-label="Escanear el QR de tu estudio">
      <video ref={videoRef} playsInline muted />
      <button type="button" onClick={cerrar} aria-label="Cerrar"><X size={22} aria-hidden /></button>
      <p>{camara === 'sin-permiso' ? 'No podemos usar la cámara. Permítelo en los ajustes o escribe el código.' : 'Apunta al QR de tu estudio.'}</p>
    </div>
  );
}

export default function CodigoDeEstudio() {
  const r = useRouter();
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState('');
  const [comprobando, setComprobando] = useState(false);
  const [unirme, setUnirme] = useState(false);
  const [qr, setQr] = useState(false);

  // El mismo camino que la ficha de un estudio: si ya es suyo entra; si no, se da de alta en él.
  const entrar = useCallback((slug: string) => r.replace(`/app?estudio=${encodeURIComponent(slug)}`), [r]);

  const comprobar = useCallback(async (c: string) => {
    setError('');
    setComprobando(true);
    try {
      const res = await fetch(`/api/public/app/codigo?c=${encodeURIComponent(c)}`);
      const d = (await res.json().catch(() => null)) as { estudio?: Encontrado; error?: string } | null;
      if (res.ok && d?.estudio) { entrar(d.estudio.slug); return; }
      setError(d?.error ?? 'No se ha podido comprobar. Inténtalo de nuevo.');
    } catch {
      setError('No se ha podido comprobar. Revisa la conexión.');
    }
    setComprobando(false);
  }, [entrar]);

  const leido = useCallback((valor: string) => {
    const e = leerEntradaDeEstudio(valor);
    setQr(false);
    if (!e) { setError('Ese QR no es de un estudio de Tentare.'); return; }
    if ('slug' in e) entrar(e.slug);
    else void comprobar(e.codigo);
  }, [entrar, comprobar]);

  const cerca = () => {
    try { localStorage.setItem(CLAVE_SIN_ESTUDIO, '1'); } catch { /* modo privado */ }
    r.replace('/app/buscar?elegir=1');
  };

  const valido = normalizarCodigo(codigo);
  return (
    <main className="gl-codigo">
      <h1>¿Por dónde empezamos?</h1>

      <button type="button" className="gl-fila" onClick={() => setUnirme(!unirme)} aria-expanded={unirme}>
        <QrCode size={22} aria-hidden /><span><b>Unirme a mi estudio</b><small>Con su QR o su código</small></span><ChevronRight size={18} aria-hidden />
      </button>
      {unirme && (
        <div className="gl-unirme">
          <button type="button" className="gl-boton" onClick={() => { setError(''); setQr(true); }}>Escanear su QR</button>
          <form onSubmit={(e) => { e.preventDefault(); if (valido) void comprobar(valido); }}>
            <input
              value={codigo} onChange={(e) => { setCodigo(e.target.value.toUpperCase()); setError(''); }}
              aria-label="Código de tu estudio" placeholder="Código" maxLength={8}
              autoCapitalize="characters" autoCorrect="off" spellCheck={false}
            />
            <button type="submit" className="gl-boton" disabled={!valido || comprobando}>{comprobando ? 'Un momento…' : 'Continuar'}</button>
          </form>
        </div>
      )}
      {error && <p role="alert" className="gl-fallo">{error}</p>}

      <button type="button" className="gl-fila" onClick={cerca}>
        <MapPin size={22} aria-hidden /><span><b>Buscar cerca de mí</b><small>Estudios y sus clases</small></span><ChevronRight size={18} aria-hidden />
      </button>
      <Link href="/app/gestion" className="gl-fila">
        <Store size={22} aria-hidden /><span><b>Soy un centro</b><small>Gestionar mi estudio</small></span><ChevronRight size={18} aria-hidden />
      </Link>
      {qr && <Escaner alLeer={leido} cerrar={() => setQr(false)} />}
    </main>
  );
}
