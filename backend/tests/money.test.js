import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarDays } from '../src/lib/http.js';
import { centsToDecimal, quantityByPriceCents, sumCents } from '../src/lib/money.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';

test('calcula el valor de una cantidad por precio usando aritmética exacta', () => {
  assert.equal(quantityByPriceCents('10', '25000'), 25000000n);
  assert.equal(centsToDecimal(quantityByPriceCents('10', '25000')), '250000.00');
  assert.equal(centsToDecimal(quantityByPriceCents('4', '26000')), '104000.00');
  assert.equal(centsToDecimal(quantityByPriceCents('2.345', '10.10')), '23.68');
  assert.equal(centsToDecimal(quantityByPriceCents('0.001', '0.01')), '0.00');
  assert.equal(centsToDecimal(sumCents(['10.10', '20.20', '0.70'])), '31.00');
});

test('calcula días calendario inclusivos sin depender de la zona horaria', () => {
  assert.equal(calendarDays('2027-01-11', '2027-01-19'), 9);
  assert.equal(calendarDays('2027-01-20', '2027-02-03'), 15);
  assert.equal(calendarDays('2027-07-23', '2027-08-19'), 28);
  assert.equal(calendarDays('2027-01-11', '2027-01-19'), 9);
  assert.equal(calendarDays('2027-01-19', '2027-01-11'), -7);
  assert.equal(calendarDays(null, '2027-01-11'), null);
});

test('almacena y verifica contraseñas con scrypt y sal aleatoria', async () => {
  const first = await hashPassword('ClaveSegura2027!');
  const second = await hashPassword('ClaveSegura2027!');
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('ClaveSegura2027!', first), true);
  assert.equal(await verifyPassword('otra-clave', first), false);
});
