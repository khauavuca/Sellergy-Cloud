// Correcoes da varredura de seguranca de 11/12/2026 (docs/seguranca-varredura-2026-12.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const { agruparIp, chaveDoIp } = require('./ipCliente');
const { usuarioDoSocket, podeVerBots } = require('./sessaoSocket');

test('IPv6 conta por sub-rede /64; IPv4 conta inteiro', () => {
  assert.equal(agruparIp('2804:14c:1:2:aaaa:bbbb:cccc:dddd'), agruparIp('2804:14c:1:2::1'));
  assert.notEqual(agruparIp('2804:14c:1:2::1'), agruparIp('2804:14c:1:3::1'));
  assert.equal(agruparIp('200.1.2.3'), '200.1.2.3');
  assert.equal(agruparIp('::ffff:200.1.2.3'), '200.1.2.3');
  assert.equal(agruparIp(''), 'desconhecido');
});

test('chave do limitador usa o IP do Cloudflare quando o pedido vem do tunel', () => {
  const req = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '2804:14c:1:2:9:9:9:9' }, ip: '127.0.0.1' };
  assert.equal(chaveDoIp(req), '2804:14c:1:2::/64');
});

const usuario = { id: 'u1', perfil: 'VENDEDOR', clienteId: 'c1', versaoSessao: 2, permissoes: { BOTS: { visualizar: true } } };
const deps = (extra = {}) => ({ tokenRevogado: async () => false, carregarUsuario: async () => usuario, carregarPapelAdmin: async () => null, ...extra });
const token = { id: 'u1', perfil: 'CLIENT', clienteId: 'c1', sv: 2 };

test('socket: perfil e negocio valem os do banco, nao os do token', async () => {
  const u = await usuarioDoSocket(token, 't', deps());
  assert.equal(u.perfil, 'VENDEDOR');
  assert.equal(u.clienteId, 'c1');
});

test('socket: recusa token encerrado, usuario excluido, versao antiga, desafio 2FA e suporte', async () => {
  const dados = { ...token };
  assert.equal(await usuarioDoSocket(dados, 't', deps({ tokenRevogado: async () => true })), null);
  assert.equal(await usuarioDoSocket(dados, 't', deps({ carregarUsuario: async () => null })), null);
  assert.equal(await usuarioDoSocket(dados, 't', deps({ carregarUsuario: async () => ({ ...usuario, versaoSessao: 3 }) })), null);
  assert.equal(await usuarioDoSocket({ ...dados, etapa: '2fa' }, 't', deps()), null);
  assert.equal(await usuarioDoSocket({ ...dados, suporte: true }, 't', deps()), null);
});

test('socket: admin desativado nao conecta', async () => {
  const dados = { id: 'a1', perfil: 'ADMIN', sv: 0 };
  const admin = { id: 'a1', perfil: 'ADMIN', clienteId: null, versaoSessao: 0 };
  assert.equal(await usuarioDoSocket(dados, 't', deps({ carregarUsuario: async () => admin, carregarPapelAdmin: async () => 'DESATIVADO' })), null);
  assert.ok(await usuarioDoSocket(dados, 't', deps({ carregarUsuario: async () => admin, carregarPapelAdmin: async () => null })));
});

test('QR do bot: dono e administrador veem; vendedor so com BOTS.visualizar', () => {
  assert.equal(podeVerBots({ perfil: 'CLIENT' }), true);
  assert.equal(podeVerBots({ perfil: 'ADMINISTRADOR' }), true);
  assert.equal(podeVerBots({ perfil: 'VENDEDOR', permissoes: { BOTS: { visualizar: true } } }), true);
  assert.equal(podeVerBots({ perfil: 'VENDEDOR', permissoes: { AGENDA: { visualizar: true } } }), false);
  assert.equal(podeVerBots(null), false);
});

// ---- Segunda leva (pontos que dependiam de decisao) ----

