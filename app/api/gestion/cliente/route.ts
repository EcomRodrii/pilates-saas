import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { bloqueoPanelCerrado } from '@/lib/billing/billing-guard';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { leerGuardarCliente } from '@/lib/gestion/clientes-reglas';
import { crearCliente, editarCliente, opcionesDeAlta } from '@/lib/gestion/clientes-servidor';

export const dynamic = 'force-dynamic';

// Tentare Manager: dar de alta a un cliente y corregir su nombre, su correo o su teléfono.
//
//   POST { accion: 'opciones' }                                                     → { pideApellidos, pideMayoriaDeEdad }
//   POST { accion: 'crear', id, nombre, apellidos, email, telefono, mayorDeEdad? }  → { ok }
//   POST { accion: 'editar', id, nombre?, apellidos?, email?, telefono? }           → { ok }   solo los campos tocados
//
// Quien puede hacerlo en el panel (propietaria, gerencia y recepción). La sede sale de la sesión, nunca del cuerpo.
export async function POST(req: NextRequest) {
  try {
    const sesion = await verificarSesionStaff(req);
    if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    if (!puedeGestionarClientas(sesion.rol)) return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 });
    const peticion = leerGuardarCliente(await req.json().catch(() => null));
    if (!peticion) return NextResponse.json({ error: 'Revisa los datos: falta el nombre o hay algo demasiado largo.' }, { status: 400 });
    const limited = await enforceRateLimit(req, 'gestion-cliente', { max: 30, windowSeconds: 60 }, sesion.userId);
    if (limited) return limited;
    const bloqueo = await bloqueoPanelCerrado(sesion.studioId);
    if (bloqueo) return bloqueo;

    if (peticion.accion === 'opciones') return NextResponse.json(await opcionesDeAlta(sesion.studioId));
    const r = peticion.accion === 'crear' ? await crearCliente(sesion, peticion) : await editarCliente(sesion, peticion);
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
  } catch (err) {
    return errorInterno('gestion/cliente:POST', err, 'No se ha podido guardar. Vuelve a intentarlo.');
  }
}
