'use client';

// Tras el código del correo, quien aún no va a ningún estudio: el código de su estudio, buscarlo
// o escanear su QR. Si no tiene, a los estudios cerca (fundador, 8-dic-2026).
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, QrCode, Search, X } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { useLectorQr } from '@/components/acceso/lector-qr';
import { leerEntradaDeEstudio, normalizarCodigo } from '@/lib/app-nativa/codigo-estudio';
import { CLAVE_SIN_ESTUDIO } from '@/lib/app-nativa/capa-global';

type Encontrado = { slug: string; nombre: string; ciudad: string | null; icono: string; color?: string | null };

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
  const [modo, setModo] = useState<'codigo' | 'buscar' | 'qr'>('codigo');
  const [texto, setTexto] = useState('');
  const [salen, setSalen] = useState<Encontrado[] | 'error' | null>(null);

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
    setModo('codigo');
    if (!e) { setError('Ese QR no es de un estudio de Tentare.'); return; }
    if ('slug' in e) entrar(e.slug);
    else void comprobar(e.codigo);
  }, [entrar, comprobar]);

  const termino = texto.trim();
  useEffect(() => {
    if (modo !== 'buscar' || termino.length < 2) return;
    let vivo = true;
    const espera = setTimeout(async () => {
      try {
        const res = await fetch(`/api/public/app/estudios?q=${encodeURIComponent(termino)}`);
        const d = res.ok ? (await res.json()) as { estudios?: Encontrado[] } : null;
        if (vivo) setSalen(Array.isArray(d?.estudios) ? d.estudios : 'error');
      } catch {
        if (vivo) setSalen('error');
      }
    }, 350);
    return () => { vivo = false; clearTimeout(espera); };
  }, [modo, termino]);

  const sinEstudio = () => {
    try { localStorage.setItem(CLAVE_SIN_ESTUDIO, '1'); } catch { /* modo privado */ }
    r.replace('/app/buscar');
  };

  const valido = normalizarCodigo(codigo);
  return (
    <main className="gl-codigo">
      <h1>¿Tienes un código de tu estudio?</h1>
      <p className="gl-nota">Te lo da tu estudio. Con él entras directamente en su app.</p>
      <form onSubmit={(e) => { e.preventDefault(); if (valido) void comprobar(valido); }}>
        <input
          value={codigo} onChange={(e) => { setCodigo(e.target.value.toUpperCase()); setError(''); }}
          aria-label="Código de tu estudio" placeholder="ABC234" maxLength={8}
          autoCapitalize="characters" autoCorrect="off" spellCheck={false}
        />
        {error && <p role="alert" className="gl-fallo">{error}</p>}
        <button type="submit" className="gl-boton" disabled={!valido || comprobando}>{comprobando ? 'Un momento…' : 'Continuar'}</button>
      </form>

      <button type="button" className="gl-fila" onClick={() => setModo(modo === 'buscar' ? 'codigo' : 'buscar')} aria-expanded={modo === 'buscar'}>
        <Search size={20} aria-hidden /><span><b>Buscar mi estudio</b></span><ChevronRight size={18} aria-hidden />
      </button>
      {modo === 'buscar' && (
        <>
          <label className="gl-campo">
            <Search size={18} strokeWidth={1.8} aria-hidden />
            <input type="search" autoFocus value={texto} onChange={(e) => { setTexto(e.target.value); setSalen(null); }} placeholder="Nombre del estudio" aria-label="Nombre del estudio" />
          </label>
          {salen === 'error' && <p role="alert" className="gl-fallo">No se ha podido buscar. Inténtalo de nuevo.</p>}
          {Array.isArray(salen) && salen.length === 0 && <p className="gl-nota">No sale ningún estudio con ese nombre.</p>}
          {Array.isArray(salen) && termino.length >= 2 && salen.map((e) => (
            <button type="button" key={e.slug} className="gl-fila" data-resultado={e.slug} onClick={() => entrar(e.slug)}>
              <AvatarEstudio icono={e.icono} nombre={e.nombre} color={e.color} lado={44} radio={22} />
              <span><b>{e.nombre}</b><small>{e.ciudad}</small></span>
              <ChevronRight size={18} aria-hidden />
            </button>
          ))}
        </>
      )}
      <button type="button" className="gl-fila" onClick={() => { setError(''); setModo('qr'); }}>
        <QrCode size={20} aria-hidden /><span><b>Escanear su QR</b></span><ChevronRight size={18} aria-hidden />
      </button>
      {modo === 'qr' && <Escaner alLeer={leido} cerrar={() => setModo('codigo')} />}

      <button type="button" className="gl-enlace gl-sin" onClick={sinEstudio}>No tengo estudio</button>
    </main>
  );
}