test('avisos da equipe: dono ve tudo; colaborador so do modulo que pode ver', () => {
  const { filtroAvisosDaEquipe } = require('../utils/notificacoes');
  assert.deepEqual(filtroAvisosDaEquipe({ perfil: 'CLIENT' }), {});
  assert.deepEqual(filtroAvisosDaEquipe({ perfil: 'ADMINISTRADOR' }), {});
  assert.equal(filtroAvisosDaEquipe({ perfil: 'VENDEDOR', permissoes: {} }), null);
  assert.equal(filtroAvisosDaEquipe(null), null);
  const soAgenda = filtroAvisosDaEquipe({ perfil: 'VENDEDOR', permissoes: { AGENDA: { visualizar: true } } });
  const texto = JSON.stringify(soAgenda);
  assert.ok(texto.includes('/app/agenda'));
  assert.ok(!texto.includes('CAIXA_DIVERGENCIA') && !texto.includes('/app/financeiro') && !texto.includes('RELATORIO_MENSAL_PRONTO'));
  const financeiro = JSON.stringify(filtroAvisosDaEquipe({ perfil: 'VENDEDOR', permissoes: { FINANCEIRO: { visualizar: true } } }));
  assert.ok(financeiro.includes('CAIXA_DIVERGENCIA') && financeiro.includes('CONTA_PAGAR_VENCENDO'));
});

test('conta do cliente: senha nova so com sessao aberta pelo codigo ha pouco', () => {
  const { podeDefinirSenha, sessaoCortada } = require('../clientesFinais/conta');
  const agora = Date.UTC(2026, 11, 11, 12, 0, 0);
  const seg = Math.floor(agora / 1000);
  assert.equal(podeDefinirSenha({ peloCodigo: true, emitidoEm: seg - 60 }, agora), true);
  assert.equal(podeDefinirSenha({ peloCodigo: true, emitidoEm: seg - 16 * 60 }, agora), false);
  assert.equal(podeDefinirSenha({ peloCodigo: false, emitidoEm: seg - 60 }, agora), false);
  assert.equal(podeDefinirSenha(null, agora), false);
  // corte: token anterior a troca de senha cai; o da propria troca continua
  const corte = new Date((seg - 100) * 1000);
  assert.equal(sessaoCortada({ emitidoEm: seg - 101 }, corte), true);
  assert.equal(sessaoCortada({ emitidoEm: seg - 100 }, corte), false);
  assert.equal(sessaoCortada({ emitidoEm: seg - 500 }, null), false);
});

test('teto por negocio: estoura no limite, e por negocio e por acao, e a hora renova', () => {
  const { cabeNoTeto, limpar } = require('./tetoNegocio');
  limpar();
  const t0 = 1_000_000;
  assert.equal(cabeNoTeto('codigo', 'a', 2, t0), true);
  assert.equal(cabeNoTeto('codigo', 'a', 2, t0 + 1), true);
  assert.equal(cabeNoTeto('codigo', 'a', 2, t0 + 2), false);
  assert.equal(cabeNoTeto('codigo', 'b', 2, t0 + 2), true);
  assert.equal(cabeNoTeto('fila', 'a', 2, t0 + 2), true);
  assert.equal(cabeNoTeto('codigo', 'a', 2, t0 + 3600 * 1000 + 5), true);
  assert.equal(cabeNoTeto('codigo', '', 2, t0), false);
  limpar();
});

test('webhook do Asaas: token da subconta so vale pro status da propria conta', () => {
  const antes = { ...process.env };
  process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN = 'p'.repeat(40);
  delete process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN_ANTERIOR;
  const { tokenDaSubconta, tokenDeContaConfere, tokenConfere } = require('../assinatura/webhookAsaas');
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  const tA = tokenDaSubconta(a);
  assert.ok(tA.length >= 32 && tA !== tokenDaSubconta(b) && tA !== process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN);
  assert.equal(tokenDeContaConfere(tA, { conta: a }), true);
  assert.equal(tokenDeContaConfere(tA, { conta: b }), false);
  assert.equal(tokenConfere(tA), false); // nunca vale pra cobranca da mensalidade
  assert.equal(tokenDeContaConfere('p'.repeat(40), { conta: a }), true); // contas antigas
  process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN_ANTERIOR = 'v'.repeat(40);
  assert.equal(tokenDeContaConfere('v'.repeat(40), {}), true);
  assert.equal(tokenConfere('v'.repeat(40)), false);
  process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN = antes.ASAAS_PLATAFORMA_WEBHOOK_TOKEN;
  if (antes.ASAAS_PLATAFORMA_WEBHOOK_TOKEN === undefined) delete process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN;
  delete process.env.ASAAS_PLATAFORMA_WEBHOOK_TOKEN_ANTERIOR;
});
