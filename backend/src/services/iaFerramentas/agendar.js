// Ferramenta AGENDAR — a IA marca o horario direto na conversa do WhatsApp:
//   1. listar_servicos: servicos, opcoes (variacoes), preco, duracao e profissionais;
//   2. horarios_livres: horarios livres de um servico num dia;
//   3. marcar_agendamento: grava, depois que o cliente confirmou.
// Mesmas regras do link publico (agenda/agendamentoPublico.js): so marca em
// horario livre de verdade, com lock contra duas pessoas no mesmo horario,
// pacote/sinal do mesmo jeito. O telefone e sempre o do WhatsApp da conversa
// (a IA nao escolhe pra quem marca).

const ap = require('../../agenda/agendamentoPublico');

const chave = 'AGENDAR';
const FUSO = 'America/Sao_Paulo';
const MAX_HORARIOS = 12;

/** "sex., 05/12 às 14:30" no fuso do Brasil. */
function horaLegivel(iso) {
  const d = new Date(iso);
  const dia = d.toLocaleDateString('pt-BR', { timeZone: FUSO, weekday: 'short', day: '2-digit', month: '2-digit' });
  const hora = d.toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });
  return `${dia} às ${hora}`;
}

const reais = (v) => `R$ ${Number(v || 0).toFixed(2).replace('.', ',')}`;

const SEM_AGENDA = { erro: 'A agenda online deste negócio não está disponível. Diga ao cliente que a equipe vai responder para marcar.' };

const listarServicos = {
  definicao: {
    type: 'function',
    function: {
      name: 'listar_servicos',
      description: 'Lista os serviços que podem ser agendados, com as opções (variacaoId), preço, duração e profissionais (especialistaId). Use quando o cliente quiser agendar ou perguntar quais serviços existem.',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  async executar(_a, { clienteId }) {
    const cliente = await ap.negocioPorId(clienteId);
    if (!cliente) return SEM_AGENDA;
    const servicos = await ap.servicosDoNegocio(clienteId);
    if (!servicos.length) return { erro: 'Nenhum serviço disponível para agendar.' };
    return {
      servicos: servicos.map((s) => ({
        servico: s.nome,
        opcoes: s.variacoes.map((v) => ({ variacaoId: v.id, nome: v.nome, preco: reais(v.preco), duracaoMin: v.duracaoMin })),
        profissionais: s.profissionais.map((p) => ({ especialistaId: p.id, nome: p.nome })),
      })),
      dica: `Se o cliente não ligar para o profissional, use especialistaId "${ap.QUALQUER}".`,
    };
  },
};

const horariosLivres = {
  definicao: {
    type: 'function',
    function: {
      name: 'horarios_livres',
      description: 'Horários livres de um serviço num dia. Chame listar_servicos antes para ter o variacaoId.',
      parameters: {
        type: 'object',
        properties: {
          variacaoId: { type: 'string', description: 'variacaoId da opção do serviço (vem de listar_servicos).' },
          especialistaId: { type: 'string', description: `especialistaId do profissional, ou "${ap.QUALQUER}".` },
          data: { type: 'string', description: 'Dia no formato AAAA-MM-DD.' },
        },
        required: ['variacaoId', 'data'],
      },
    },
  },
  async executar({ variacaoId, especialistaId, data }, { clienteId }) {
    const cliente = await ap.negocioPorId(clienteId);
    if (!cliente) return SEM_AGENDA;
    const dia = ap.lerDia(data);
    if (!dia) return { erro: `Dia inválido. Use AAAA-MM-DD, de hoje até ${ap.DIAS_MAX_ANTECEDENCIA} dias.` };
    const combo = await ap.validarCombinacao(clienteId, especialistaId || ap.QUALQUER, variacaoId);
    if (!combo) return { erro: 'Serviço ou profissional inválido. Chame listar_servicos de novo.' };
    const livres = await ap.horariosLivres({ clienteId, combo, dia });
    if (!livres.length) return { horarios: [], aviso: 'Sem horário livre nesse dia. Ofereça outro dia.' };
    return {
      horarios: livres.slice(0, MAX_HORARIOS).map((h) => ({ inicio: h.inicio, quando: horaLegivel(h.inicio) })),
      ...(livres.length > MAX_HORARIOS ? { mais: livres.length - MAX_HORARIOS } : {}),
      dica: 'Mostre o campo "quando" ao cliente; para marcar, mande o "inicio" exatamente como veio.',
    };
  },
};

const marcar = {
  definicao: {
    type: 'function',
    function: {
      name: 'marcar_agendamento',
      description: 'Marca o horário. Só chame DEPOIS que o cliente confirmar serviço, dia, horário e o nome dele.',
      parameters: {
        type: 'object',
        properties: {
          variacaoId: { type: 'string', description: 'variacaoId da opção do serviço.' },
          especialistaId: { type: 'string', description: `especialistaId, ou "${ap.QUALQUER}".` },
          inicio: { type: 'string', description: 'O "inicio" exato que veio de horarios_livres.' },
          nome: { type: 'string', description: 'Nome do cliente.' },
        },
        required: ['variacaoId', 'inicio', 'nome'],
      },
    },
  },
  async executar({ variacaoId, especialistaId, inicio, nome }, { clienteId, telefoneCliente }) {
    const cliente = await ap.negocioPorId(clienteId);
    if (!cliente) return SEM_AGENDA;
    if (!telefoneCliente) return { erro: 'Não foi possível identificar o WhatsApp do cliente.' };
    try {
      const r = await ap.criarAgendamento({
        cliente, variacaoId, especialistaId: especialistaId || ap.QUALQUER, inicio, nome, telefone: String(telefoneCliente), origem: 'AI',
      });
      return {
        sucesso: true,
        servico: r.agendamento.servico,
        quando: horaLegivel(r.agendamento.data),
        preco: reais(r.agendamento.preco),
        ...(r.pacote ? { pacote: `Usou o pacote ${r.pacote.nome} (restam ${r.pacote.restantes}).` } : {}),
        ...(r.sinal ? { sinal: { valor: reais(r.sinal.valor), pixCopiaECola: r.sinal.qrCode || null, aviso: 'O horário só fica garantido depois do Pix do sinal.' } } : {}),
        lembrete: 'O cliente recebe lembrete no WhatsApp antes do horário.',
      };
    } catch (e) {
      if (e?.codigo === 'HORARIO_OCUPADO') return { erro: 'Esse horário acabou de ser ocupado. Busque os horários livres de novo e ofereça outro.' };
      if (e?.status === 422) return { erro: `${e.message} (${(e.campos || []).join(', ')})` };
      throw e;
    }
  },
};

module.exports = { chave, ferramentas: [listarServicos, horariosLivres, marcar], horaLegivel };
