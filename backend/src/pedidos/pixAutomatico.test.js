// Loja online com "Mandar o Pix sozinho": o pedido ja sai cobrado, sem aceite.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const stub = (rel, exportsObj) => {
  const file = require.resolve(path.join(__dirname, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exportsObj };
};

const estado = { recebimentoAtivo: true, falharCobranca: false, cobrancas: [], mensagens: [], notificacoes: [], pedido: null };

const prismaFake = {
  cliente: { findUnique: async () => ({ nome: 'Loja Bella', brandNome: null }) },
  configuracaoPagamento: { findUnique: async () => (estado.recebimentoAtivo ? { ativo: true } : null) },
  cobranca: { findFirst: async () => null },
  lead: { findFirst: async () => null },
  pedido: {
    updateMany: async ({ data }) => { Object.assign(estado.pedido, data); return { count: 1 }; },
    findUnique: async () => ({ ...estado.pedido }),
  },
};

stub('../prisma', prismaFake);
stub('../clientesFinais/porTelefone', {});
stub('../utils/locks', { lockClienteAdvisory: async () => {} });
stub('../services/caixaAutomatico', { obterOuAbrirSessaoCaixa: async () => null });
stub('../services/vendaService', { criarVenda: async () => null });
stub('../services/pagamentoService', {
  criarCobranca: async (dados) => {
    if (estado.falharCobranca) throw new Error('PSP fora do ar');
    const c = { id: `cob-${estado.cobrancas.length + 1}`, status: 'PENDENTE', qrCode: '000201PIXFAKE', linkUrl: null, ...dados };
    estado.cobrancas.push(c);
    return c;
  },
});
stub('../services/mensagemTenant', { enviarMensagemTenant: async (m) => { estado.mensagens.push(m); return { ok: true }; } });
stub('../utils/notificacoes', { criarNotificacaoTenant: async (_p, n) => { estado.notificacoes.push(n); } });

const { aposPedidoDaLoja } = require('./pedidoService');

function novoPedido() {
  estado.cobrancas = []; estado.mensagens = []; estado.notificacoes = [];
  estado.pedido = {
    id: 'ped-1', clienteId: 'cli-1', numero: 7, nomeCliente: 'Julia Prado', telefone: '11987654321',
    itens: [{ nome: 'Blusa de tricô', quantidade: 1, subtotal: 129.9 }], frete: 0, total: 129.9,
    status: 'NOVO', tokenPublico: 'tok_abcdefghijklmnop', leadId: null, cobrancaId: null,
  };
  return { ...estado.pedido };
}

test('ligado: gera o Pix, manda no WhatsApp e o pedido fica esperando pagamento', async () => {
  estado.recebimentoAtivo = true; estado.falharCobranca = false;
  const r = await aposPedidoDaLoja(novoPedido(), { pixAutomatico: true });
  assert.equal(r.pixEnviado, true);
  assert.equal(estado.cobrancas.length, 1);
  assert.equal(estado.cobrancas[0].origem, 'PEDIDO');
  assert.equal(estado.cobrancas[0].metodo, 'PIX');
  assert.equal(estado.cobrancas[0].valor, 129.9);
  assert.equal(estado.pedido.status, 'AGUARDANDO_PAGAMENTO');
  assert.equal(estado.mensagens.length, 1, 'uma mensagem so, ja com o Pix');
  assert.match(estado.mensagens[0].texto, /Pix copia e cola:\n000201PIXFAKE/);
  assert.match(estado.notificacoes[0].mensagem, /O Pix já foi enviado/);
});

test('desligado: segue o aceite manual (sem cobranca)', async () => {
  estado.recebimentoAtivo = true; estado.falharCobranca = false;
  const r = await aposPedidoDaLoja(novoPedido(), { pixAutomatico: false });
  assert.equal(r.pixEnviado, false);
  assert.equal(estado.cobrancas.length, 0);
  assert.equal(estado.pedido.status, 'NOVO');
  assert.match(estado.mensagens[0].texto, /Já já mandamos o Pix/);
  assert.match(estado.notificacoes[0].mensagem, /Aceite pra mandar o Pix/);
});

test('ligado sem recebimento conectado: nao tenta cobrar', async () => {
  estado.recebimentoAtivo = false; estado.falharCobranca = false;
  const r = await aposPedidoDaLoja(novoPedido(), { pixAutomatico: true });
  assert.equal(r.pixEnviado, false);
  assert.equal(estado.cobrancas.length, 0);
  assert.match(estado.notificacoes[0].mensagem, /Aceite pra mandar o Pix/);
});

test('ligado mas a cobranca falha: cai no aceite e avisa o negocio', async () => {
  estado.recebimentoAtivo = true; estado.falharCobranca = true;
  const r = await aposPedidoDaLoja(novoPedido(), { pixAutomatico: true });
  assert.equal(r.pixEnviado, false);
  assert.equal(estado.pedido.status, 'NOVO');
  assert.match(estado.notificacoes[0].mensagem, /Não deu pra gerar o Pix sozinho/);
  assert.match(estado.mensagens[0].texto, /Recebemos seu pedido #7/);
});
