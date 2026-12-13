// Links publicos do negocio (site): agendamento e catalogo/loja online.
// Mesmas regras dos atalhos da conversa (routes/conversas.routes.js /atalhos):
// so devolve o link quando o modulo/recurso esta liberado e a pagina existe.

const prisma = require('../prisma');
const { temRecurso } = require('../planos/recursos');

function urlBase(env = process.env) {
  return (env.APP_URL_PUBLICA || env.VITE_URL_PUBLICA || '').replace(/\/$/, '');
}

/** Regra pura: links a partir do cliente ja carregado. */
function montarLinks(cliente, base) {
  if (!cliente?.slugPublico || !base) return { agendamento: null, catalogo: null };
  const agenda = cliente.modulosLiberados?.AGENDA === true && temRecurso(cliente, 'linkAgendamento');
  const cat = cliente.configuracaoCatalogo;
  const loja = cliente.modulosLiberados?.VENDAS === true && temRecurso(cliente, 'catalogoOnline')
    && cat?.online && (cat.aceitaRetirada || cat.aceitaEntrega);
  return {
    agendamento: agenda ? `${base}/agendar/${cliente.slugPublico}` : null,
    catalogo: loja ? `${base}/loja/${cliente.slugPublico}` : null,
  };
}

async function linksPublicos(clienteId) {
  const cliente = await prisma.cliente.findUnique({
    where: { id: clienteId },
    select: {
      slugPublico: true, modulosLiberados: true, plano: true, statusAssinatura: true, trialAte: true,
      configuracaoCatalogo: { select: { online: true, aceitaRetirada: true, aceitaEntrega: true } },
    },
  });
  return montarLinks(cliente, urlBase());
}

/** Texto de sistema que diz a IA quais links reais mandar. */
function instrucaoLinks(links) {
  const linhas = [];
  if (links.catalogo) linhas.push(`- Catálogo / loja online (produtos, preços, fazer pedido): ${links.catalogo}`);
  if (links.agendamento) linhas.push(`- Agendamento online (escolher serviço, dia e horário): ${links.agendamento}`);
  if (linhas.length === 0) return null;
  return [
    'LINKS OFICIAIS DO NEGÓCIO — quando o cliente pedir catálogo, produtos, preços, horários ou agendar, mande o link certo abaixo na própria resposta, sem enrolar e sem perguntar antes:',
    ...linhas,
    'Use exatamente esses endereços. Nunca invente link nem escreva texto entre colchetes como [LINK].',
  ].join('\n');
}

module.exports = { linksPublicos, montarLinks, instrucaoLinks, urlBase };
