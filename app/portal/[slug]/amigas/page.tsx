'use client';

import { Suspense, useCallback, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { useToast } from '@/components/student/ui/Toast';
import { Button } from '@/components/student/ui/Button';
import { Sheet } from '@/components/student/ui/Sheet';
import { ConfirmationDialog } from '@/components/student/ui/ConfirmationDialog';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/student/ui/States';
import { Icono } from '@/components/student/ui/Icono';
import { FilaPersona } from '@/components/student/domain/FilaPersona';
import { useCompartir } from '@/lib/student/use-compartir';
import { qrSvgMarkup } from '@/lib/qr-svg';
import { aceptarAmiga, avisarAmiga, bloquearAmiga, getAmigas, pedirPorEnlace, pedirPorUsuario, quitarAmiga, reportarAmiga, type Amiga, type ClaseDeAmiga } from '@/lib/student/amigas';
import { cuandoEstudio } from '@/lib/utils';

export default function AmigasPage() {
  return (
    <Suspense fallback={null}>
      <Amigas />
    </Suspense>
  );
}

function Amigas() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const router = useRouter();
  const codigoRecibido = useSearchParams().get('anadir');
  const { toast } = useToast();
  const { compartir, hayHoja } = useCompartir();
  const cargar = useCallback(() => getAmigas(estudio.id), [estudio.id]);
  const { data, estado, reintentar } = useAsync(cargar, () => false, `cliente:${estudio.slug}:amigas`);
  const [invitar, setInvitar] = useState<ClaseDeAmiga | null>(null);
  const [invitadas, setInvitadas] = useState<string[]>([]);
  const [verQr, setVerQr] = useState(false);
  const [abierta, setAbierta] = useState<Amiga | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [aBloquear, setABloquear] = useState<Amiga | null>(null);
  const [usuario, setUsuario] = useState('');
  const [anadir, setAnadir] = useState(false);
  const [opciones, setOpciones] = useState<Amiga | null>(null);
  const [aReportar, setAReportar] = useState<{ id: string; nombre: string } | null>(null);
  const [detalle, setDetalle] = useState('');
  const pedirReporte = (quien: { id: string; nombre: string }) => { setDetalle(''); setAReportar(quien); };

  const hacer = async (clave: string, accion: () => ReturnType<typeof quitarAmiga>, bien: string) => {
    setOcupada(clave);
    const r = await accion();
    setOcupada(null);
    if (!r.ok) { toast(r.error, { variant: 'error' }); return false; }
    toast(bien);
    reintentar();
    return true;
  };

  const enlace = () => (data?.activo ? `${window.location.origin}${href('/amigas')}?anadir=${encodeURIComponent(data.codigo)}` : '');
  const compartirEnlace = async () => {
    const r = await compartir({ titulo: `Amigas en ${estudio.nombre}`, texto: `Añádeme como amiga en ${estudio.nombre}`, url: enlace() });
    if (r === 'copiado') toast('Enlace copiado. Pégalo donde quieras.');
    else if (r === 'no-copiado') toast('No hemos podido copiarlo. Enseña el código QR.', { variant: 'error' });
  };

  // Quien abre un enlace de otra: se le pregunta antes de mandar nada.
  const cerrarEnlace = () => router.replace(href('/amigas'), { scroll: false });
  const enviarPorEnlace = async () => {
    if (!codigoRecibido) return;
    await hacer('enlace', () => pedirPorEnlace(estudio.id, codigoRecibido), 'Solicitud enviada. Tiene que aceptarla.');
    cerrarEnlace();
  };

  return (
    <StudentShell>
      <PageHeader
        titulo="Amigas"
        back
        accion={data?.activo ? (
          <Link href={href('/amigas/mi-perfil')} className="tap tap--icono" aria-label="Lo que ven tus amigas">
            <Icono nombre="ajustes" tamano={22} />
          </Link>
        ) : undefined}
      />
      <div className="px lista-amigas">
        {estado === 'loading' && <ListSkeleton n={3} h={68} />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {estado === 'offline' && <ErrorState cuerpo="Necesitas conexión para ver a tus amigas." onRetry={reintentar} />}

        {data && !data.activo && <EmptyState ilustracion="charla" titulo={`${estudio.nombre} no tiene activadas las amigas.`} />}

        {data?.activo && (
          <>
            {data.solicitudes.length > 0 && (
              <section>
                <p className="t-label">Quieren conectar contigo</p>
                <div className="card">
                  {data.solicitudes.map((s) => (
                    <FilaPersona
                      key={s.id}
                      nombre={s.nombre}
                      derecha={(
                        <span className="fila-persona__botones">
                          <Button size="sm" loading={ocupada === s.id} onClick={() => void hacer(s.id, () => aceptarAmiga(estudio.id, s.id), 'Ya sois amigas.')}>Aceptar</Button>
                          <Button size="sm" variant="secondary" disabled={ocupada === s.id} onClick={() => void hacer(s.id, () => quitarAmiga(estudio.id, s.id), 'Solicitud rechazada.')}>No</Button>
                        </span>
                      )}
                    >
                      <button type="button" className="tap t-meta" aria-label={`Reportar a ${s.nombre}`} onClick={() => pedirReporte(s)}>Reportar</button>
                    </FilaPersona>
                  ))}
                </div>
              </section>
            )}

            {(() => {
              const c = (data.misClases ?? [])[0];
              return (
                <section aria-label="Planes con amigas" className="card stack" style={{ padding: 18 }}>
                  <h2 className="t-h2">¿Vamos juntas?</h2>
                  {c ? (
                    <>
                      <Link href={href(`/reservar/${c.sesionId}`)}><strong>{c.clase}</strong> · {cuandoEstudio(new Date(c.inicio))}</Link>
                      {data.amigas.length > 0
                        ? <Button full onClick={() => setInvitar(c)}>Invitar a una amiga</Button>
                        : <Button full onClick={() => setAnadir(true)}>Añadir amiga</Button>}
                    </>
                  ) : (
                    <>
                      <p className="t-meta">Reserva una clase e invita a una amiga. Ella reserva su plaza.</p>
                      <Link className="btn btn--primary btn--full" href={href('/reservar')}>Ver clases</Link>
                    </>
                  )}
                </section>
              );
            })()}

            <section>
              <p className="t-label">Mis amigas</p>
              {data.amigas.length === 0 ? (
                <p className="t-meta">Añade a una amiga o conecta desde «Quién va» en {estudio.nombre}.</p>
              ) : (
                <div className="card">
                  {data.amigas.map((a) => (
                    <FilaPersona
                      key={a.id}
                      nombre={a.nombre}
                      adorno={a.adorno}
                      enLinea={a.conexion?.enLinea}
                      sub={a.conexion?.texto ?? null}
                      derecha={(
                        <button type="button" className="tap tap--icono" aria-label={`Opciones de ${a.nombre}`} onClick={() => setOpciones(a)}>
                          <Icono nombre="opciones" tamano={20} />
                        </button>
                      )}
                    >
                      {a.clases && a.clases.length > 0 && (
                        <div className="fila-persona__clases">
                          {a.clases.map((c) => (
                            <Link key={c.sesionId} href={href(`/reservar/${c.sesionId}`)} className="chip-clase tap">
                              <strong>{c.clase}</strong>
                              <span>{cuandoEstudio(new Date(c.inicio))}</span>
                              <span>{c.vaisJuntas ? 'Vais juntas · Ver mi reserva' : 'Ver clase y reservar'}</span>
                            </Link>
                          ))}
                        </div>
                      )}
                    </FilaPersona>
                  ))}
                </div>
              )}
            </section>

            {data.enviadas.length > 0 && (
              <section>
                <p className="t-label">Esperando respuesta</p>
                <div className="card">
                  {data.enviadas.map((s) => (
                    <FilaPersona
                      key={s.id}
                      nombre={s.nombre}
                      derecha={<Button size="sm" variant="secondary" loading={ocupada === s.id} onClick={() => void hacer(s.id, () => quitarAmiga(estudio.id, s.id), 'Solicitud retirada.')}>Retirar</Button>}
                    />
                  ))}
                </div>
              </section>
            )}

            <Button full variant="secondary" onClick={() => setAnadir(true)}>Añadir amiga</Button>
          </>
        )}
      </div>

      <Sheet open={!!invitar} onClose={() => setInvitar(null)} label="Invitar a una amiga">
        <h2 className="t-h2">Girl Time</h2>
        <p className="t-meta">{invitar?.clase}. La invitación va a sus avisos. Ella reserva su plaza.</p>
        <div className="stack" style={{ marginTop: 16 }}>
          {data?.activo && data.amigas.map((a) => {
            const clave = `${invitar?.sesionId}:${a.socioId}`;
            const enviada = invitadas.includes(clave);
            return <Button key={a.id} variant="secondary" loading={ocupada === clave} disabled={enviada || !!ocupada} onClick={() => {
              if (!invitar) return;
              void hacer(clave, () => avisarAmiga(estudio.id, a.socioId, invitar.sesionId), 'Invitación enviada a sus avisos.').then((ok) => { if (ok) setInvitadas((v) => [...v, clave]); });
            }}>{enviada ? `Invitada · ${a.nombre}` : `Invitar a ${a.nombre}`}</Button>;
          })}
        </div>
      </Sheet>

      <Sheet open={anadir} onClose={() => setAnadir(false)} label="Añadir amiga">
        <h2 className="t-h2">Añadir amiga</h2>
        <form
          className="stack"
          style={{ marginTop: 12 }}
          onSubmit={(e) => { e.preventDefault(); void hacer('usuario', () => pedirPorUsuario(estudio.id, usuario), 'Solicitud enviada.').then((ok) => { if (ok) { setUsuario(''); setAnadir(false); } }); }}
        >
          <input
            className="input" value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="@tuamiga"
            aria-label="Nombre de usuario de tu amiga" autoCapitalize="none" autoCorrect="off" maxLength={31}
          />
          <Button full type="submit" loading={ocupada === 'usuario'} disabled={usuario.trim().length < 3}>Enviar solicitud</Button>
        </form>
        <div className="stack" style={{ marginTop: 16 }}>
          <Button full variant="secondary" onClick={() => void compartirEnlace()}>{hayHoja ? 'Compartir mi enlace' : 'Copiar mi enlace'}</Button>
          <Button full variant="secondary" onClick={() => { setAnadir(false); setVerQr(true); }}>Enseñar mi código QR</Button>
          <p className="t-meta">Tu @usuario, en <Link href={href('/amigas/mi-perfil')}>Ver mi perfil</Link>.</p>
        </div>
      </Sheet>

      <Sheet open={opciones !== null} onClose={() => setOpciones(null)} label="Opciones">
        <h2 className="t-h2">{opciones?.nombre}</h2>
        {opciones && (
          <div className="stack" style={{ marginTop: 16 }}>
            <Button full variant="secondary" aria-label={`Eliminar a ${opciones.nombre}`} onClick={() => { setAbierta(opciones); setOpciones(null); }}>Eliminar</Button>
            <Button full variant="secondary" aria-label={`Bloquear a ${opciones.nombre}`} onClick={() => { setABloquear(opciones); setOpciones(null); }}>Bloquear</Button>
            <Button full variant="secondary" aria-label={`Reportar a ${opciones.nombre}`} onClick={() => { pedirReporte(opciones); setOpciones(null); }}>Reportar</Button>
          </div>
        )}
      </Sheet>

      <Sheet open={verQr} onClose={() => setVerQr(false)} label="Mi código para añadirme">
        <h3 className="t-h2" style={{ textAlign: 'center' }}>Añádeme</h3>
        <p className="t-meta" style={{ textAlign: 'center', marginTop: 4 }}>Que lo escanee con la cámara. Después aceptas tú.</p>
        {verQr && data?.activo && (
          <div className="qr-amiga" dangerouslySetInnerHTML={{ __html: qrSvgMarkup(enlace(), { margen: 2, etiqueta: 'Código QR para añadirme como amiga' }) }} />
        )}
      </Sheet>

      <ConfirmationDialog
        open={abierta !== null}
        onClose={() => setAbierta(null)}
        titulo={abierta ? `¿Eliminar a ${abierta.nombre}?` : ''}
        cuerpo="Dejaréis de ver vuestras clases y vuestra última conexión. No se le avisa."
        confirmar="Eliminar"
        tono="danger"
        loading={ocupada !== null && ocupada === abierta?.id}
        onConfirm={() => { if (abierta) void hacer(abierta.id, () => quitarAmiga(estudio.id, abierta.id), 'Eliminada.').then((ok) => { if (ok) setAbierta(null); }); }}
      />

      <ConfirmationDialog
        open={aBloquear !== null}
        onClose={() => setABloquear(null)}
        titulo={aBloquear ? `¿Bloquear a ${aBloquear.nombre}?` : ''}
        cuerpo="Dejaréis de ver vuestras clases y vuestra última conexión, y no podrá volver a pedirte amistad. No se le avisa."
        confirmar="Bloquear"
        tono="danger"
        loading={ocupada !== null && ocupada === aBloquear?.id}
        onConfirm={() => { if (aBloquear) void hacer(aBloquear.id, () => bloquearAmiga(estudio.id, aBloquear.id), 'Bloqueada.').then((ok) => { if (ok) setABloquear(null); }); }}
      />

      <ConfirmationDialog
        open={aReportar !== null}
        onClose={() => setAReportar(null)}
        titulo={aReportar ? `¿Reportar a ${aReportar.nombre}?` : ''}
        cuerpo="Lo revisará tu estudio. Además la bloquearemos. No se le dice que has sido tú."
        confirmar="Reportar y bloquear"
        tono="danger"
        loading={ocupada !== null && ocupada === aReportar?.id}
        onConfirm={() => { if (aReportar) void hacer(aReportar.id, () => reportarAmiga(estudio.id, aReportar.id, detalle), 'Gracias. Lo revisaremos.').then((ok) => { if (ok) setAReportar(null); }); }}
      >
        <textarea
          className="input" value={detalle} onChange={(e) => setDetalle(e.target.value)} maxLength={500} rows={3}
          aria-label="Qué ha pasado (opcional)" placeholder="Qué ha pasado (opcional)"
          style={{ marginTop: 12, width: '100%', height: 'auto', paddingTop: 10, resize: 'none' }}
        />
      </ConfirmationDialog>

      <ConfirmationDialog
        open={!!codigoRecibido && !!data?.activo}
        onClose={cerrarEnlace}
        titulo="¿Pedir amistad?"
        cuerpo="Has abierto el enlace de otra clienta del estudio. Si lo envías, tendrá que aceptarte."
        confirmar="Enviar solicitud"
        loading={ocupada === 'enlace'}
        onConfirm={() => void enviarPorEnlace()}
      />
    </StudentShell>
  );
}
