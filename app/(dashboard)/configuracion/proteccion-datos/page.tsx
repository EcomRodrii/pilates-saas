'use client';

// Protección de datos del estudio (solo propietaria): controles opt-in y acuerdo de encargo.
// Todo APAGADO por defecto: ningún estudio actual cambia hasta que su propietaria lo active aquí. Esta pantalla no
// está enlazada desde el menú (se llega por su dirección) hasta que Marcos decida activarla.
//  · «Menores»: comprobación de edad DECLARADA (fecha o «tengo 18 años o más»). No verifica identidad ni pide documento.
//  · Acuerdo de encargo: solo se puede aceptar si Tentare ha publicado una versión. Hoy no hay ninguna.

import { DECLARACION_REPRESENTACION } from '@/lib/dpa/reglas';
import { useCallback, useEffect, useState } from 'react';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authHeader } from '@/lib/api-client';

type Politica = { bloquearMenores: boolean; saludDesactivada: boolean; iaDesactivada: boolean; exigirEvidenciaMandato: boolean; altaMinima: boolean; exigirAutorizacionTutor: boolean };
type Dpa = {
  vigente: { hash: string; version: string; texto: string; publicada_en: string } | null;
  aceptacion: { id: string; firmante_nombre: string; firmante_cargo: string; aceptada_en: string; version_hash: string } | null;
  aceptadaLaVigente: boolean;
  confirmacion?: { estado: string; enviada_en: string | null } | null;
  envioConfirmacionHabilitado?: boolean;
  datosDelEstudioFaltan: string[];
};

const AJUSTES: { clave: keyof Politica; titulo: string; detalle: string }[] = [
  { clave: 'bloquearMenores', titulo: 'No admitir altas de menores de 18 años', detalle: 'Las altas piden la fecha de nacimiento o que se declare «tengo 18 años o más» (el equipo lo confirma en las altas manuales). Es una declaración: no se verifica ninguna identidad. Si lo desactivas, esa declaración deja de aparecer en el alta, la reserva y el portal; los términos y la privacidad se siguen aceptando igual.' },
  { clave: 'saludDesactivada', titulo: 'No guardar datos de salud', detalle: 'Se cierra el guardado de valoraciones, cuestionarios, condiciones y notas de progreso. El historial existente se conserva y se puede consultar y suprimir.' },
  { clave: 'iaDesactivada', titulo: 'No usar IA con datos de clientes', detalle: 'Se apagan el asistente, la redacción automática y el análisis de importaciones que envían datos a un proveedor de IA.' },
  { clave: 'exigirEvidenciaMandato', titulo: 'Exigir evidencia del mandato SEPA para remesar', detalle: 'No se genera la remesa mientras algún mandato vigente no tenga registrada la evidencia del mandato firmado ligada a sus datos actuales.' },
  { clave: 'altaMinima', titulo: 'Alta mínima: solo nombre y correo', detalle: 'El alta en el panel no exige apellidos y el pago de una invitada no exige teléfono. Si se escriben, se guardan. Lo que haga falta para facturar (NIF, domicilio) no cambia.' },
  { clave: 'exigirAutorizacionTutor', titulo: 'Menores de 18 solo con autorización de su madre, padre o tutor', detalle: 'Al importar clientes, una ficha con fecha de nacimiento de menor solo entra si indicas el nombre y el vínculo de quien autoriza. Es una declaración tuya: no se verifica ninguna identidad ni representación. El pago online no da de alta a menores. Si activas también «No admitir altas de menores», manda ese bloqueo.' },
];

