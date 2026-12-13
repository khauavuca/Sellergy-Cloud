// Ferramentas que todo bot com IA tem (nao dependem de Bot.acoesPermitidas):
//   calcular_frete   -> mesmo frete da loja online (fixo ou por distancia)
//   chamar_atendente -> pausa o bot na conversa e avisa a equipe (sino)
const prisma = require('../../prisma');
const { cotarFrete } = require('../../pedidos/frete');
const { criarNotificacaoTenant } = require('../../utils/notificacoes');

const chave = 'ATENDIMENTO';

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const calcularFrete = {
  definicao: {
    type: 'function',
    function: {
      name: 'calcular_frete',
      description: 'Calcula o valor da entrega (frete) pro endereco do cliente, com a regra cadastrada pela loja. Use SEMPRE que o cliente quiser entrega e ja tiver mandado o endereco — nunca pergunte o valor do frete pro cliente nem invente. Se faltar CEP ou cidade, peca antes.',
      parameters: {
        type: 'object',
        properties: {
          cep: { type: 'string', description: 'CEP, so numeros (se o cliente mandou)' },
          rua: { type: 'string' },
          numero: { type: 'string', description: 'Numero da casa; vazio se for quadra/lote' },
          bairro: { type: 'string' },
          cidade: { type: 'string' },
          uf: { type: 'string', description: 'Sigla do estado, ex.: GO' },
        },
        required: ['rua', 'cidade'],
      },
    },
  },
  async executar(args, { clienteId }) {
    const config = await prisma.configuracaoCatalogo.findUnique({ where: { clienteId } });
    if (!config?.aceitaEntrega) return { erro: 'A loja nao faz entrega, so retirada. Ofereca a retirada.' };
    if (config.freteModo !== 'DISTANCIA') {
      const valor = Number(config.freteEntrega) || 0;
      return { sucesso: true, valor, texto: valor > 0 ? `Frete fixo: ${brl(valor)}` : 'Entrega gratis' };
    }
    const r = await cotarFrete(config, {
      cep: args.cep, rua: args.rua, numero: args.numero, bairro: args.bairro, cidade: args.cidade, uf: args.uf,
    });
    if (r.erro) return { erro: r.erro, codigo: r.codigo };
    return { sucesso: true, km: r.km, valor: r.valor, texto: `Entrega a ${String(r.km).replace('.', ',')} km: ${r.valor > 0 ? brl(r.valor) : 'gratis'}` };
  },
};

const chamarAtendente = {
  definicao: {
    type: 'function',
    function: {
      name: 'chamar_atendente',
      description: 'Passa a conversa pra uma pessoa da equipe: o bot para de responder aqui e a equipe recebe um alerta. Use quando o cliente pedir pra falar com atendente/humano/pessoa, ou quando voce nao conseguir resolver.',
      parameters: {
        type: 'object',
        properties: { motivo: { type: 'string', description: 'Resumo curto do que o cliente precisa' } },
        required: [],
      },
    },
  },
  async executar(args, { clienteId, conversaId, telefoneCliente }) {
    let nome = telefoneCliente || 'Cliente';
    if (conversaId) {
      const c = await prisma.conversa.update({
        where: { id: conversaId },
        data: { botPausado: true, botPausadoAte: null },
      }).catch(() => null);
      if (c) {
        try {
          const conversas = require('../../conversas/servico');
          await conversas.publicar(clienteId, 'conversa_atualizada', { conversa: conversas.resumoConversa(c) });
        } catch (e) { console.error('[chamar_atendente] tempo real', e?.message); }
        nome = c.nomeContato || nome;
      }
    }
    const motivo = typeof args.motivo === 'string' ? args.motivo.trim().slice(0, 160) : '';
    await criarNotificacaoTenant(prisma, {
      clienteId,
      tipo: 'ATENDENTE_SOLICITADO',
      titulo: `${nome} quer falar com alguém`,
      mensagem: motivo || 'O cliente pediu atendimento humano no WhatsApp. O bot parou de responder nessa conversa.',
      link: conversaId ? `/app/whatsapp?c=${conversaId}` : '/app/whatsapp',
      dados: conversaId ? { conversaId } : null,
    }).catch((e) => console.error('[chamar_atendente] notificacao', e?.message));
    return { sucesso: true, instrucao: 'Avise o cliente, numa frase curta, que uma pessoa da equipe vai continuar o atendimento por aqui. Nao faca mais perguntas.' };
  },
};

module.exports = { chave, ferramentas: [calcularFrete, chamarAtendente] };
