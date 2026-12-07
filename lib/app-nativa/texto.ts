/** Para comparar como lo haría una persona: sin tildes ni mayúsculas. */
export function sinTildes(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
