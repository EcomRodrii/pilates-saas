'use client';

// Dar de alta a un cliente o corregir su contacto (el equipo). Solo nombre, correo y teléfono: ni bono, ni cobro, ni salud.

import { useEffect, useState } from 'react';
import { Interruptor } from '@/components/ui/interruptor';
import { useManager } from './contexto';
import { HojaCompleta } from './hojas';
import { ErrorGestion, type FichaDeClienta } from '@/lib/gestion/cliente';
import { darDeAlta, editarContacto, leerOpcionesAlta, type ContactoCliente, type OpcionesAlta } from '@/lib/gestion/cliente-fichas';
import { camposTocados } from '@/lib/gestion/clientes-reglas';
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
  const { alCaducar } = useManager();
  const crear = cliente === null;
  const [id, setId] = useState('');
  const [campos, setCampos] = useState<ContactoCliente>(VACIO);
  const [alAbrir, setAlAbrir] = useState<ContactoCliente>(VACIO);
  const [mayorDeEdad, setMayorDeEdad] = useState(false);
  const [opciones, setOpciones] = useState<OpcionesAlta | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setMayorDeEdad(false);
      setGuardando(false);
      setError(null);
    }
  }

  // Lo que pide el estudio al dar de alta. Si no se puede leer, el servidor lo dice al guardar.
  useEffect(() => {
    if (!abierta || !crear || opciones) return;
    let vivo = true;
    leerOpcionesAlta().then(
      (o) => { if (vivo) setOpciones(o); },
      (e) => {
        if (!vivo) return;
        if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
        setError('No hemos podido cargar los datos. Cierra y vuelve a abrir.');
      },
    );
    return () => { vivo = false; };
  }, [abierta, crear, opciones, alCaducar]);

  const listo = Boolean(campos.nombre.trim()) && (!crear || (opciones !== null
    && (Boolean(campos.apellidos.trim()) || !opciones.pideApellidos) && (mayorDeEdad || !opciones.pideMayoriaDeEdad)));

  async function guardar() {
    if (guardando || !listo) return;
    setGuardando(true);
    setError(null);
    const r = crear ? await darDeAlta(id, campos, mayorDeEdad) : await editarContacto(id, camposTocados(alAbrir, campos));
    setGuardando(false);
    if (!r.ok) {
      if (r.sesionCaducada) { alCaducar(); return; }
      setError(r.error);
      return;
    }
    alCerrar();
    alGuardar(id);
  }

  const campo = (nombre: keyof ContactoCliente) => ({
    value: campos[nombre],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setCampos((c) => ({ ...c, [nombre]: e.target.value })),
    // Son los datos de otra persona: que el móvil no proponga los de quien lo lleva.
    autoComplete: 'off',
  });

  return (
    <HojaCompleta abierta={abierta} titulo={crear ? 'Nuevo cliente' : 'Editar cliente'} alCerrar={alCerrar}>
      <form className="gm-formulario" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
        <div className="gm-campos">
          <label className="gm-campo">Nombre<input {...campo('nombre')} maxLength={80} autoCapitalize="words" enterKeyHint="next" /></label>
          <label className="gm-campo">Apellidos<input {...campo('apellidos')} maxLength={120} autoCapitalize="words" enterKeyHint="next" /></label>
          <label className="gm-campo">Correo<input {...campo('email')} type="email" inputMode="email" maxLength={254} autoCapitalize="none" autoCorrect="off" enterKeyHint="next" /></label>
          <label className="gm-campo">Teléfono<input {...campo('telefono')} type="tel" inputMode="tel" maxLength={40} enterKeyHint="done" /></label>
          {crear && opciones?.pideMayoriaDeEdad && (
            <div className="gm-campo" data-interruptor>
              Tiene 18 años o más
              <Interruptor on={mayorDeEdad} ariaLabel="Tiene 18 años o más" onChange={setMayorDeEdad} />
            </div>
          )}
        </div>
        {error && <p className="gm-nota" role="alert" data-error>{error}</p>}
        <div className="gm-formulario-pie">
          <button type="submit" className="gm-boton" disabled={!listo || guardando} aria-busy={guardando || undefined}>
            {guardando ? 'Guardando…' : crear ? 'Crear cliente' : 'Guardar'}
          </button>
        </div>
      </form>
    </HojaCompleta>
  );
}
