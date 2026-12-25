import Link from 'next/link';
import { AyudaResultado, AyudaAntesDeEmpezar } from '@/components/ayuda/AyudaPasos';

// Verificado contra: components/manager/ShellManager.tsx (la barra), components/manager/** (cada
// pantalla), app/invitacion/page.tsx (la primera entrada), lib/configuracion/secciones.ts (dónde está el
// enlace) y app/portal/[slug]/equipo/** (lo que todavía solo está en la app del estudio).

const enlace = { color: 'inherit', textDecoration: 'underline' } as const;
const h2 = { fontSize: 18, fontWeight: 700, margin: '28px 0 12px' } as const;
const lista = { margin: '0 0 12px', paddingLeft: 20, lineHeight: 1.7 } as const;

export default function Contenido() {
  return (
    <>
      <AyudaAntesDeEmpezar>
        Tu equipo no ve el panel de gestión: trabaja en <strong>Tentare Manager</strong>, desde el móvil o el
        ordenador. Ahí tiene su agenda, pasa lista, ve a sus clientes y dice cuándo puede dar clase.
      </AyudaAntesDeEmpezar>

      <h2 style={{ ...h2, marginTop: 4 }}>El enlace para dárselo</h2>
      <p>
        En <strong>Configuración</strong> &gt; <strong>Mi equipo</strong> &gt;{' '}
        <strong>«La app de tu equipo»</strong>, con un botón para copiarlo. Lleva a admin.tentare.app, donde
        entran con su correo.
      </p>

      <h2 style={h2}>Cómo entra la primera vez</h2>
      <p>
        Cuando la{' '}
        <Link href="/ayuda/instructores/dar-de-alta-una-instructora" style={enlace}>das de alta en Equipo</Link>,
        recibe un correo de invitación. Al abrirlo pone <strong>su correo</strong> (el de su ficha) y el{' '}
        <strong>código de 6 cifras</strong> que le llega. No tiene que crear contraseña ni elegir cómo entrar.
      </p>
      <p>
        Las siguientes veces puede usar <strong>«Entrar con un código al correo»</strong>. Si además es cliente
        tuya, reserva sus clases en la app de tu estudio, como cualquier cliente.
      </p>

      <h2 style={h2}>Qué tiene en Tentare Manager</h2>
      <p>
        Abajo tiene una barra con tres botones: la lupa, para <strong>buscar</strong> clientes y clases de los
        próximos siete días; las secciones, en el centro; y, si tu estudio usa el control de acceso con QR,{' '}
        <strong>escanear</strong>. En «Hoy», la campana de arriba enseña sus avisos.
      </p>
      <ul style={lista}>
        <li>
          <strong>Hoy</strong> — sus clases del día. Aquí le llegan las ofertas de{' '}
          <Link href="/ayuda/instructores/sustituciones" style={enlace}>sustitución</Link>, con dos botones:
          «La cubro» y «No puedo».
        </li>
        <li>
          <strong>Agenda</strong> — sus clases y, aparte, el calendario de todo el estudio, solo para mirar. Si lo
          permites en Configuración &gt; Mi equipo, con «+» crea sus propias clases.
        </li>
        <li>
          <strong>Clientes</strong> — los de sus propias clases, del último mes y el mes que viene.
        </li>
        <li>
          <strong>Más</strong> — fichar su jornada (lo explica el{' '}
          <Link href="/ayuda/instructores/control-horario" style={enlace}>control horario</Link>), su
          disponibilidad, sus ausencias y <strong>Editar perfil</strong> (foto, nombre, teléfono y presentación).
        </li>
      </ul>

      <h2 style={h2}>Pasar lista, no poder dar una clase y la nota de sesión</h2>
      <p>
        Desde la clase ve quién viene y lo marca desde el móvil. Si no puede darla, pulsa{' '}
        <strong>«No puedo dar esta clase»</strong>: no se cancela, se busca quién la cubra.
      </p>
      <p>
        En la ficha de un cliente puede abrir sus avisos de salud y dejar la <strong>nota de la sesión</strong>.
        Solo si ese cliente tiene el consentimiento de salud vigente: sin él, no se le abre esa parte, y cada vez
        que la abre queda registrado.
      </p>

      <h2 style={h2}>Lo que sigue en la app del estudio</h2>
      <p>
        Los mensajes con sus clientes y sus valoraciones todavía están en la app de tu estudio, en la dirección de tu
        estudio terminada en <strong>/equipo</strong>.
      </p>

      <h2 style={h2}>Su tarifa la sigues poniendo tú</h2>
      <p>
        En su perfil de la app del estudio ve <strong>su tarifa por hora y su base mensual</strong>, pero solo las
        lee: las fijas tú desde el panel.
      </p>

      <h2 style={h2}>Qué no hace</h2>
      <p>
        El instructor <strong>no ve el panel de gestión</strong>: si lo abre, aterriza en su «Hoy» de Manager. Lo
        que es trabajo de mostrador se queda en el mostrador y no lo verá:
      </p>
      <ul style={lista}>
        <li>Apuntar o quitar clientes de una clase, y editar o cancelar una clase ya programada.</li>
        <li>Crear una <Link href="/ayuda/reservas/clases-que-se-repiten" style={enlace}>serie</Link> o renovarla.</li>
        <li>El teléfono o el email de sus compañeras y de los clientes.</li>
        <li>Cobros, caja y cualquier cosa de dinero que no sea su propia tarifa.</li>
      </ul>
      <p>
        Si además <strong>gestiona en otra de tus sedes</strong>, ahí sí entra al panel con el rol que le hayas dado.
        Lo que puede hacer cada rol está en{' '}
        <Link href="/ayuda/instructores/permisos-por-rol" style={enlace}>qué puede hacer cada rol</Link>.
      </p>

      <AyudaResultado>
        Si un instructor te dice que «no ve nada» al entrar, lo más normal es que aún no haya marcado su
        disponibilidad, o que esté entrando con un correo distinto del que tiene en su ficha de Equipo. Comprueba ese
        correo antes de volver a invitarla.
      </AyudaResultado>
    </>
  );
}
