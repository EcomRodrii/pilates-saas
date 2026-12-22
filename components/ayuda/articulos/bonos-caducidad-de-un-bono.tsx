import Link from 'next/link';
import { AyudaResultado } from '@/components/ayuda/AyudaPasos';

export default function Contenido() {
  return (
    <>
      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '4px 0 12px' }}>Caducidad</h2>
      <p>
        Un bono de sesiones caduca a los días que marcaste en su Caducidad al crearlo en Membresías, contados desde
        que lo compra, se hayan gastado o no todas sus sesiones. Si lo dejaste vacío, no caduca. Una vez caducado, sus sesiones restantes ya no cuentan para reservar.
      </p>

      <h2 style={{ fontSize: 18, fontWeight: 700, margin: '28px 0 12px' }}>Pausar la membresía</h2>
      <p>
        Si un cliente deja de venir una temporada, puedes pausar su membresía: sus cuotas y bonos se congelan mientras
        dura.{' '}
        <Link href="/ayuda/bonos/pausar-la-membresia" style={{ color: 'inherit', textDecoration: 'underline' }}>Cómo pausar una membresía</Link>.
      </p>

      <AyudaResultado>
        Pausar no es lo mismo que cancelar: sigue de alta, con su historial y su plan, y no hace falta volver a venderle
        nada. Si un cliente dice que su bono no aparece,{' '}
        <Link href="/ayuda/problemas/un-bono-no-aparece" style={{ color: 'inherit', textDecoration: 'underline' }}>mira aquí primero</Link>.
      </AyudaResultado>
    </>
  );
}
