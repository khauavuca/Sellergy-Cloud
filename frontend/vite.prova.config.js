// SO PRA CONFERIR LOCAL (nao commitar): front local falando com a API de producao via proxy.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Tela do dono com dados de exemplo: subir com --port 5198.
const MODO_DONO = process.argv.includes('5198');

// Conta de exemplo pra conferir a tela /conta sem login de verdade.
const CONTA_EXEMPLO = { id: 'x', telefone: '(62) 90000-0000', nome: 'Cliente Exemplo', email: 'cliente@exemplo.com', dataNascimento: '2000-12-06', lembretes: true, temSenha: true, enderecos: [], completa: true, fotoUrl: null };
const ped = (numero, total, status, dia) => ({ numero, loja: 'Fashion', total, status, criadoEm: '2026-12-' + dia + 'T15:00:00Z', link: '/loja/fashion/pedido/' + numero });
const RESUMO_EXEMPLO = {
  presentes: [],
  pacotes: [{ lugar: 'Fashion', nome: 'Massagem Relaxante · 4 sessões', servico: 'Massagem Relaxante', sessoesTotal: 4, sessoesUsadas: 1, saldo: 3, marcadas: 1, livres: 2, validoAte: '2027-03-10T02:59:59Z', situacao: 'ATIVO', link: '/agendar/fashion' }],
  horarios: process.env.PROVA_VAZIA ? [] : [{ data: '2026-12-12T17:00:00Z', servico: 'Corte Feminino', lugar: 'Fashion', profissional: 'Ana Beatriz' }, { data: '2026-12-19T13:30:00Z', servico: 'Esmaltação em Gel', lugar: 'Fashion', profissional: 'Carla Mendes' }],
  pedidos: [ped(12, 259.8, 'AGUARDANDO_PAGAMENTO', '10'), ped(11, 499.7, 'AGUARDANDO_PAGAMENTO', '09'), ped(9, 79.9, 'PAGO', '09'), ped(5, 112.5, 'CONCLUIDO', '09'), ped(2, 82.5, 'CANCELADO', '03')],
  lugares: [{ nome: 'Fashion', logo: null, loja: '/loja/fashion', agenda: '/agendar/fashion' }],
};
// Admin de exemplo pra conferir as telas do CRM sem login de verdade.
const ASAAS_EXEMPLO = { configurada: true, origem: 'servidor', ambiente: 'sandbox', chave: '$aact_hmlg_••••••••3f9a', salvoEm: null, clientesVinculados: 0, conta: { nome: 'Conta de teste', cpfCnpj: '11222333000181', email: 'teste@exemplo.com' }, contaErro: null, saldo: 0, webhook: { url: 'https://api.sellergycloud.com/webhooks/assinatura/asaas', tokenConfigurado: true, ultimoEm: null, ultimoEvento: null, hoje: 0, cadastrado: false, ativo: false } };
const ADMIN_EXEMPLO = {
  'GET /autenticacao/perfil': { id: 'a', nome: 'Administrador', email: 'admin@exemplo.com', perfil: 'ADMIN', papelAdmin: 'DONO', acoesAdmin: ['cobranca.ver','cobranca.baixa','plano.mudar','cobranca.desconto','suporte.entrar','cobranca.estenderTeste','assinaturas.ver','clientes.ver'], mfa: true, admin2faObrigatorio: true, csrfToken: 'x' },
  'GET /admin/plataforma/asaas': ASAAS_EXEMPLO,
  'POST /admin/plataforma/asaas/testar': { ok: true, ambiente: 'producao', conta: { nome: 'Sellergy Cloud LTDA', cpfCnpj: '11222333000181' } },
  'GET /admin/plataforma/credenciais': [{ tipo: 'DEEPSEEK_KEY', configurada: true, atualizadoEm: '2026-12-02T12:00:00Z' }, { tipo: 'FOCUS_NFE_KEY', configurada: true, atualizadoEm: '2026-12-02T12:00:00Z' }],
  'GET /admin/plataforma/integracoes/clientes': { totais: { iaLigada: 1, oficialConectado: 0, oficialPendente: 0, semPagamento: 1 }, clientes: [] },
  'GET /admin/plataforma/ia': { configurada: true, provedor: 'DEEPSEEK', modelo: 'deepseek-chat', ligadaNosBots: true },
  'GET /admin/assinaturas': [],
  'GET /admin/assinaturas/resumo': { mrr: 0, pagantes: 0, emTeste: 1, atrasadas: 0, suspensas: 0, canceladas: 0, canceladosNoMes: 0, cancelamentoPct: 0, cadastrosNoMes: 1, recebidoNoMes: 0, vencidoTotal: 0, faturasVencidas: 0, cobrancaAutomatica: true, cobrancaAmbiente: 'sandbox' },
};
const BASE_PAGAR = { faturaId: 'x', competencia: '2026-12', valor: 119, vencimento: '2026-12-20T15:00:00Z', pagaEm: null, pixErro: null, boletoErro: null, pix: null, boleto: null, link: 'https://www.asaas.com/i/exemplo' };
const PIX_EX = { copiaECola: '00020101021226820014br.gov.bcb.pix2560pix.asaas.com/qr/cobv/exemplo-0000-1111-2222-333344445555520400005303986540611 9.005802BR5914SELLERGY CLOUD6009Goiania62070503***6304ABCD', qrCode: "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2021%2021%22%20shape-rendering%3D%22crispEdges%22%3E%3Crect%20width%3D%2221%22%20height%3D%2221%22%20fill%3D%22%23fff%22%2F%3E%3Cpath%20fill%3D%22%23000%22%20d%3D%22M0%200h7v7H0zM14%200h7v7h-7zM0%2014h7v7H0zM9%201h1v3H9zM11%203h2v2h-2zM8%208h2v2H8zM11%209h3v1h-3zM15%209h2v3h-2zM9%2012h3v2H9zM18%2013h2v2h-2zM13%2015h3v2h-3zM9%2017h2v3H9zM17%2018h3v2h-3zM3%209h2v2H3z%22%2F%3E%3Cpath%20fill%3D%22%23fff%22%20d%3D%22M1%201h5v5H1zM15%201h5v5h-5zM1%2015h5v5H1z%22%2F%3E%3Cpath%20fill%3D%22%23000%22%20d%3D%22M2%202h3v3H2zM16%202h3v3h-3zM2%2016h3v3H2z%22%2F%3E%3C%2Fsvg%3E", expiraEm: null };
const BOL_EX = { linhaDigitavel: '46191.10009 00000.000000 00000.000000 1 99990000011900', pdf: 'https://www.asaas.com/b/pdf/exemplo' };
const PAGAR_EXEMPLO = {
  pix: { ...BASE_PAGAR, status: 'ABERTA', formas: ['PIX'], pix: PIX_EX },
  boleto: { ...BASE_PAGAR, status: 'VENCIDA', formas: ['BOLETO'], boleto: BOL_EX },
  todas: { ...BASE_PAGAR, status: 'ABERTA', formas: ['PIX', 'BOLETO', 'CREDIT_CARD'], pixErro: 'O Pix ainda não está disponível. Pague por boleto ou cartão.', boleto: BOL_EX },
  paga: { ...BASE_PAGAR, status: 'PAGA', formas: [], link: null, pagaEm: '2026-12-10T15:00:00Z' },
};
// Pacotes: vitrine publica, compra e a tela do dono, com dados de exemplo.
const pac = (id, nome, servico, sessoes, preco, avulso, validadeDias, intervaloMinDias) => ({ id, nome, servico, produtoId: { 1: 's1', 2: 's1', 3: 's2', 4: 's3' }[id] || 'p' + id, sessoes, preco, valorSessao: preco / sessoes, precoAvulso: avulso, economia: avulso * sessoes - preco, descontoPct: Math.round(((avulso * sessoes - preco) / (avulso * sessoes)) * 100), validadeDias, intervaloMinDias, ativo: true, clientesAtivas: id === '1' ? 3 : 0 });
const PACOTES_EX = [pac('1', 'Massagem Relaxante · 4 sessões', 'Massagem Relaxante', 4, 504, 140, 90, 7), pac('2', 'Massagem Relaxante · 10 sessões', 'Massagem Relaxante', 10, 1120, 140, 240, 7), pac('3', 'Limpeza de Pele · 4 sessões', 'Limpeza de Pele Profunda', 4, 540, 150, 180, 21), pac('4', 'Escova Modelada · 8 escovas', 'Escova Modelada', 8, 448, 70, 90, null)];
const srv = (id, nome, preco, min) => ({ id: 's' + id, nome, descricao: null, imagemUrl: null, categoria: null, variacoes: [{ id: 'v' + id, nome: 'Padrão', preco, duracaoMin: min }], profissionais: [{ id: 'e1', nome: 'Ana' }] });
const AGENDA_EX = { negocio: { nome: 'Fashion', logo: null }, aparencia: {}, servicos: [srv('1', 'Massagem Relaxante', 140, 60), srv('2', 'Limpeza de Pele Profunda', 150, 50), srv('3', 'Escova Modelada', 70, 40)], pacotes: PACOTES_EX, pacotePagamento: 'AMBOS' };
const COMPRA_EX = { id: '11111111-1111-1111-1111-111111111111', status: 'PENDENTE', nome: 'Massagem Relaxante · 4 sessões', sessoes: 4, valor: 504, expiraEm: new Date(Date.now() + 23 * 3600e3).toISOString(), qrCode: '00020101021226820014br.gov.bcb.pix2560pix.exemplo.com/qr/cobv/exemplo-0000-1111-2222-3333444455555204000053039865406504.005802BR5907FASHION6007GOIANIA62070503***6304ABCD', qrImagem: null, cartao: { modo: 'link', provedor: 'MERCADO_PAGO' }, validoAte: null, pixFalhou: false };
const cliPac = (id, nome, pacote, total, usadas, dias) => ({ id, modeloId: '1', pacote, servico: 'Massagem Relaxante', cliente: { id: 'l' + id, nome, telefone: '62900000000' }, sessoesTotal: total, sessoesUsadas: usadas, saldo: total - usadas, reservados: 1, valor: 504, parcelas: 1, parcelasPagas: 1, vendaId: null, cobrancaPendente: null, validoAte: new Date(Date.now() + dias * 864e5).toISOString(), status: 'ATIVO', criadoEm: new Date().toISOString(), acabando: total - usadas <= 2 || dias <= 30 });
const DONO_EX = {
  'GET /pacotes/modelos': [...PACOTES_EX, { ...pac('9', 'Drenagem · 5 sessões', 'Drenagem', 5, 400, 95, 120, null), ativo: false }],
  'GET /pacotes/clientes': [cliPac('a', 'Mariana Alves', 'Massagem Relaxante · 4 sessões', 4, 1, 70), cliPac('b', 'Carla Dias', 'Massagem Relaxante · 4 sessões', 4, 3, 40), cliPac('c', 'Paula Reis', 'Massagem Relaxante · 10 sessões', 10, 4, 20)],
  'GET /agenda/config': { pagamentoConfigurado: true, pagamentoExigeCpf: false },
};

