// Aritmética exacta para cantidades (3 decimales) y valores COP (2 decimales).
// Se usa BigInt para no introducir errores de coma flotante en validaciones.

export function scaled(value, decimals) {
  const text = String(value ?? '').trim();
  if (!/^\d+(\.\d+)?$/.test(text)) {
    throw new Error(`Valor decimal inválido: ${text}`);
  }
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole + fraction.padEnd(decimals, '0').slice(0, decimals));
}

export function cents(value) {
  return scaled(value, 2);
}

export function quantityMillis(value) {
  return scaled(value, 3);
}

export function quantityByPriceCents(quantity, unitPrice) {
  const quantityUnits = quantityMillis(quantity);
  const priceCents = cents(unitPrice);
  return (quantityUnits * priceCents + 500n) / 1000n;
}

export function centsToDecimal(value) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / 100n;
  const fraction = String(absolute % 100n).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

export function sumCents(values) {
  return values.reduce((total, value) => total + cents(value), 0n);
}
