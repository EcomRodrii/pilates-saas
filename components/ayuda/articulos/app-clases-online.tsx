import { AyudaAntesDeEmpezar } from '@/components/ayuda/AyudaPasos';

// Verificado contra: components/ondemand/pantalla-clases-online.tsx (la pantalla),
// lib/ondemand/panel.ts (qué se guarda y quién puede), lib/ondemand/enlaces.ts (qué enlaces se aceptan) y
// lib/ondemand/acceso.ts (quién ve cada cosa).

const h2 = { fontSize: 18, fontWeight: 700, margin: '28px 0 12px' } as const;
const lista = { margin: '0 0 12px', paddingLeft: 20, lineHeight: 1.7 } as const;

export default function Contenido() {
  return (
    <>
      <AyudaAntesDeEmpezar>
        Quieres que tus clientes tengan clases grabadas en su app, sin pagar un servicio de vídeo. Subes los vídeos a
        YouTube, pegas su enlace en Tentare y decides quién puede verlos.
      </AyudaAntesDeEmpezar>

      <h2 style={{ ...h2, marginTop: 4 }}>Dónde está</h2>
      <p>
        En el menú, <strong>Clases online</strong>. Lo gestionan el propietario y la gerencia; recepción y los
        instructores no lo ven.
      </p>

      <h2 style={h2}>Cómo se monta</h2>
      <ul style={lista}>
        <li>
          <strong>Nueva colección.</strong> Una colección agrupa vídeos en cualquier orden («Espalda sana»). Un{' '}
          <strong>programa</strong> es lo mismo, pero con las clases en orden.
        </li>
        <li>
          <strong>Añade vídeos</strong> pegando su enlace de YouTube (vale el de «Compartir», el de la barra de
          direcciones y los Shorts). Tentare guarda solo el identificador y los reproduce con el reproductor de
          YouTube sin cookies de seguimiento.
        </li>
        <li>
          <strong>Elige quién puede verla:</strong> quien tenga una cuota activa, quien tenga ciertos planes o bonos,
          todas tus clientes o personas concretas.
        </li>
        <li>
          <strong>Publícala</strong> con el interruptor de la lista. Mientras sea un borrador no la ve nadie.
        </li>
        <li>
          Para que salga en la app, enciende <strong>«Mostrar «On Demand» en la app de tus clientes»</strong>. Viene
          apagado.
        </li>
      </ul>

      <h2 style={h2}>Qué pasa con los bonos</h2>
      <p>
        Con un bono basta con tenerlo <strong>activo y compatible</strong>: ver un vídeo no gasta sesiones y no hay
        límite de visionados mientras el bono siga vigente. Un bono agotado o caducado, o un cliente con la
        membresía en pausa, deja de ver lo que era solo para planes.
      </p>

      <h2 style={h2}>Lo que conviene saber</h2>
      <ul style={lista}>
        <li>
          Un vídeo <strong>«No listado»</strong> de YouTube no aparece en buscadores, pero{' '}
          <strong>quien tenga el enlace puede compartirlo</strong>. Si necesitas protegerlo de verdad, esta no es la
          herramienta.
        </li>
        <li>Borrar una colección o un vídeo en Tentare no lo borra de tu cuenta de YouTube.</li>
        <li>
          En la app de iPhone cada cliente ve solo lo que le toca por su plan; no hay compras ni desbloqueos dentro de
          la app.
        </li>
      </ul>
    </>
  );
}
