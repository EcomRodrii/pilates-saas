'use client';

// Crear una clase puntual (el equipo; o el instructor la suya, si el estudio le deja) o mover la hora/sala de una (solo el
// equipo). Una hoja inferior, sin pasos: los campos justos y un botón. Las series (se abren desde la clase), las plazas fijas, los precios y cancelar siguen en el panel.
// Lo que se enseña al terminar es lo que el servidor contesta (avisos por correo y en la app, por separado; si el aviso falló), no lo pedido.

import { useEffect, useState } from 'react';
import { CalendarDays, Clock3, DoorOpen, Hourglass, Shapes, UserRound } from 'lucide-react';
import { useManager } from './contexto';
import { FilaElegir, FormularioDeHoja, Grupo, textoFalta } from './formulario';
import { HojaCompleta } from './hojas';
import {
  crearClasePuntualGestion, leerOpcionesClase, moverClaseGestionCliente,
  type OpcionesClase, type ResultadoClase,
} from '@/lib/gestion/cliente';
import { fechaCorta, horaFin, hoyISO } from '@/lib/student/formato';

type Modo =
  | { tipo: 'crear'; fecha: string; nota?: string }
  | { tipo: 'mover'; sesionId: string; titulo: string; fecha: string; hora: string; duracionMin: number; serie?: true };

const DURACIONES = [30, 45, 50, 55, 60, 75, 90, 120];

export function textoTrasGuardar(r: Extract<ResultadoClase, { ok: true }>, mover: boolean): string {
  if (r.sinCambios) return 'No había nada que cambiar.';
  if (!mover) return 'Clase creada.';
  if (r.avisoFallido) return 'Clase movida. No se ha podido avisar a las clientas: avísalas tú.';
  // Una misma clienta puede recibir el correo y el aviso en la app: son dos canales, no se suman en «personas».
  const canales = [
    r.porCorreo > 0 ? `${r.porCorreo} por correo` : '',
    r.enApp > 0 ? `${r.enApp} en la app` : '',
    r.sinCorreo > 0 ? `${r.sinCorreo} sin correo` : '',
  ].filter(Boolean);
  return canales.length ? `Clase movida · avisos: ${canales.join(', ')}` : 'Clase movida.';
}

