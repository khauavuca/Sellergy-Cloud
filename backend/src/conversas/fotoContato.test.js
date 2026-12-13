const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('./fotoContato');

const DIA = 24 * 3600 * 1000;
const agora = new Date('2026-12-10T12:00:00Z');
const ha = (dias) => new Date(agora.getTime() - dias * DIA);

test('precisaConferir: nunca conferida pede a foto', () => {
  assert.equal(f.precisaConferir({ fotoChave: null, fotoConferidaEm: null }, agora), true);
});

test('precisaConferir: com foto, so depois de 7 dias', () => {
  assert.equal(f.precisaConferir({ fotoChave: 'x', fotoConferidaEm: ha(6) }, agora), false);
  assert.equal(f.precisaConferir({ fotoChave: 'x', fotoConferidaEm: ha(8) }, agora), true);
});

test('precisaConferir: sem foto, tenta de novo depois de 3 dias', () => {
  assert.equal(f.precisaConferir({ fotoChave: null, fotoConferidaEm: ha(2) }, agora), false);
  assert.equal(f.precisaConferir({ fotoChave: null, fotoConferidaEm: ha(4) }, agora), true);
});

test('precisaConferir: sem conversa nao pede', () => {
  assert.equal(f.precisaConferir(null, agora), false);
});

test('respostaSemFoto: sem foto e foto escondida sao resposta definitiva', () => {
  assert.equal(f.respostaSemFoto({ output: { statusCode: 404 } }), true);
  assert.equal(f.respostaSemFoto({ data: 401 }), true);
  assert.equal(f.respostaSemFoto(new Error('item-not-found')), true);
  assert.equal(f.respostaSemFoto(new Error('not-authorized')), true);
});

test('respostaSemFoto: queda de rede ou tempo esgotado nao e definitivo', () => {
  assert.equal(f.respostaSemFoto({ output: { statusCode: 408 }, message: 'Timed Out' }), false);
  assert.equal(f.respostaSemFoto(new Error('Connection Closed')), false);
  assert.equal(f.respostaSemFoto(null), false);
});

test('enderecoDoWhatsapp: so https do proprio WhatsApp', () => {
  assert.equal(f.enderecoDoWhatsapp('https://pps.whatsapp.net/v/t61/foto.jpg?x=1'), true);
  assert.equal(f.enderecoDoWhatsapp('http://pps.whatsapp.net/foto.jpg'), false);
  assert.equal(f.enderecoDoWhatsapp('https://whatsapp.net.malicioso.com/foto.jpg'), false);
  assert.equal(f.enderecoDoWhatsapp('https://169.254.169.254/latest'), false);
  assert.equal(f.enderecoDoWhatsapp('nada'), false);
});

test('versaoDaFoto: muda quando a foto muda', () => {
  assert.equal(f.versaoDaFoto('contatos/abc/5562999990000-1765368000000.jpg'), '1765368000000');
  assert.equal(f.versaoDaFoto(null), null);
});