const AMANHA = (h) => { const d = new Date(Date.now() + 864e5); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const FOTO_EX = (a, b) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="400" height="500" fill="url(#g)"/><circle cx="290" cy="150" r="90" fill="#fff" opacity=".18"/><circle cx="130" cy="360" r="130" fill="#fff" opacity=".12"/><text x="200" y="262" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#fff" opacity=".85">foto do serviço</text></svg>`);
const LOJA_EX = {
  negocio: { nome: 'Fashion', logo: null, corDestaque: null, temWhatsapp: false }, aparencia: {},
  entrega: { aceitaRetirada: true, aceitaEntrega: false, freteEntrega: null, freteModo: 'FIXO', freteFaixas: [], pedidoMinimo: null, cotaPeloEndereco: false, cidadeLoja: null, freteGratisAcima: null },
  categorias: ['Cabelo'], pagamentoNaHora: false, pedeCpf: false,
  produtos: [
    { id: 'x1', nome: 'Shampoo Hidratante 300ml', descricao: null, categoria: 'Cabelo', criadoEm: new Date().toISOString(), imagemUrl: FOTO_EX('#7c9a92', '#3f5f58'), fotos: [], variacoes: [{ id: 'xv1', nome: 'Shampoo Hidratante 300ml', rotulo: 'Padrão', preco: 59.9, disponivel: true, maximo: 5, imagemUrl: null }] },
    { id: 'x2', nome: 'Máscara Reconstrutora', descricao: null, categoria: 'Cabelo', criadoEm: new Date().toISOString(), imagemUrl: FOTO_EX('#b98b73', '#7a4f3a'), fotos: [], variacoes: [{ id: 'xv2', nome: 'Máscara Reconstrutora', rotulo: 'Padrão', preco: 89.9, disponivel: true, maximo: 5, imagemUrl: null }] },
  ],
  pacotes: PACOTES_EX.map((p, i) => ({ ...p, imagemUrl: i === 3 ? null : FOTO_EX(['#9a7fb0', '#6d8fb3', '#c08a9a'][i % 3], ['#4d3a66', '#2f4f73', '#7a3f52'][i % 3]) })),
};

function contaDeExemplo(req, res) {
  const caminho = req.url.split('?')[0].replace(/^\/prodapi/, '');
  const json = (o, status = 200) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return false; };
  if (caminho === '/publico/agenda/prova-pacotes') return json(AGENDA_EX);
  if (caminho === '/publico/loja/prova-pacotes') return json(LOJA_EX);
  if (caminho === '/publico/agenda/prova-pacotes/dias') return json({ dias: [] });
  if (caminho === '/publico/agenda/prova-pacotes/horarios') return json({ horarios: [10, 11, 14, 15, 16].map((h) => ({ inicio: AMANHA(h), especialistaId: 'e1' })) });
  if (caminho === '/publico/agenda/prova-pacotes/agendamentos') return json({ agendamento: { id: 'a1' }, pacote: null, sinal: null, compraPacote: { ...COMPRA_EX, expiraEm: new Date(Date.now() + 4 * 3600e3).toISOString(), horario: { data: AMANHA(14), servico: 'Massagem Relaxante' } } }, 201);
  if (/^\/publico\/agenda\/prova-pacotes\/pacotes\/\w+\/comprar$/.test(caminho)) return json(COMPRA_EX, 201);
  if (/^\/publico\/agenda\/prova-pacotes\/pacote-compra\//.test(caminho)) return json(COMPRA_EX);
  if (MODO_DONO && caminho === '/autenticacao/perfil') return json({ id: 'u', nome: 'Khauã Felipe', email: 'dono@exemplo.com', perfil: 'CLIENT', clienteId: 'c', deveTrocarSenha: false, foto: null, modulosLiberados: { AGENDA: true, CRM: true, CAIXA: true, CATALOGO: true, FINANCEIRO: true }, segmento: 'SERVICO', branding: { logo: null, nome: 'Fashion' }, csrfToken: 'x' });
  if (MODO_DONO && req.method === 'GET' && !caminho.startsWith('/publico') && !DONO_EX['GET ' + caminho]) return json(/s$|lista|notific|comunic/.test(caminho) ? [] : {});
  if (MODO_DONO && DONO_EX[req.method + ' ' + caminho]) return json(req.method + ' ' + caminho === 'GET /pacotes/clientes' && /encerrados/.test(req.url) ? [] : DONO_EX[req.method + ' ' + caminho]);
  const pd = caminho.match(/^\/publico\/loja\/pedido\/prova-(\w+)(\/pix)?$/);
  if (pd) {
    res.setHeader('Content-Type', 'application/json');
    if (pd[2]) { res.statusCode = 409; res.end(JSON.stringify({ erro: 'O Pix não está disponível agora. Pague com cartão ou tente de novo em alguns minutos.' })); return false; }
    const cartao = { modo: 'link', provedor: 'MERCADO_PAGO' };
    const vazio = { metodo: 'PIX', pixCopiaECola: null, qrCodeImagem: null, link: null, vencimento: null, cartao, podeGerarPix: true };
    const pagamento = { falhou: { ...vazio, forma: 'PIX', pixFalhou: true }, cartao: { ...vazio, forma: 'CARTAO', pixFalhou: false } }[pd[1]];
    res.end(JSON.stringify({ negocio: { nome: 'Fashion', logo: null, slug: 'fashion', whatsappUrl: 'https://wa.me/5500000000000' }, aparencia: {}, pagaNaLoja: true, pagamento,
      pedido: { numero: 14, primeiroNome: 'Ana', itens: [{ nome: 'Blusa de tricô', quantidade: 1, precoUnitario: 129.9, subtotal: 129.9 }], subtotal: 129.9, frete: 0, total: 129.9, entrega: 'RETIRADA', endereco: null, status: 'AGUARDANDO_PAGAMENTO', criadoEm: '2026-12-10T15:18:00Z' } }));
    return false;
  }
  const mp = caminho.match(/^\/conta\/faturas\/(\w+)\/pagamento$/);
  if (mp && PAGAR_EXEMPLO[mp[1]]) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(PAGAR_EXEMPLO[mp[1]])); return false; }
  const admin = ADMIN_EXEMPLO[req.method + ' ' + caminho];
  if (admin) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(admin)); return false; }
  if (/^\/(admin|notificacoes|comunicados|suporte)\b/.test(caminho) && req.method === 'GET') { res.setHeader('Content-Type', 'application/json'); res.end('[]'); return false; }
  const alvo = { '/prodapi/publico/conta/eu': CONTA_EXEMPLO, '/prodapi/publico/conta/resumo': RESUMO_EXEMPLO }[req.url.split('?')[0]];
  if (!alvo || req.method !== 'GET') return undefined;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(alvo));
  return false;
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  envDir: '..',
  define: { 'import.meta.env.VITE_API_URL': JSON.stringify(`http://localhost:${MODO_DONO ? 5198 : 5199}/prodapi`) },
  server: {
    port: 5199,
    proxy: {
      '/prodapi': {
        target: 'https://api.sellergycloud.com',
        bypass: contaDeExemplo,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/prodapi/, ''),
        configure: (proxy) => proxy.on('proxyReq', (req) => { req.removeHeader('origin'); req.removeHeader('referer'); }),
      },
    },
  },
});
