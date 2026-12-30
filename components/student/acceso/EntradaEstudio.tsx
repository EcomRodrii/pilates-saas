'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { useEstudio } from '@/components/student/contexto';
import { Foto } from '@/components/student/ui/Foto';
import { MarcaEstudio } from '@/components/student/shell/StudioHeader';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { urlServida } from '@/lib/student/imagen-servida';
import { esTrazoNegro } from '@/lib/student/logo-entrada';
import { renglonesDeAcceso } from '@/lib/student/titulo-acceso';

/** Ya dentro del marco: `acceso/layout.tsx` lo pone, y las pantallas que además lo piden no lo pintan dos veces. */
const DentroDeLaEntrada = createContext(false);

/** Lo ya medido de cada logo: al pasar de «cargando» a «Tus datos» se vuelve a montar y no puede cambiar de forma. */
const enBlancoPorLogo = new Map<string, boolean>();

/** El logo que ha subido el estudio, entero y solo: el nombre no se escribe debajo (queda para el lector de pantalla). Si no carga, su icono o su inicial con el nombre. */
function LogoDelEstudio({ url, iconoUrl, nombre }: { url: string; iconoUrl: string | null; nombre: string }) {
  const src = urlServida(url, 520);
  const [enBlanco, setEnBlanco] = useState(() => enBlancoPorLogo.get(src) ?? false);
  const [roto, setRoto] = useState(false);

  // Se mira en una copia aparte: si no dejara leer sus píxeles, el logo visible no se entera.
  useEffect(() => {
    let vigente = true;
    const copia = new Image();
    copia.crossOrigin = 'anonymous';
    copia.onload = () => {
      try {
        const lienzo = document.createElement('canvas');
        lienzo.width = lienzo.height = 32;
        const ctx = lienzo.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(copia, 0, 0, 32, 32);
        const negro = esTrazoNegro(ctx.getImageData(0, 0, 32, 32).data);
        enBlancoPorLogo.set(src, negro);
        if (vigente) setEnBlanco(negro);
      } catch { /* lienzo sin permiso de lectura: se deja como está */ }
    };
    copia.src = src;
    return () => { vigente = false; };
  }, [src]);

  if (roto) {
    return (
      <>
        <MarcaEstudio iconoUrl={iconoUrl} logoUrl={null} nombre={nombre} flotando />
        <h1>{nombre}</h1>
      </>
    );
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className={enBlanco ? 'st-entrada-logo st-entrada-logo--blanco' : 'st-entrada-logo'}
        src={src}
        alt=""
        decoding="async"
        onError={() => setRoto(true)}
      />
      <h1 className="st-entrada-oculto">{nombre}</h1>
    </>
  );
}

/**
 * El marco de toda la entrada al estudio (correo, código, contraseña, «Tus datos» y la espera): la foto del estudio a
 * pantalla completa, su logo y su nombre, y una tarjeta oscura translúcida con lo de cada paso.
 * Con `titular`, además, la ciudad y la frase que el estudio escribe en «Apariencia de tu app».
 */
