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
