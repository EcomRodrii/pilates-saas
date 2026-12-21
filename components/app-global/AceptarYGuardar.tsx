'use client';

// «Continuar» en el paso de elegir estudios: se une a los que ha guardado y acepta sus condiciones, sin más pantallas
// (fundador, 16-dic-2026). Quiénes son y el enlace para leerlas van escritos encima del botón, antes de pulsarlo.
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { Aro } from '@/components/app-global/Aro';
import { firmaDeLaCuenta, legalDe, unirse, yaSuyos, type Legal } from '@/lib/student/unirse';

type Estudio = { slug: string; nombre: string; icono?: string | null; color?: string | null };

export function ContinuarYUnirse({ estudios }: { estudios: readonly Estudio[] }) {
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState('');
  const [hecho, setHecho] = useState(false);
  const ultimo = estudios[estudios.length - 1];
  const [leer, setLeer] = useState<{ e: Estudio; l: Legal | null }[] | null>(null);

  const continuar = async () => {
    setEnviando(true); setFallo('');
    if (estudios.length) {
      const firma = await firmaDeLaCuenta();
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Sale del flujo: se quiere la carga completa.
      if (!firma) { window.location.assign('/app/datos'); return; }
      const fallan: string[] = [];
      // De uno en uno: son pocos, y el alta tiene límite de peticiones.
      const suyos = await yaSuyos();
      for (const e of estudios) if (!suyos.has(e.slug) && !(await unirse(e, firma))) fallan.push(e.nombre);
      if (fallan.length) {
        setEnviando(false);
        setFallo(`No hemos podido unirte a ${fallan.join(', ')}. Inténtalo otra vez o quítalo de guardados.`);
        return;
      }
    }
    setHecho(true);
    await new Promise((ok) => setTimeout(ok, 1500));
    // Carga completa: la sesión de cada estudio se vuelve a leer ya con su ficha.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Ver la línea de arriba.
    window.location.assign('/app/inicio');
  };

  const abrir = async () => {
    setLeer(estudios.map((e) => ({ e, l: null })));
    const con = await Promise.all(estudios.map(async (e) => ({ e, l: await legalDe(e.slug) })));
    setLeer((v) => (v ? con : v));
  };

  return (
    <>
      {enviando && estudios.length > 0 && (
        <div className="gl-conectando" role="status">
          {/* El aro gira mientras espera; al acabar se cierra en verde y se dibuja el tic (vídeo del fundador). */}
          <Aro hecho={hecho} />
          <h2>{hecho ? '¡Ya está!' : 'Un momento…'}</h2>
          <p>{hecho ? `Ya puedes reservar en ${estudios.length === 1 ? estudios[0].nombre : 'tus estudios'}` : `Conectando con ${estudios.length === 1 ? 'tu estudio' : 'tus estudios'}`}</p>
        </div>
      )}
      <div className="gl-pie-elegir">
      {estudios.length > 0 && (
        <p className="gl-acepto">
          Al continuar te unes a {estudios.map((e) => e.nombre).join(', ')} y aceptas{' '}
          <button type="button" onClick={() => void abrir()}>{estudios.length === 1 ? 'sus condiciones y su política de privacidad' : 'sus condiciones y políticas de privacidad'}</button>.
        </p>
      )}
      {fallo && <p role="alert" className="gl-fallo">{fallo}</p>}
      <div className="gl-continuar">
        {ultimo && (
          <span className="gl-elegidos" role="img" aria-label={`${estudios.length} ${estudios.length === 1 ? 'elegido' : 'elegidos'}`}>
            <AvatarEstudio icono={ultimo.icono ?? ''} nombre={ultimo.nombre} color={ultimo.color} lado={46} radio={23} />
            {estudios.length > 1 && <b aria-hidden>+{estudios.length - 1}</b>}
          </span>
        )}
        <button type="button" className="gl-boton" disabled={enviando} aria-busy={enviando} onClick={() => void continuar()}>
          {enviando ? 'Un momento…' : <>Continuar <ArrowRight size={18} aria-hidden /></>}
        </button>
      </div>
      </div>
      {leer && (
        <div className="gl-velo" onClick={() => setLeer(null)}>
          <div className="gl-hoja" role="dialog" aria-modal="true" aria-label="Condiciones y privacidad" onClick={(ev) => ev.stopPropagation()}>
            <Condiciones de={leer} />
            <button type="button" className="gl-boton gl-claro" onClick={() => setLeer(null)}>Cerrar</button>
          </div>
        </div>
      )}
    </>
  );
}

function Condiciones({ de }: { de: readonly { e: Estudio; l: Legal | null }[] }) {
  return (
    <>
      <h2>Condiciones y privacidad</h2>
      {de.map(({ e, l }) => (
        <details key={e.slug}>
          <summary>{e.nombre}</summary>
          <div>{l ? `${l.terminos}\n\n${l.privacidad}` : 'Cargando…'}</div>
        </details>
      ))}
    </>
  );
}

/** Lo que pasa al seguir un estudio desde su ficha, escrito ANTES de pulsar y con sus condiciones a un toque. */
export function AvisoAlSeguir({ estudio }: { estudio: Estudio }) {
  const [leer, setLeer] = useState<{ l: Legal | null } | null>(null);
  const abrir = async () => {
    setLeer({ l: null });
    const l = await legalDe(estudio.slug);
    setLeer((v) => (v ? { l } : v));
  };
  return (
    <>
      <p className="gl-acepto">
        Al seguirlo te das de alta como cliente: {estudio.nombre} recibirá tu nombre, tu correo y tu móvil si lo has puesto, y aceptas{' '}
        <button type="button" onClick={() => void abrir()}>sus condiciones y su política de privacidad</button>.
      </p>
      {leer && (
        <div className="gl-velo" onClick={() => setLeer(null)}>
          <div className="gl-hoja" role="dialog" aria-modal="true" aria-label="Condiciones y privacidad" onClick={(ev) => ev.stopPropagation()}>
            <Condiciones de={[{ e: estudio, l: leer.l }]} />
            <button type="button" className="gl-boton gl-claro" onClick={() => setLeer(null)}>Cerrar</button>
          </div>
        </div>
      )}
    </>
  );
}