export function EntradaEstudio({ children, titular = false }: { children: React.ReactNode; titular?: boolean }) {
  const { estudio } = useEstudio();
  if (useContext(DentroDeLaEntrada)) return <>{children}</>;
  return (
    <DentroDeLaEntrada.Provider value>
    <div className={titular ? 'st-entrada st-entrada--titular' : 'st-entrada'}>
      {/* La tarjeta es oscura sea cual sea el tema del estudio: dentro se redefinen las tintas. El botón principal
          sigue en el color del estudio (`--primary`); enlaces y casillas van en blanco para que se lean. */}
      <style>{`
        .st-auth:has(.st-entrada){display:block;background:#0F0F0C}
        .st-auth:has(.st-entrada) > .st-auth-body{display:block;max-width:none;width:100%;margin:0;padding:0}
        .st-entrada{position:relative;min-height:100dvh;display:flex;flex-direction:column;width:100%}
        .st-entrada-foto{position:fixed;inset:0;overflow:hidden;background:#0F0F0C}
        .st-entrada-frente{position:relative;flex:1;display:flex;flex-direction:column;width:100%;max-width:480px;margin:0 auto;padding:0 env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)}
        .st-entrada-marca{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:12px;min-height:150px;padding:calc(20px + var(--safe-top)) 24px 24px;color:#fff;text-align:center;text-shadow:0 1px 10px rgba(0,0,0,.5)}
        .st-entrada-marca > img:not(.st-entrada-logo){zoom:2}
        .st-entrada-logo{max-width:min(260px,78%);max-height:112px;width:auto;height:auto;object-fit:contain}
        .st-entrada-logo--blanco{filter:brightness(0) invert(1) drop-shadow(0 1px 8px rgba(0,0,0,.35))}
        .st-entrada-marca h1.st-entrada-oculto{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
        .st-entrada-marca h1{margin:0;font-size:clamp(26px,8vw,34px);font-family:var(--font-heading);font-weight:var(--heading-weight);letter-spacing:-.02em;line-height:1.08;overflow-wrap:anywhere}
        .st-entrada .st-entrada-tarjeta{margin:0 12px;padding:22px 20px 18px;border-radius:28px;background:rgba(20,20,20,.8);-webkit-backdrop-filter:blur(24px) saturate(1.3);backdrop-filter:blur(24px) saturate(1.3);color:#fff;color-scheme:dark;--foreground:#fff;--muted-foreground:rgba(255,255,255,.82);--subtle-foreground:rgba(255,255,255,.66);--card:rgba(255,255,255,.12);--muted:rgba(255,255,255,.1);--border:rgba(255,255,255,.18);--border-strong:rgba(255,255,255,.5);--accent:#fff;--accent-foreground:#141414}
        .st-entrada .st-entrada-tarjeta .input:focus{border-color:#fff;box-shadow:0 0 0 3px rgba(255,255,255,.2)}
        .st-entrada .st-entrada-tarjeta .field-error{color:#FFB4AB}
        /* Con un color de estudio oscuro, el botón principal casi se fundía con la tarjeta: el filo lo dibuja. */
        .st-entrada .st-entrada-tarjeta .btn--primary{box-shadow:inset 0 0 0 1px rgba(255,255,255,.4)}
        .st-entrada .st-entrada-tarjeta [data-testid="entrar-con-apple"]{background:#fff!important;color:#000!important}
        .st-entrada--titular .st-entrada-logo{max-height:80px}
        .st-entrada--titular .st-entrada-marca > h1:not(.st-entrada-oculto){font-size:20px}
        .st-entrada-ciudad{margin:4px 0 0;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:rgba(255,255,255,.78)}
        .st-entrada-titular{margin:0;font-size:clamp(26px,8vw,32px);font-family:var(--font-heading);font-weight:var(--heading-weight);letter-spacing:-.03em;line-height:1.08;overflow-wrap:anywhere}
        .st-entrada-firma{display:flex;flex-direction:column;align-items:center;gap:4px;padding:18px 0 calc(16px + var(--safe-bottom));color:rgba(255,255,255,.85);font-size:11px;letter-spacing:.12em;text-transform:uppercase}
      `}</style>

      <div className="st-entrada-foto">
        {estudio.fotoPortada && (
          <Foto
            src={estudio.fotoPortada}
            ancho={640}
            alto={1200}
            sizes="100vw"
            prioritaria
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center var(--portada-y, 40%)' }}
          />
        )}
        <div aria-hidden style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(8,8,8,.3), rgba(8,8,8,.38) 45%, rgba(8,8,8,.9))' }} />
      </div>

      <div className="st-entrada-frente">
        <div className="st-entrada-marca">
          {estudio.logoUrl
            ? <LogoDelEstudio key={estudio.logoUrl} url={estudio.logoUrl} iconoUrl={estudio.iconoMarcaUrl} nombre={estudio.nombre} />
            : (
              <>
                <MarcaEstudio iconoUrl={estudio.iconoMarcaUrl} logoUrl={null} nombre={estudio.nombre} flotando />
                <h1>{estudio.nombre}</h1>
              </>
            )}
          {titular && (
            <>
              {estudio.ciudad && <p className="st-entrada-ciudad">{estudio.ciudad}</p>}
              <p className="st-entrada-titular">
                {renglonesDeAcceso(estudio.tituloAcceso).map((linea, i) => (
                  <span key={linea + i} style={{ display: 'block' }}>{linea}</span>
                ))}
              </p>
            </>
          )}
        </div>
        <div className="st-entrada-tarjeta">{children}</div>
        <p className="st-entrada-firma">Powered by<LogoTentare tinta="blanco" alto={22} /></p>
      </div>
    </div>
    </DentroDeLaEntrada.Provider>
  );
}

/**
 * La ÚNICA espera de la entrada al estudio (guardia, `/acceso/verificar` y «Tus datos»): mientras no se sabe quién es
 * no se monta ni la app del estudio ni el formulario.
 */
export function CargandoEntrada({ sinConexion = false }: { sinConexion?: boolean }) {
  return (
    <EntradaEstudio>
      {/* Tan alta como «Tus datos» en su versión corta: si la tarjeta creciera después, empujaría el logo hacia arriba. */}
      <div role="status" aria-busy="true" style={{ minHeight: 400, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, textAlign: 'center' }}>
        <span aria-hidden style={{ width: 26, height: 26, border: '2.5px solid #fff', borderRightColor: 'transparent', borderRadius: 99, animation: 'apSpin .7s linear infinite' }} />
        {sinConexion ? <span>Sin conexión. Entrarás en cuanto vuelva.</span> : <span className="sr-only">Cargando…</span>}
      </div>
    </EntradaEstudio>
  );
}
