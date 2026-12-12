const test = require('node:test');
const assert = require('node:assert');
const { horaLegivel, ferramentas, chave } = require('./agendar');
const { ferramentasDoBot } = require('./index');
const { montarHistorico, textoAgora } = require('../iaRouter');

test('horaLegivel mostra dia e hora no fuso de Brasilia', () => {
  // 17:30 UTC = 14:30 em Brasilia
  assert.match(horaLegivel('2026-12-05T17:30:00.000Z'), /05\/12 às 14:30/);
});

test('AGENDAR libera as 3 ferramentas pro bot', () => {
  assert.equal(chave, 'AGENDAR');
  const { tools } = ferramentasDoBot(['AGENDAR']);
  assert.deepEqual(tools.map((t) => t.function.name), ['listar_servicos', 'horarios_livres', 'marcar_agendamento', 'calcular_frete', 'chamar_atendente']);
  assert.equal(ferramentas.length, 3);
});

test('sem AGENDAR nas acoes, nada de ferramenta de agenda', () => {
  const { tools } = ferramentasDoBot(['CONSULTAR_ESTOQUE']);
  assert.ok(!tools.some((t) => t.function.name === 'marcar_agendamento'));
});

test('montarHistorico: ordem cronologica, so texto, papeis certos', () => {
  const h = montarHistorico([
    { direcao: 'SAIDA', texto: 'Qual dia?', tipo: 'TEXTO' },
    { direcao: 'ENTRADA', texto: '', tipo: 'IMAGEM' },
    { direcao: 'ENTRADA', texto: 'Quero corte', tipo: 'TEXTO' },
  ]);
  assert.deepEqual(h, [
    { role: 'user', content: 'Quero corte' },
    { role: 'assistant', content: 'Qual dia?' },
  ]);
});

test('textoAgora traz a data em AAAA-MM-DD de Brasilia', () => {
  assert.match(textoAgora(new Date('2026-12-04T02:00:00Z')), /2026-12-03/);
});
