'use client';

import { useCallback, useEffect, useState } from 'react';
import { useEstudio } from '@/components/student/contexto';
import { useToast } from '@/components/student/ui/Toast';
import { Button } from '@/components/student/ui/Button';
import { Sheet } from '@/components/student/ui/Sheet';
import { FilaPersona } from '@/components/student/domain/FilaPersona';
import { avisarAmiga, getAmigas, getQuienVa, noPuedoIr, pedirAmistad, type Amiga, type Invitacion, type QuienVa as Datos } from '@/lib/student/amigas';

/**
 * «Quién va» en la ficha de una clase, y avisar a una amiga de ella. No retrasa
 * la ficha: se pide aparte y, si no hay nada que enseñar, no ocupa sitio.
 */
export function QuienVa({ sesionId }: { sesionId: string }) {
  const { estudio } = useEstudio();
  const { toast } = useToast();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [reservada, setReservada] = useState(false);
  const [amigas, setAmigas] = useState<Amiga[]>([]);
  const [eligiendo, setEligiendo] = useState(false);
  const [hechas, setHechas] = useState<ReadonlySet<string>>(new Set());
  const [invitaciones, setInvitaciones] = useState<Invitacion[]>([]);

  const leer = useCallback(async () => {
    const [q, a] = await Promise.all([getQuienVa(estudio.id, sesionId), getAmigas(estudio.id).catch(() => null)]);
    const invitaciones = a?.activo ? (a.invitaciones ?? []).filter((i) => i.sesionId === sesionId) : [];
    return { q, a: a?.activo ? a.amigas : [], reservada: a?.activo === true && (a.misClases ?? []).some((c) => c.sesionId === sesionId), invitaciones };
  }, [estudio.id, sesionId]);

  useEffect(() => {
    let vivo = true;
    void leer().then((r) => { if (vivo) { setDatos(r.q); setAmigas(r.a); setReservada(r.reservada); setInvitaciones(r.invitaciones); } });
    return () => { vivo = false; };
  }, [leer]);

  if (!datos?.activo) return null;
  const total = datos.companeras.length + datos.otrasSinNombre;
  if (total === 0 && amigas.length === 0) return null;

  const marcar = (clave: string) => setHechas((h) => new Set(h).add(clave));
  const pedir = async (socioId: string) => {
    const r = await pedirAmistad(estudio.id, socioId);
    if (!r.ok) { toast(r.error, { variant: 'error' }); return; }
    marcar(`pedida:${socioId}`);
    toast('Solicitud enviada. Tiene que aceptarla.');
  };
  // La invitación que me han hecho a esta clase y aún no he contestado.
  const recibida = reservada ? undefined : invitaciones.find((i) => !i.mia && i.estado === 'enviada' && !hechas.has(`no:${i.id}`));
  const declinar = async (i: Invitacion) => {
    const r = await noPuedoIr(estudio.id, i.id);
    if (!r.ok) { toast(r.error, { variant: 'error' }); return; }
    marcar(`no:${i.id}`);
    toast('Respuesta enviada.');
  };
  const estadoDe = (socioId: string) => {
    const i = invitaciones.find((x) => x.mia && x.socioId === socioId);
    if (i?.estado === 'apuntada') return 'Se apunta';
    if (i?.estado === 'no_puede') return 'No puede';
    return i || hechas.has(`avisada:${socioId}`) ? 'Avisada' : null;
  };
  const avisar = async (a: Amiga) => {
    const r = await avisarAmiga(estudio.id, a.socioId, sesionId);
    if (!r.ok) { toast(r.error, { variant: 'error' }); return; }
    marcar(`avisada:${a.socioId}`);
    toast(`Avisada ${a.nombre.split(' ')[0]}.`);
  };

  return (
    <section className="quien-va a-up" data-testid="quien-va">
      <p className="t-label">Quién va</p>
      {recibida && (
        <FilaPersona
          nombre={recibida.nombre}
          sub="Te propone venir."
          derecha={<Button size="sm" variant="secondary" onClick={() => void declinar(recibida)}>No puedo</Button>}
        />
      )}
      {datos.companeras.map((p) => (
        <FilaPersona
          key={p.socioId}
          nombre={p.nombre}
          adorno={p.adorno}
          sub={p.amiga ? 'Tu amiga' : null}
          derecha={!p.amiga && !amigas.some((a) => a.socioId === p.socioId) ? (
            <Button size="sm" variant="secondary" disabled={hechas.has(`pedida:${p.socioId}`)} onClick={() => void pedir(p.socioId)}>
              {hechas.has(`pedida:${p.socioId}`) ? 'Enviada' : 'Añadir'}
            </Button>
          ) : undefined}
        />
      ))}
      {datos.otrasSinNombre > 0 && (
        <p className="t-meta">{datos.companeras.length > 0 ? 'y ' : ''}{datos.otrasSinNombre} {datos.otrasSinNombre === 1 ? 'persona más' : 'personas más'}</p>
      )}
      {reservada && amigas.length > 0 && <Button variant="secondary" full onClick={() => setEligiendo(true)}>Avisar a una amiga de esta clase</Button>}

      <Sheet open={eligiendo} onClose={() => setEligiendo(false)} label="Avisar a una amiga">
        <h3 className="t-h2" style={{ textAlign: 'center' }}>¿A quién avisas?</h3>
        {amigas.map((a) => (
          <FilaPersona
            key={a.socioId}
            nombre={a.nombre}
            enLinea={a.conexion?.enLinea}
            sub={a.conexion?.texto ?? null}
            derecha={(
              <Button size="sm" disabled={estadoDe(a.socioId) !== null} onClick={() => void avisar(a)}>
                {estadoDe(a.socioId) ?? 'Avisar'}
              </Button>
            )}
          />
        ))}
      </Sheet>
    </section>
  );
}
