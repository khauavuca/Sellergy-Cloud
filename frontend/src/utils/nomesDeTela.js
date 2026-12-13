// Nome amigável de cada tela do sistema do cliente, a partir da rota que o
// rastreio de uso manda (utils/rastreioDeUso.js). Usado no CRM (Saúde das lojas).
const TELAS = {
  '/app/dashboard': 'Início',
  '/app/hoje': 'Hoje',
  '/app/crm': 'Clientes',
  '/app/agenda': 'Agenda',
  '/app/agenda/encaixe': 'Lista de espera',
  '/app/vendas': 'Vendas',
  '/app/pedidos': 'Pedidos',
  '/app/pacotes': 'Pacotes',
  '/app/devolucoes': 'Devoluções',
  '/app/catalogo': 'Serviços',
  '/app/estoque': 'Estoque',
  '/app/estoque/visao-geral': 'Estoque · Visão geral',
  '/app/estoque/produtos': 'Estoque · Produtos',
  '/app/estoque/movimentacoes': 'Estoque · Movimentações',
  '/app/estoque/reposicao': 'Estoque · Reposição',
  '/app/estoque/categorias': 'Estoque · Categorias',
  '/app/estoque/fornecedores': 'Estoque · Fornecedores',
  '/app/estoque/notas': 'Estoque · Entrada de nota',
  '/app/financeiro': 'Financeiro',
  '/app/financeiro/lancamentos': 'Financeiro · Lançamentos',
  '/app/financeiro/caixa': 'Financeiro · Caixa',
  '/app/financeiro/contas-pagar': 'Financeiro · Contas a pagar',
  '/app/financeiro/categorias': 'Financeiro · Categorias',
  '/app/pagamentos': 'Pagamentos',
  '/app/comissoes': 'Comissões',
  '/app/fiscal': 'Fiscal',
  '/app/fiscal/ativar': 'Configurar nota fiscal',
  '/app/relatorios': 'Relatórios',
  '/app/relatorios/visao-executiva': 'Relatórios · Visão executiva',
  '/app/relatorios/mensais': 'Relatórios · Fechamento mensal',
  '/app/relatorios/crm': 'Relatórios · CRM',
  '/app/relatorios/financeiro': 'Relatórios · Financeiro',
  '/app/relatorios/caixa': 'Relatórios · Caixa',
  '/app/relatorios/vendas': 'Relatórios · Vendas',
  '/app/relatorios/estoque': 'Relatórios · Estoque',
  '/app/whatsapp': 'WhatsApp',
  '/app/bots': 'Bots',
  '/app/campanhas': 'Campanhas',
  '/app/plano': 'Meu plano',
  '/app/importar': 'Importar planilha',
  '/app/usuarios': 'Equipe',
  '/app/configuracoes': 'Configurações',
  '/app/configuracoes/perfil': 'Meu perfil',
  '/app/ajuda': 'Ajuda',
};

export function nomeDaTela(rota) {
  if (!rota) return '—';
  if (TELAS[rota]) return TELAS[rota];
  // "/app/vendas/:id/editar" -> "Vendas (detalhe)": acha o trecho conhecido mais longo.
  const partes = rota.split('/');
  for (let i = partes.length - 1; i > 2; i -= 1) {
    const base = partes.slice(0, i).join('/');
    if (TELAS[base]) {
      const resto = partes.slice(i).filter((p) => p !== ':id').join(' ');
      return `${TELAS[base]} (${resto || 'detalhe'})`;
    }
  }
  return rota.replace(/^\/app\//, '').replace(/[-/]/g, ' ') || rota;
}

const VERBO = { GET: 'Carregar', POST: 'Salvar', PUT: 'Alterar', PATCH: 'Alterar', DELETE: 'Excluir' };
const MOTIVO = {
  400: 'dado recusado', 422: 'dado recusado', 403: 'sem permissão', 404: 'não encontrado',
  409: 'conflito com outro registro', 413: 'arquivo grande demais', 429: 'muitas tentativas seguidas',
};

/** "POST /vendas/:id 422" -> { oQue: 'Salvar em vendas', motivo: 'dado recusado', falhaNossa: false } */
export function explicarChamada(chamada) {
  const m = /^(\w+)\s+(\S+)\s+(.+)$/.exec(chamada || '');
  if (!m) return { oQue: chamada || '—', motivo: '', falhaNossa: false };
  const [, metodo, rota, status] = m;
  const onde = rota.split('/').filter((p) => p && p !== ':id').slice(0, 2).join(' › ') || rota;
  const codigo = Number(status);
  const semResposta = status === 'sem resposta';
  return {
    oQue: `${VERBO[metodo] || metodo} em ${onde}`,
    motivo: semResposta ? 'sem conexão ou servidor fora' : codigo >= 500 ? 'falha do sistema' : MOTIVO[codigo] || `código ${status}`,
    falhaNossa: semResposta || codigo >= 500,
  };
}
