// Conversaciones en pausa por «Hablar con el estudio». PURO: cómo se enseña un contacto en el panel sin sacar el número entero.

/** `tel:+34600111222` → `+34 ••• ••• 222`; un BSUID (sin número) → «Contacto de WhatsApp». Nunca el dato completo. */
export function contactoEnmascarado(ref: string): string {
  if (ref.startsWith('tel:+')) {
    const num = ref.slice(5).replace(/\D/g, '');
    if (num.length < 6) return 'Contacto de WhatsApp';
    return `+${num.slice(0, 2)} ••• ••• ${num.slice(-3)}`;
  }
  return 'Contacto de WhatsApp';
}
