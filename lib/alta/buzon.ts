// «Abrir Gmail»: el buzón web de quien acaba de recibir un código, según el
// dominio de su email. Solo los que no dejan dudas: en un dominio propio no se
// sabe quién lleva el correo, y un botón al sitio equivocado es peor que ninguno.

const BUZONES: Readonly<Record<string, { nombre: string; url: string }>> = {
  gmail: { nombre: 'Gmail', url: 'https://mail.google.com/' },
  outlook: { nombre: 'Outlook', url: 'https://outlook.live.com/mail/' },
  yahoo: { nombre: 'Yahoo', url: 'https://mail.yahoo.com/' },
  icloud: { nombre: 'iCloud', url: 'https://www.icloud.com/mail' },
};

const DE_QUIEN: Readonly<Record<string, keyof typeof BUZONES>> = {
  'gmail.com': 'gmail', 'googlemail.com': 'gmail',
  'hotmail.com': 'outlook', 'hotmail.es': 'outlook', 'outlook.com': 'outlook', 'outlook.es': 'outlook', 'live.com': 'outlook',
  'yahoo.com': 'yahoo', 'yahoo.es': 'yahoo',
  'icloud.com': 'icloud', 'me.com': 'icloud',
};

export function buzonDe(email: string): { nombre: string; url: string } | null {
  const dominio = email.trim().toLowerCase().split('@')[1] ?? '';
  const quien = Object.hasOwn(DE_QUIEN, dominio) ? DE_QUIEN[dominio] : undefined;
  return quien ? BUZONES[quien] : null;
}
