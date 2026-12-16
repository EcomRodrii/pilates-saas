'use client';

// Antes de guardar un estudio, sus condiciones y su privacidad delante. La aceptación se deja donde la recoge
// el alta (`guardarFirma`): si después reserva en esta misma sesión, no se le pide otra vez.
import { useEffect, useState } from 'react';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { catalogo } from '@/lib/student/catalogo';
import { guardarFirma } from '@/lib/student/consentimiento';
import { textoLegalCompleto } from '@/lib/legal-textos';
import { nombreGuardado } from '@/lib/nativo/nombre-apple';

export function AceptarYGuardar({ slug, nombre, alAceptar, alCerrar }: { slug: string; nombre: string; alAceptar: () => void; alCerrar: () => void }) {
  const [legal, setLegal] = useState<{ privacidad: string; terminos: string } | 'error' | null>(null);
  useEffect(() => {
    let vivo = true;
    void catalogo(slug).then((d) => {
      if (!vivo) return;
      const s = d?.studio as { politicaPrivacidad?: string; terminosServicio?: string } | null | undefined;
      setLegal(s ? { privacidad: s.politicaPrivacidad ?? '', terminos: s.terminosServicio ?? '' } : 'error');
    }).catch(() => { if (vivo) setLegal('error'); });
    return () => { vivo = false; };
  }, [slug]);
  const textos = legal && legal !== 'error' ? legal : null;
  const aceptar = async () => {
    if (!textos) return;
    const { data } = await supabasePortal.auth.getSession();
    const firma = nombreGuardado(data.session?.user.user_metadata?.nombre);
    const versionTexto = textoLegalCompleto({ politicaPrivacidad: textos.privacidad, terminosServicio: textos.terminos });
    if (firma && versionTexto) guardarFirma(slug, { fecha: new Date().toISOString(), firma, versionTexto });
    alAceptar();
  };
  return (
    <div className="gl-velo" onClick={alCerrar}>
      <div className="gl-hoja" role="dialog" aria-modal="true" aria-label={`Guardar ${nombre}`} onClick={(e) => e.stopPropagation()}>
        <h2>Guardar {nombre}</h2>
        <p className="gl-suave">Al guardarlo aceptas sus condiciones y su política de privacidad.</p>
        {legal === 'error' && <p role="alert" className="gl-fallo">No hemos podido cargar sus condiciones. Inténtalo otra vez.</p>}
        {textos && (
          <>
            <details><summary>Condiciones de {nombre}</summary><div>{textos.terminos}</div></details>
            <details><summary>Política de privacidad</summary><div>{textos.privacidad}</div></details>
          </>
        )}
        <button type="button" className="gl-boton" disabled={!textos} onClick={() => void aceptar()}>Aceptar y guardar</button>
        <button type="button" className="gl-boton gl-claro" onClick={alCerrar}>Ahora no</button>
      </div>
    </div>
  );
}