export function HojaClase({ modo, alCerrar, alGuardar }: {
  modo: Modo | null; alCerrar: () => void; alGuardar: (texto: string) => void;
}) {
  const { sesion } = useManager();
  const { equipo } = sesion.capacidades;
  const [opciones, setOpciones] = useState<OpcionesClase | null>(null);
  const [fallaOpciones, setFallaOpciones] = useState<string | null>(null);
  const [tipoId, setTipoId] = useState('');
  const [salaId, setSalaId] = useState('');
  const [instructorId, setInstructorId] = useState('');
  const [fecha, setFecha] = useState('');
  const [hora, setHora] = useState('');
  const [duracion, setDuracion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  /** Ya se ha pulsado el botón: desde entonces se marca lo que falta. */
  const [intentado, setIntentado] = useState(false);

  // Se rellena al abrir (cuando cambia lo que se abre), no cada vez que llegan las opciones: así no pisa lo que
  // ya se ha escrito. El servidor vuelve a comprobarlo todo.
  const clave = modo ? `${modo.tipo}|${modo.tipo === 'mover' ? modo.sesionId : ''}|${modo.fecha}|${modo.tipo === 'mover' ? modo.hora : ''}` : '';
  const [claveVista, setClaveVista] = useState('');
  if (clave !== claveVista) {
    setClaveVista(clave);
    if (modo) {
      setError(null);
      setGuardando(false);
      setIntentado(false);
      setFecha(modo.fecha);
      setHora(modo.tipo === 'mover' ? modo.hora : '');
      setSalaId('');
      setTipoId('');
      setInstructorId('');
      setDuracion('');
    }
  }

  const abierta = modo != null;
  useEffect(() => {
    if (!abierta || opciones) return;
    let vivo = true;
    void leerOpcionesClase(sesion).then((o) => {
      if (!vivo) return;
      if (o === 'no-puede') { setFallaOpciones('Tu estudio no deja que los instructores creen clases.'); return; }
      if (!o) { setFallaOpciones('No hemos podido cargar los datos. Cierra y vuelve a abrir.'); return; }
      setFallaOpciones(null);
      setOpciones(o);
    });
    return () => { vivo = false; };
  }, [abierta, opciones, sesion]);

  const crear = modo?.tipo === 'crear';
  // Al crear, si solo hay una para elegir, ya está elegida.
  const elegida = <T extends { id: string }>(id: string, lista?: readonly T[]): T | undefined => (
    lista?.find((x) => x.id === id) ?? (crear && lista?.length === 1 ? lista[0] : undefined)
  );
  const tipo = elegida(tipoId, opciones?.tipos);
  const sala = elegida(salaId, opciones?.salas);
  const instructora = elegida(instructorId, opciones?.instructoras);
  const falta = {
    clase: crear && !tipo, instructora: crear && equipo && !instructora, sala: crear && !sala, dia: !fecha, hora: !hora,
  };
  const faltan = [falta.clase && 'la clase', falta.instructora && 'quién la da', falta.sala && 'la sala', falta.dia && 'el día', falta.hora && 'la hora']
    .filter((x): x is string => Boolean(x));

  const duracionActual = modo?.tipo === 'mover' ? modo.duracionMin : null;
  const duracionNueva = duracion && Number(duracion) !== duracionActual ? Number(duracion) : null;
  const duraciones = DURACIONES.filter((m) => m !== duracionActual).map((m) => ({ id: String(m), nombre: `${m} min` }));

  async function guardar() {
    if (!modo || guardando) return;
    setIntentado(true);
    setError(null);
    if (faltan.length > 0) return;
    setGuardando(true);
    const r = modo.tipo === 'crear'
      ? await crearClasePuntualGestion(sesion, { tipoClaseId: tipo?.id ?? '', salaId: sala?.id ?? '', instructorId: instructora?.id ?? '', fecha, hora })
      : await moverClaseGestionCliente({
        sesionId: modo.sesionId,
        ...(fecha !== modo.fecha || hora !== modo.hora ? { fecha, hora } : {}),
        ...(salaId ? { salaId } : {}),
        ...(duracionNueva ? { duracionMin: duracionNueva } : {}),
        ...(modo.serie ? { soloEsta: true as const } : {}),
      });
    setGuardando(false);
    if (!r.ok) { setError(r.error); return; }
    alGuardar(textoTrasGuardar(r, modo.tipo === 'mover'));
    alCerrar();
  }

  const cargando = crear && !opciones ? 'Cargando…' : undefined;
  return (
    <HojaCompleta
      abierta={abierta}
      corta
      titulo={crear ? 'Nueva clase' : 'Mover clase'}
      alCerrar={alCerrar}
      sub={(
        <>
          {modo?.tipo === 'mover' && <p className="gm-hoja-sub">{modo.titulo}</p>}
          {modo?.tipo === 'mover' && modo.serie && <p className="gm-hoja-sub">Es de una serie: cambia solo esta clase.</p>}
          {modo?.tipo === 'crear' && modo.nota && <p className="gm-hoja-sub" role="status">{modo.nota}</p>}
        </>
      )}
    >
      {fallaOpciones && !opciones ? <p className="gm-formulario-error" role="alert">{fallaOpciones}</p> : (
        <FormularioDeHoja
          boton={crear ? 'Crear' : 'Guardar'}
          que={crear ? 'clase' : undefined}
          guardando={guardando}
          error={error ?? (intentado && faltan.length > 0 ? textoFalta(faltan) : null)}
          alEnviar={() => void guardar()}
        >
          <Grupo>
            {crear && (
              <FilaElegir
                Icono={Shapes} nombre="Clase" valor={tipo?.nombre ?? null} vacio={cargando} falta={intentado && falta.clase}
                control={{ tipo: 'lista', opciones: opciones?.tipos ?? [], ninguna: 'Elegir', value: tipo?.id ?? '', disabled: !opciones, alCambiar: setTipoId }}
              />
            )}
            {crear && equipo && (
              <FilaElegir
                Icono={UserRound} nombre="Instructora" valor={instructora?.nombre ?? null} vacio={cargando} falta={intentado && falta.instructora}
                control={{ tipo: 'lista', opciones: opciones?.instructoras ?? [], ninguna: 'Elegir', value: instructora?.id ?? '', disabled: !opciones, alCambiar: setInstructorId }}
              />
            )}
            <FilaElegir
              Icono={DoorOpen} nombre="Sala" valor={sala?.nombre ?? null} vacio={crear ? cargando : 'La misma'} falta={intentado && falta.sala}
              control={{ tipo: 'lista', opciones: opciones?.salas ?? [], ninguna: crear ? 'Elegir' : 'La misma', value: sala?.id ?? '', disabled: !opciones, alCambiar: setSalaId }}
            />
          </Grupo>
          <Grupo>
            <FilaElegir
              Icono={CalendarDays} nombre="Día" valor={fecha ? fechaCorta(fecha) : null} falta={intentado && falta.dia}
              control={{ tipo: 'date', min: hoyISO(), value: fecha, alCambiar: setFecha }}
            />
            <FilaElegir
              Icono={Clock3} nombre="Hora" valor={hora ? (tipo ? `${hora} – ${horaFin(hora, tipo.duracionMin)}` : hora) : null} falta={intentado && falta.hora}
              control={{ tipo: 'time', value: hora, alCambiar: setHora }}
            />
            {!crear && (
              <FilaElegir
                Icono={Hourglass} nombre="Duración" valor={duracionNueva ? `${duracionNueva} min` : null} vacio={`${duracionActual} min`}
                control={{ tipo: 'lista', opciones: duraciones, ninguna: `${duracionActual} min`, value: duracion, alCambiar: setDuracion }}
              />
            )}
          </Grupo>
        </FormularioDeHoja>
      )}
    </HojaCompleta>
  );
}
