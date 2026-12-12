import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumo, ROBO } from '../atendimento.js';

test('Atendimento: resumo do período para os cartões', () => {
  const porHora = Array(24).fill(0); porHora[14] = 9; porHora[9] = 4;
  const r = resumo({ conversas: 20, novos: 3, resolvidasPeloRobo: 15, conversasComPassagem: 4, conversasComEquipe: 5, comEquipeAgora: 2, erros: 1,
    passagens: { passagem: 1, 'clube-novo': 3, 'clube-assinante': 0 }, porHora });
  assert.equal(r.roboPct, 75);
  assert.equal(r.equipe, 5);
  assert.equal(r.pico, '14h às 15h');
  assert.deepEqual(r.passagens.map(x => x.nome), ['Quer assinar o Clube', 'Outros assuntos']);
});

test('Atendimento: período vazio não quebra', () => {
  const r = resumo({});
  assert.equal(r.conversas, 0);
  assert.equal(r.roboPct, 0);
  assert.equal(r.pico, '');
});

test('Atendimento: a chave do robô nunca está no app', async () => {
  const { readFile } = await import('node:fs/promises');
  const txt = await readFile(new URL('../atendimento.js', import.meta.url), 'utf8');
  assert.ok(!/ERP_API_KEY\s*[=:]/.test(txt));
  assert.ok(ROBO.startsWith('https://atendimento-ia.'));
});
