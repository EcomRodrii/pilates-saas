// Unidades de la API de Stripe, sin conversión de moneda ni tarifas.
// https://docs.stripe.com/currencies#zero-decimal
// https://support.stripe.com/questions/which-payments-methods-and-products-are-available-in-the-uae
const SIN_DECIMALES = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);
const TRES_DECIMALES = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);
export function dineroPayments(n: number | null, currency = "eur"): string {
  if (n === null || !Number.isFinite(n)) return "Por confirmar";
  const codigo = currency.toUpperCase();
  try {
    // ISK/UGX/HUF/TWD mantienen la representación de dos decimales en la API,
    // aunque la presentación habitual de algunas de ellas no muestre fracciones.
    const decimales = SIN_DECIMALES.has(codigo)
      ? 0
      : TRES_DECIMALES.has(codigo)
        ? 3
        : 2;
    const habitual = new Intl.NumberFormat("es-ES", {
      style: "currency",
      currency: codigo,
    }).resolvedOptions();
    return new Intl.NumberFormat("es-ES", {
      style: "currency",
      currency: codigo,
      minimumFractionDigits: Math.min(
        decimales,
        habitual.minimumFractionDigits ?? decimales,
      ),
      maximumFractionDigits: decimales,
    }).format(n / 10 ** decimales);
  } catch {
    return "Importe no disponible";
  }
}
