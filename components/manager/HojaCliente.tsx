'use client';

// Dar de alta a un cliente o corregir sus datos (el equipo): contacto y, al editar, género y NIF (este, solo quien lo ve en
// el panel). Ni bono, ni cobro, ni salud.

import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { useManager } from './contexto';
import { FilaElegir, FilaInterruptor, FilaTexto, FormularioDeHoja, Grupo, textoFalta } from './formulario';
import { HojaCompleta } from './hojas';
import { ErrorGestion, type FichaDeClienta } from '@/lib/gestion/cliente';
import { darDeAlta, editarContacto, guardarNif, leerMasDatos, leerOpcionesAlta, type ContactoCliente, type MasDatos, type OpcionesAlta } from '@/lib/gestion/cliente-fichas';
import { ETIQUETA_GENERO, GENEROS } from '@/lib/genero';
import { puedeVerDatosPrivadosSocia } from '@/lib/permisos-reglas';
import { camposTocados } from '@/lib/gestion/clientes-reglas';
import { emailValido } from '@/lib/csv';
import { uid } from '@/lib/utils';

const VACIO: ContactoCliente = { nombre: '', apellidos: '', email: '', telefono: '' };

export function HojaCliente({ abierta, cliente, nombre, alCerrar, alGuardar }: {
  abierta: boolean;
  /** `null`: uno nuevo. */
  cliente: Pick<FichaDeClienta, 'id' | 'pila' | 'apellidos' | 'email' | 'telefono'> | null;
  /** Lo que ya se sabe de uno nuevo. */
  nombre?: string;
  alCerrar: () => void;
  alGuardar: (id: string) => void;
}) {
  const { alCaducar, sesion } = useManager();
  const crear = cliente === null;
  const [id, setId] = useState('');
  const [campos, setCampos] = useState<ContactoCliente>(VACIO);
  const [alAbrir, setAlAbrir] = useState<ContactoCliente>(VACIO);
  const [mayorDeEdad, setMayorDeEdad] = useState(false);
  const [opciones, setOpciones] = useState<OpcionesAlta | null>(null);
  /** Género y NIF: hasta que no se leen no se enseñan, para no guardar un vacío encima de lo que hay. */
  const [mas, setMas] = useState<{ alAbrir: MasDatos; ahora: MasDatos } | null>(null);
  const [falloMas, setFalloMas] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Ya se ha pulsado el botón: desde entonces se marca lo que falta. */
  const [intentado, setIntentado] = useState(false);

  // Se rellena al abrir, no cada vez que se vuelve a leer la ficha: así no pisa lo que ya se ha escrito.
  const [vista, setVista] = useState(false);
  if (abierta !== vista) {
    setVista(abierta);
    if (abierta) {
      setId(cliente?.id ?? `soc-${uid()}`);
      const inicial = cliente ? { nombre: cliente.pila, apellidos: cliente.apellidos, email: cliente.email ?? '', telefono: cliente.telefono ?? '' } : { ...VACIO, nombre: nombre?.trim().slice(0, 80) ?? '' };
      setCampos(inicial);
      setAlAbrir(inicial);
      // Se vuelve a leer en cada alta: si la vez anterior falló, no se arrastra lo que se supuso.
      setOpciones(null);
      setMas(null);
      setFalloMas(false);
      setMayorDeEdad(false);
      setGuardando(false);
      setError(null);
      setIntentado(false);
    }
  }

  // Lo que pide el estudio al dar de alta. Si no se puede leer, el servidor lo dice al guardar.
  useEffect(() => {
    if (!abierta || !crear || opciones) return;
    let vivo = true;
    leerOpcionesAlta().then(
      (o) => { if (vivo) { setOpciones(o); setError(null); } },
      (e) => {
        if (!vivo) return;
        if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
        setError('No hemos podido cargar los datos. Cierra y vuelve a abrir.');
      },
    );
    return () => { vivo = false; };
  }, [abierta, crear, opciones, alCaducar]);

  const idEditado = cliente?.id;
  const verNif = puedeVerDatosPrivadosSocia(sesion.rol);
  useEffect(() => {
    if (!abierta || !idEditado) return;
    let vivo = true;
    leerMasDatos(sesion.studioId, idEditado, verNif).then(
      (d) => { if (vivo) setMas({ alAbrir: d, ahora: d }); },
      () => { if (vivo) setFalloMas(true); },
    );
    return () => { vivo = false; };
  }, [abierta, idEditado, verNif, sesion.studioId]);

  const falta = {
    nombre: !campos.nombre.trim(),
    apellidos: crear && Boolean(opciones?.pideApellidos) && !campos.apellidos.trim(),
    // Solo si se ha tocado: el de siempre, aunque esté mal, no impide corregir el teléfono.
    correo: campos.email !== alAbrir.email && campos.email.trim() !== '' && !emailValido(campos.email),
    edad: crear && Boolean(opciones?.pideMayoriaDeEdad) && !mayorDeEdad,
  };
  const faltan = [falta.nombre && 'el nombre', falta.apellidos && 'los apellidos'].filter((x): x is string => Boolean(x));
  const aviso = !intentado ? null
    : faltan.length > 0 ? textoFalta(faltan)
      : falta.correo ? 'Revisa el correo: le falta algo.'
        : falta.edad ? 'Confirma que tiene 18 años o más.' : null;

  async function guardar() {
    if (guardando) return;
    setIntentado(true);
    // Sin saber lo que pide el estudio no se manda: lo que falte se diría tarde.
    if (crear && !opciones) { setError((e) => e ?? 'Un momento: aún se está cargando. Vuelve a pulsar.'); return; }
    setError(null);
    if (Object.values(falta).some(Boolean)) return;
    setGuardando(true);
    const genero = mas && mas.ahora.genero !== mas.alAbrir.genero ? { genero: mas.ahora.genero } : {};
    let r = crear ? await darDeAlta(id, campos, mayorDeEdad) : await editarContacto(id, { ...camposTocados(alAbrir, campos), ...genero });
    if (r.ok && mas?.ahora.nif != null && mas.ahora.nif !== mas.alAbrir.nif) {
      const n = await guardarNif(id, mas.ahora.nif);
      // Lo demás ya está guardado: se dice, para que no parezca que no ha entrado nada.
      if (!n.ok) r = n.sesionCaducada ? n : { ...n, error: `Lo demás se ha guardado; el NIF no. ${n.error}` };
    }
    setGuardando(false);
    if (!r.ok) {
      if (r.sesionCaducada) { alCaducar(); return; }
      setError(r.error);
      return;
    }
    alCerrar();
    alGuardar(id);
  }

  const campo = (cual: keyof ContactoCliente) => ({
    value: campos[cual],
    alCambiar: (valor: string) => setCampos((c) => ({ ...c, [cual]: valor })),
    // Son los datos de otra persona: que el móvil no proponga los de quien lo lleva.
    autoComplete: 'off',
  });
  const opcional = (cual: 'apellidos' | 'email' | 'telefono') => (crear && !(cual === 'apellidos' && opciones?.pideApellidos) ? 'Opcional' : undefined);

  return (
    <HojaCompleta abierta={abierta} titulo={crear ? 'Nuevo cliente' : 'Editar cliente'} alCerrar={alCerrar}>
      <FormularioDeHoja
        boton={crear ? 'Crear' : 'Guardar'}
        que={crear ? 'cliente' : undefined}
        guardando={guardando}
        error={error ?? aviso}
        alEnviar={() => void guardar()}
      >
        <Grupo>
          <FilaTexto nombre="Nombre" {...campo('nombre')} primero={crear} falta={intentado && falta.nombre} maxLength={80} autoCapitalize="words" enterKeyHint="next" />
          <FilaTexto nombre="Apellidos" {...campo('apellidos')} falta={intentado && falta.apellidos} placeholder={opcional('apellidos')} maxLength={120} autoCapitalize="words" enterKeyHint="next" />
        </Grupo>
        <Grupo>
          <FilaTexto nombre="Correo" {...campo('email')} falta={intentado && falta.correo} placeholder={opcional('email')} type="email" inputMode="email" maxLength={254} autoCapitalize="none" autoCorrect="off" enterKeyHint="next" />
          <FilaTexto nombre="Teléfono" {...campo('telefono')} placeholder={opcional('telefono')} type="tel" inputMode="tel" maxLength={40} enterKeyHint="done" />
        </Grupo>
        {mas && (
          <Grupo>
            <FilaElegir
              Icono={UserRound} nombre="Género" valor={GENEROS.find((g) => g === mas.ahora.genero) ? ETIQUETA_GENERO[mas.ahora.genero as keyof typeof ETIQUETA_GENERO] : null} vacio="Sin indicar"
              control={{ tipo: 'lista', opciones: GENEROS.map((g) => ({ id: g, nombre: ETIQUETA_GENERO[g] })), ninguna: 'Sin indicar', value: mas.ahora.genero, alCambiar: (genero) => setMas((m) => m && { ...m, ahora: { ...m.ahora, genero } }) }}
            />
            {mas.ahora.nif != null && (
              <FilaTexto nombre="NIF" value={mas.ahora.nif} alCambiar={(nif) => setMas((m) => m && { ...m, ahora: { ...m.ahora, nif } })} autoComplete="off" autoCapitalize="characters" autoCorrect="off" maxLength={32} />
            )}
          </Grupo>
        )}
        {falloMas && <p className="gm-nota" role="status">No hemos podido cargar el resto de sus datos: puedes cambiar el contacto.</p>}
        {crear && opciones?.pideMayoriaDeEdad && (
          <Grupo><FilaInterruptor nombre="Tiene 18 años o más" puesto={mayorDeEdad} falta={intentado && falta.edad} alCambiar={setMayorDeEdad} /></Grupo>
        )}
      </FormularioDeHoja>
    </HojaCompleta>
  );
}