export default function ProteccionDatosPage() {
  const [pol, setPol] = useState<Politica | null>(null);
  const [dpa, setDpa] = useState<Dpa | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [confirmaEdad, setConfirmaEdad] = useState(false);
  const [nombre, setNombre] = useState('');
  const [cargo, setCargo] = useState('');
  const [leido, setLeido] = useState(false);
  const [declara, setDeclara] = useState(false);
  const [aceptando, setAceptando] = useState(false);
  const [reintentando, setReintentando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const h = await authHeader();
      const [a, b] = await Promise.all([
        fetch('/api/estudio/politica-datos', { headers: h, cache: 'no-store' }),
        fetch('/api/estudio/dpa', { headers: h, cache: 'no-store' }),
      ]);
      if (!a.ok || !b.ok) { setError(a.status === 403 || b.status === 403 ? 'Solo el propietario puede ver esto.' : 'No se ha podido cargar.'); return; }
      setPol(await a.json() as Politica);
      setDpa(await b.json() as Dpa);
    } catch { setError('No se ha podido cargar.'); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial de datos remotos
  useEffect(() => { void cargar(); }, [cargar]);

  async function cambiar(clave: keyof Politica, valor: boolean) {
    setGuardando(clave); setError(null);
    try {
      const res = await fetch('/api/estudio/politica-datos', {
        method: 'PUT', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ [clave]: valor, ...(clave === 'bloquearMenores' && valor ? { confirmaComprobacionEdad: true } : {}) }),
      });
      const cuerpo = await res.json().catch(() => null) as (Politica & { error?: string }) | null;
      if (!res.ok || !cuerpo) setError(cuerpo?.error ?? 'No se ha podido guardar.');
      else setPol(cuerpo); // lo que devuelve la base, no lo que se pidió
    } catch { setError('No se ha podido guardar.'); }
    setGuardando(null);
  }

  async function aceptar() {
    if (!dpa?.vigente) return;
    setAceptando(true); setError(null);
    try {
      const res = await fetch('/api/estudio/dpa', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ versionHash: dpa.vigente.hash, firmanteNombre: nombre, firmanteCargo: cargo, confirmaLectura: leido, declaraRepresentacion: declara }),
      });
      const cuerpo = await res.json().catch(() => null) as { error?: string } | null;
      if (!res.ok) setError(cuerpo?.error ?? 'No se ha podido registrar la aceptación.');
      else await cargar();
    } catch { setError('No se ha podido registrar la aceptación.'); }
    setAceptando(false);
  }

  // Reintenta SOLO la confirmación por correo (no vuelve a firmar). Exige el mismo segundo factor que la aceptación.
  async function reintentar() {
    setReintentando(true); setError(null);
    try {
      const res = await fetch('/api/estudio/dpa/confirmacion', { method: 'POST', headers: await authHeader() });
      const cuerpo = await res.json().catch(() => null) as { error?: string } | null;
      if (!res.ok) setError(cuerpo?.error ?? 'No se ha podido reintentar la confirmación.');
      await cargar();
    } catch { setError('No se ha podido reintentar la confirmación.'); }
    setReintentando(false);
  }

  async function descargar() {
    const res = await fetch('/api/estudio/dpa/descarga', { headers: await authHeader() });
    if (!res.ok) { setError('No se ha podido descargar el acuerdo.'); return; }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url; a.download = 'acuerdo-de-encargo.txt'; a.click();
    URL.revokeObjectURL(url);
  }

  const puedeAceptar = !!dpa?.vigente && leido && declara && nombre.trim().length >= 3 && cargo.trim().length >= 2 && dpa.datosDelEstudioFaltan.length === 0 && !aceptando;

  return (
    <div className="space-y-6">
      <PageHeader title="Protección de datos" description="Controles opcionales para tu estudio y el acuerdo de encargo de datos con Tentare. Todo está desactivado hasta que lo actives." />
      {error && <p role="alert" className="rounded-2xl border border-red-500/30 bg-red-500/[0.05] px-4 py-3 text-[13.5px]">{error}</p>}
      {!pol && !error && <p className="text-[13.5px] text-muted-foreground">Cargando…</p>}

      {pol && (
        <section aria-labelledby="h-controles" className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 id="h-controles" className="text-[15px] font-semibold">Controles</h2>
          {AJUSTES.map(a => (
            <div key={a.clave} className="flex items-start justify-between gap-4 border-t border-border pt-3 first-of-type:border-t-0 first-of-type:pt-0">
              <div className="min-w-0">
                <p className="text-[14px] font-medium">{a.titulo}{pol[a.clave] && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">Activado</span>}</p>
                <p className="text-[12.5px] text-muted-foreground">{a.detalle}</p>
                {a.clave === 'bloquearMenores' && !pol.bloquearMenores && (
                  <label className="mt-2 flex items-start gap-2 text-[12.5px]">
                    <input type="checkbox" checked={confirmaEdad} onChange={e => setConfirmaEdad(e.target.checked)} className="mt-0.5" />
                    Entiendo que es una comprobación de edad declarada y no una verificación de identidad.
                  </label>
                )}
              </div>
              <Button
                type="button" variant={pol[a.clave] ? 'default' : 'outline'}
                disabled={guardando === a.clave || (a.clave === 'bloquearMenores' && !pol.bloquearMenores && !confirmaEdad)}
                onClick={() => void cambiar(a.clave, !pol[a.clave])}
              >
                {pol[a.clave] ? 'Desactivar' : 'Activar'}
              </Button>
            </div>
          ))}
        </section>
      )}

      {dpa && (
        <section aria-labelledby="h-dpa" className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 id="h-dpa" className="text-[15px] font-semibold">Acuerdo de encargo de datos con Tentare</h2>
          {!dpa.vigente && <p className="text-[13.5px] text-muted-foreground">Todavía no hay un acuerdo publicado para aceptar. Cuando Tentare lo publique, podrás leerlo, aceptarlo y descargarlo aquí.</p>}
          {dpa.vigente && (
            <>
              <p className="text-[12.5px] text-muted-foreground">Versión {dpa.vigente.version} · publicada el {dpa.vigente.publicada_en}</p>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 text-[12px]">{dpa.vigente.texto}</pre>
            </>
          )}
          {dpa.aceptacion && (
            <p className="text-[13.5px]">
              Aceptado por {dpa.aceptacion.firmante_nombre} ({dpa.aceptacion.firmante_cargo}) el {dpa.aceptacion.aceptada_en}.{' '}
              {!dpa.aceptadaLaVigente && dpa.vigente && <strong>Hay una versión más reciente pendiente de aceptar.</strong>}
              <Button type="button" variant="outline" className="ml-2" onClick={() => void descargar()}>Descargar acuerdo aceptado</Button>
            </p>
          )}
          {dpa.aceptacion && (
            <p className="text-[12.5px] text-muted-foreground" data-testid="estado-confirmacion-dpa">
              {dpa.confirmacion?.estado === 'ENVIADA' ? 'Te hemos enviado por correo la confirmación del registro.'
                : dpa.confirmacion?.estado === 'FALLIDA' ? 'La confirmación por correo no se ha podido enviar todavía; el justificante se puede descargar igualmente.'
                : dpa.confirmacion?.estado === 'OMITIDA' ? 'No se envió confirmación por correo (la cuenta no tiene un correo verificado). El justificante se puede descargar.'
                : 'La confirmación por correo está pendiente de envío. El justificante se puede descargar ahora.'}
              {dpa.confirmacion?.estado === 'FALLIDA' && dpa.envioConfirmacionHabilitado === true && (
                <Button type="button" variant="outline" className="ml-2" disabled={reintentando} onClick={() => void reintentar()} data-testid="reintentar-confirmacion-dpa">
                  {reintentando ? 'Reintentando…' : 'Reintentar confirmación'}
                </Button>
              )}
            </p>
          )}
          {dpa.vigente && !dpa.aceptadaLaVigente && (
            <div className="space-y-3">
              {dpa.datosDelEstudioFaltan.length > 0 && <p role="alert" className="text-[13px]">Faltan datos legales de tu estudio: {dpa.datosDelEstudioFaltan.join(', ')}. Complétalos antes de aceptar.</p>}
              <div><Label htmlFor="dpa-nombre">Tu nombre completo</Label><Input id="dpa-nombre" value={nombre} onChange={e => setNombre(e.target.value)} autoComplete="name" /></div>
              <div><Label htmlFor="dpa-cargo">Tu cargo en el estudio</Label><Input id="dpa-cargo" value={cargo} onChange={e => setCargo(e.target.value)} /></div>
              <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={leido} onChange={e => setLeido(e.target.checked)} className="mt-0.5" />He leído el acuerdo y lo acepto en nombre del estudio. Tentare no verifica el poder de representación: nombre y cargo son los que declaras.</label>
              <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={declara} onChange={e => setDeclara(e.target.checked)} className="mt-0.5" />{DECLARACION_REPRESENTACION}</label>
              <p className="text-[13px] text-muted-foreground">Para aceptar hace falta haber verificado tu identidad con doble factor en esta sesión. Si aún no lo tienes activado, actívalo en tu perfil y vuelve a entrar.</p>
              <Button type="button" disabled={!puedeAceptar} onClick={() => void aceptar()}>{aceptando ? 'Registrando…' : 'Aceptar el acuerdo'}</Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
