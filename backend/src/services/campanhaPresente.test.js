const test = require('node:test');
const assert = require('node:assert');
const p = require('./campanhaPresente');

const agora = new Date('2026-12-10T12:00:00-03:00');

test('presente: desconto e brinde validos', () => {
  const d = p.normalizarPresente({ tipo: 'DESCONTO', desconto: { tipo: 'PERCENTUAL', valor: '15' }, usosPorCliente: 2, validoAte: '2026-12-31' }, { agora });
  assert.equal(d.presente.desconto.valor, 15);
  assert.equal(d.presente.usosPorCliente, 2);
  const brinde = { variacaoId: 'v', produtoId: 'p', nome: 'Necessaire', tipoProduto: 'FISICO' };
  const b = p.normalizarPresente({ tipo: 'BRINDE', usosPorCliente: 1, limiteTotal: 50 }, { brinde, agora });
  assert.equal(b.presente.limiteTotal, 50);
  assert.ok(p.normalizarPresente({ tipo: 'BRINDE', usosPorCliente: 1 }, { agora }).erro);
});

test('presente: recusa usos invalidos, validade passada e % acima de 100', () => {
  assert.ok(p.normalizarPresente({ tipo: 'DESCONTO', desconto: { valor: 10 }, usosPorCliente: 0 }, { agora }).erro);
  assert.ok(p.normalizarPresente({ tipo: 'DESCONTO', desconto: { valor: 10 }, usosPorCliente: 1, validoAte: '2026-12-01' }, { agora }).erro);
  assert.ok(p.normalizarPresente({ tipo: 'DESCONTO', desconto: { tipo: 'PERCENTUAL', valor: 120 }, usosPorCliente: 1 }, { agora }).erro);
});

test('presente: desconto nunca passa do valor', () => {
  assert.equal(p.descontoSobre({ tipo: 'DESCONTO', desconto: { tipo: 'PERCENTUAL', valor: 10 } }, 129.9), 12.99);
  assert.equal(p.descontoSobre({ tipo: 'DESCONTO', desconto: { tipo: 'VALOR', valor: 50 } }, 30), 30);
});

test('presente: limites por cliente, total e validade', () => {
  const presente = { usosPorCliente: 2, limiteTotal: 3, validoAte: '2026-12-31T23:59:59-03:00' };
  assert.equal(p.motivoRecusa({ presente, usos: 1, totalResgates: 0, agora }), null);
  assert.match(p.motivoRecusa({ presente, usos: 2, totalResgates: 0, agora }), /todas as vezes/);
  assert.match(p.motivoRecusa({ presente, usos: 0, totalResgates: 3, agora }), /acabaram/);
  assert.match(p.motivoRecusa({ presente, usos: 0, totalResgates: 0, agora: new Date('2027-01-02') }), /venceu/);
});

test('presente: codigo pessoal e telefone', () => {
  assert.match(p.gerarCodigo('Maria José'), /^MARIAJOS-[A-Z2-9]{5}$/);
  assert.ok(p.mesmoTelefone('5562981234567', '(62) 98123-4567'));
  assert.ok(p.mesmoTelefone('6281234567', '62981234567'));
  assert.ok(!p.mesmoTelefone('62981234567', '62981234568'));
});
