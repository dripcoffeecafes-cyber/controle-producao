import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerSessao, PAINEL_KITS, ORIGEM_APP } from '../kits-painel.js';

test('Kits: resposta 201 vira link com validade de 12 h', () => {
  const s = lerSessao(201, { url: `${PAINEL_KITS}/painel/#erp=abc`, validadeHoras: 12 }, 1000);
  assert.equal(s.url, `${PAINEL_KITS}/painel/#erp=abc`);
  assert.equal(s.expira, 1000 + 12 * 3600000);
});

test('Kits: 403 = acesso não liberado', () => {
  assert.throws(() => lerSessao(403, {}), /não liberado/);
});

test('Kits: link de outro endereço é recusado', () => {
  assert.throws(() => lerSessao(201, { url: 'https://outro.exemplo/painel/#erp=x' }), /inesperado/);
});

test('Kits: só o endereço do app pede a sessão', () => {
  assert.equal(ORIGEM_APP, 'https://cafes.bloomingclub.com.br');
});
