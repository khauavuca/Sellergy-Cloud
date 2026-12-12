// =====================================================================
// Helper de criação de notificações com checagem de opt-in
// =====================================================================
// Centraliza a regra: antes de gravar, verifica `PreferenciaNotificacao`
// do usuário (se houver `usuarioId`). Sem preferência cadastrada =
// considera ativo (default opt-in). Se inativa, pula sem erro.
//
// Quando `usuarioId` for null, a notificação vai pro tenant inteiro
// (todos os usuários do `clienteId`) — opt-in não se aplica nesse caso
// porque é avisamento amplo. Usuários podem filtrar no front se quiserem.
//
// Uso:
//   const { criarNotificacao } = require('../utils/notificacoes');
//   await criarNotificacao(prisma, {
//     clienteId: '...',
//     usuarioId: '...',           // opcional
//     tipo: 'LEMBRETE_FECHAMENTO_MES',
//     titulo: 'Hora de lançar suas despesas',
//     mensagem: 'O mês fecha em 2 dias. Garanta que tudo está lançado.',
//     link: '/app/financeiro/lancamentos',
//     dados: { diasRestantes: 2 },
//   });

const TIPOS_VALIDOS = new Set([
  'LEMBRETE_FECHAMENTO_MES',
  'RELATORIO_MENSAL_PRONTO',
  'CAIXA_AUTO_FECHADO',
  'CAIXA_DIVERGENCIA',
  'CONTA_PAGAR_VENCENDO',
  'DEVOLUCAO_PROXIMA',
  'GENERICA',
  'ATENDENTE_SOLICITADO',
]);

// Cria uma notificação se o usuário não tiver desativado o tipo.
// `client` pode ser `prisma` global ou uma transação `tx`.
async function criarNotificacao(client, {
  clienteId,
  usuarioId = null,
  tipo,
  titulo,
  mensagem,
  link = null,
  dados = null,
}) {
  if (!clienteId) throw new Error('criarNotificacao: clienteId obrigatório.');
  if (!TIPOS_VALIDOS.has(tipo)) throw new Error(`criarNotificacao: tipo inválido (${tipo}).`);
  if (!titulo || !mensagem) throw new Error('criarNotificacao: título e mensagem obrigatórios.');

  // Quando direcionada a usuário, respeita opt-out.
  if (usuarioId) {
    const pref = await client.preferenciaNotificacao.findUnique({
      where: { usuarioId_tipo: { usuarioId, tipo } },
      select: { ativa: true },
    });
    if (pref && pref.ativa === false) {
      return null; // usuário desativou esse tipo — não cria
    }
  }

  return client.notificacao.create({
    data: { clienteId, usuarioId, tipo, titulo, mensagem, link, dados },
  });
}

// Cria a mesma notificação pra TODOS os usuários ativos de um tenant.
// Respeita opt-out individual de cada um. Útil pra "Relatório mensal pronto".
async function criarNotificacaoTenant(client, { clienteId, ...payload }) {
  const usuarios = await client.usuario.findMany({
    where: { clienteId },
    select: { id: true },
  });
  const criadas = [];
  for (const u of usuarios) {
    const n = await criarNotificacao(client, { ...payload, clienteId, usuarioId: u.id });
    if (n) criadas.push(n);
  }
  return criadas;
}

// ---------------------------------------------------------------------
// Quem ve os avisos da equipe toda (usuarioId null)
// ---------------------------------------------------------------------
// Dono e administrador veem tudo. Colaborador (VENDEDOR) so ve aviso de um
// modulo que ele pode visualizar: quem so cuida da agenda nao recebe aviso
// de caixa, conta a pagar ou relatorio.
const MODULO_POR_TIPO = Object.freeze({
  LEMBRETE_FECHAMENTO_MES: 'FINANCEIRO',
  CAIXA_AUTO_FECHADO: 'FINANCEIRO',
  CAIXA_DIVERGENCIA: 'FINANCEIRO',
  CONTA_PAGAR_VENCENDO: 'FINANCEIRO',
  RELATORIO_MENSAL_PRONTO: 'RELATORIOS',
  DEVOLUCAO_PROXIMA: 'VENDAS',
  ATENDENTE_SOLICITADO: 'CRM',
});
// Aviso generico: o modulo sai da tela que ele abre. Fora da lista = so dono/administrador.
const MODULO_POR_LINK = Object.freeze([
  ['/app/agenda', 'AGENDA'], ['/app/pacotes', 'AGENDA'],
  ['/app/bots', 'BOTS'],
  ['/app/campanhas', 'CRM'], ['/app/conversas', 'CRM'],
  ['/app/vendas', 'VENDAS'], ['/app/pedidos', 'VENDAS'], ['/app/devolucoes', 'VENDAS'],
  ['/app/financeiro', 'FINANCEIRO'], ['/app/pagamentos', 'FINANCEIRO'], ['/app/recebimentos', 'FINANCEIRO'],
]);

/**
 * Filtro Prisma dos avisos da equipe que esse usuario pode ver.
 * `{}` = todos; `null` = nenhum. PURA.
 */
function filtroAvisosDaEquipe(usuario) {
  if (!usuario) return null;
  if (usuario.perfil === 'CLIENT' || usuario.perfil === 'ADMINISTRADOR') return {};
  const pode = (modulo) => usuario.permissoes?.[modulo]?.visualizar === true;
  const tipos = Object.entries(MODULO_POR_TIPO).filter(([, m]) => pode(m)).map(([t]) => t);
  const prefixos = MODULO_POR_LINK.filter(([, m]) => pode(m)).map(([p]) => p);
  const ou = [];
  if (tipos.length) ou.push({ tipo: { in: tipos } });
  for (const p of prefixos) ou.push({ tipo: 'GENERICA', link: { startsWith: p } });
  return ou.length ? { OR: ou } : null;
}

module.exports = { criarNotificacao, criarNotificacaoTenant, TIPOS_VALIDOS, filtroAvisosDaEquipe };
