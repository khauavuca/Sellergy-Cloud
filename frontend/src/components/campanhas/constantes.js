import { Cake, Clock, Star, UserX, Users, Contact } from 'lucide-react';

export const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtData = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
export const fmtNum = (n) => Number(n ?? 0).toLocaleString('pt-BR');

export const STATUS_CAMPANHA_VARIANT = {
  RASCUNHO: 'neutral', AGENDADA: 'info', ENVIANDO: 'warning', CONCLUIDA: 'success', ERRO: 'danger',
};
export const STATUS_CAMPANHA_LABEL = {
  RASCUNHO: 'Rascunho', AGENDADA: 'Agendada', ENVIANDO: 'Enviando', CONCLUIDA: 'Concluída', ERRO: 'Erro',
};

/** Rascunho com data marcada aparece como "Agendada". */
export const statusVisivel = (c) => (c?.status === 'RASCUNHO' && c?.agendadoPara ? 'AGENDADA' : c?.status);

export const FORM_CAMPANHA_VAZIO = {
  objetivo: '', nome: '', segmento: 'todos', dias: '60', gastoMinimo: '', mensagem: '', nomeTemplate: '',
  destino: 'LOJA', excluidos: [], imagemUrl: '',
  presenteAtivo: false, presenteTipo: 'DESCONTO', descontoTipo: 'PERCENTUAL', descontoValor: '',
  brindeVariacaoId: '', usosPorCliente: 1, limiteTotal: '', validoAte: '',
  // Campos antigos (campanhas duplicadas de antes do presente).
  botao: '', incluirCupom: false, cupomCodigo: '', cupomTipo: 'PERCENTUAL', cupomValor: '', cupomValidoAte: '', cupomUsoMaximo: '',
  quando: 'agora', agendarData: '', agendarHora: '10:00',
};

// Tamanho máximo do texto (igual ao backend).
export const MAX_MENSAGEM = 1000;

/** Campos que trocam pelos dados de cada cliente (services/campanhaTexto.js). */
export const VARIAVEIS = ['[nome]', '[presente]', '[validade]', '[último serviço]', '[profissional]'];

/** Pra onde o link da mensagem leva. */
export const DESTINOS = [
  { valor: 'LOJA', titulo: 'Loja online', desc: 'Abre sua loja pra comprar' },
  { valor: 'AGENDA', titulo: 'Agenda', desc: 'Abre seu link de agendamento' },
  { valor: 'WHATSAPP', titulo: 'Só responder', desc: 'Sem link: o cliente responde aqui' },
];

/** Compatibilidade com campanhas antigas (botão da mensagem). */
export const BOTOES_MENSAGEM = [
  { valor: 'MARCAR_HORARIO', titulo: 'Marcar horário', desc: 'Abre seu link de agendamento' },
  { valor: 'FALAR', titulo: 'Falar com a gente', desc: 'O cliente responde na conversa' },
];

const MES_ATUAL = new Date().toLocaleDateString('pt-BR', { month: 'long' });

/** 1º passo: cada objetivo pré-preenche o público, o link, o presente e o texto. */
export const OBJETIVOS = [
  {
    valor: 'todos',
    titulo: 'Todos os contatos',
    desc: 'Um recado pra todo mundo',
    preencher: { segmento: 'todos', destino: 'LOJA', presenteAtivo: false },
    texto: 'Oi, [nome]! Chegou novidade por aqui e queríamos te contar primeiro. Dá uma olhada:',
  },
  {
    valor: 'voltar',
    titulo: 'Trazer de volta quem sumiu',
    desc: 'Clientes que não compram há um tempo',
    preencher: { segmento: 'recompra', dias: '60', destino: 'LOJA', presenteAtivo: true, presenteTipo: 'DESCONTO' },
    texto: 'Oi, [nome]! Faz um tempinho que você não aparece e sentimos sua falta. Pra você voltar, separamos [presente].',
  },
  {
    valor: 'aniversario',
    titulo: 'Aniversário com presente',
    desc: `Quem faz aniversário em ${MES_ATUAL}`,
    preencher: { segmento: 'aniversariantes', destino: 'LOJA', presenteAtivo: true, presenteTipo: 'BRINDE' },
    texto: 'Feliz aniversário, [nome]! Pra comemorar com você, separamos um presente: [presente].',
  },
  {
    valor: 'novidade',
    titulo: 'Avisar de novidade',
    desc: 'Produto ou serviço novo pra quem já é cliente',
    preencher: { segmento: 'convertidos', destino: 'LOJA', presenteAtivo: false },
    texto: 'Oi, [nome]! Temos novidade e lembramos de você. Vem conferir:',
  },
  {
    valor: 'horario-vazio',
    titulo: 'Encher horário vazio',
    desc: 'Promoção pra quem já agendou, em dias fracos',
    preencher: { segmento: 'convertidos', destino: 'AGENDA', presenteAtivo: true, presenteTipo: 'DESCONTO' },
    texto: 'Oi, [nome]! Abrimos horários nesta semana e você ganha [presente] pra marcar o seu.',
  },
  {
    valor: 'fieis',
    titulo: 'Premiar clientes fiéis',
    desc: 'Quem já voltou mais de uma vez',
    preencher: { segmento: 'recorrentes', destino: 'LOJA', presenteAtivo: true, presenteTipo: 'BRINDE' },
    texto: 'Oi, [nome]! Você é cliente especial pra gente, e por isso tem presente: [presente].',
  },
  {
    valor: 'zero',
    titulo: 'Começar do zero',
    desc: 'Você escolhe tudo',
    preencher: {},
    texto: '',
  },
];

/** Há quanto tempo sem comprar (grupo "Não compram há um tempo"). */
export const JANELAS = [
  { value: '30', label: 'Há mais de 30 dias' },
  { value: '45', label: 'Há mais de 45 dias' },
  { value: '60', label: 'Há mais de 60 dias' },
  { value: '90', label: 'Há mais de 90 dias' },
];

/** Grupos de contatos. `label` é o que aparece nas listas de escolha. */
export const SEGMENTOS = [
  {
    valor: 'todos',
    label: 'Todos os contatos',
    icon: Contact,
    criterio: 'Todo mundo com WhatsApp',
    aviso: 'Todos os contatos com WhatsApp cadastrado, tenham comprado ou não.',
    soCampanha: true,
  },
  {
    valor: 'convertidos',
    label: 'Clientes que já compraram',
    icon: Users,
    criterio: 'Compraram ou foram atendidos',
    aviso: 'Quem já comprou ou foi atendido pelo menos uma vez.',
  },
  {
    valor: 'recompra',
    label: 'Clientes que não compram há um tempo',
    icon: Clock,
    criterio: 'Última compra antiga',
    aviso: 'Compraram, mas a última compra foi há mais tempo que o escolhido abaixo.',
  },
  {
    valor: 'recorrentes',
    label: 'Clientes que voltaram (2 compras ou mais)',
    icon: Star,
    criterio: '2 compras ou mais',
    aviso: 'Compraram ou agendaram 2 vezes ou mais: bons pra fidelidade e indicação.',
  },
  {
    valor: 'nunca-converteram',
    label: 'Contatos que nunca compraram',
    icon: UserX,
    criterio: 'Entraram há 7 dias ou mais',
    aviso: 'Chegaram há 7 dias ou mais e ainda não compraram nem agendaram.',
  },
  {
    valor: 'aniversariantes',
    label: `Aniversariantes de ${MES_ATUAL}`,
    icon: Cake,
    criterio: `Fazem aniversário em ${MES_ATUAL}`,
    aviso: `Quem tem a data de aniversário cadastrada em ${MES_ATUAL}.`,
    soCampanha: true,
  },
];

/** Texto curto do cupom: "VOLTA10 · 10%" ou "TERCA10 · R$ 10,00". */
export const textoCupom = (cupom) => {
  if (!cupom) return 'Sem cupom';
  const valor = cupom.tipo === 'PERCENTUAL' ? `${Number(cupom.valor)}%` : fmtBRL(cupom.valor);
  return `${cupom.codigo} · ${valor}`;
};

/** "Necessaire grátis" ou "15% de desconto" (igual ao backend). */
export const textoPresente = (p) => {
  if (!p) return 'Sem presente';
  if (p.tipo === 'BRINDE') return `${p.brinde?.nome || 'Brinde'} grátis`;
  const d = p.desconto || {};
  return d.tipo === 'PERCENTUAL' ? `${String(d.valor).replace('.', ',')}% de desconto` : `${fmtBRL(d.valor)} de desconto`;
};

/** "1 vez" / "2 vezes". */
export const textoVezes = (n) => (Number(n) === 1 ? '1 vez' : `${n} vezes`);

/** Contagem de leads de um segmento, usando os endpoints que já existem. */
export const urlSegmento = (seg, dias) =>
  seg === 'recompra' ? `/campanhas/recompra?dias=${encodeURIComponent(dias)}` : `/campanhas/${seg}`;

export const contarResposta = (seg, data) =>
  (seg === 'recompra' ? data?.candidatos?.length : data?.leads?.length) || 0;

/**
 * Prévia do texto com dados de exemplo (o envio usa os de cada cliente).
 * Mesmas trocas de services/campanhaTexto.js no backend.
 */
export const EXEMPLO_PREVIA = { nome: 'Maria', ultimoServico: 'corte', profissional: 'Ana' };
export const montarPrevia = (mensagem, { cupom, link, presente, validade } = {}) => String(mensagem || '')
  .replace(/\[nome\]/gi, EXEMPLO_PREVIA.nome)
  .replace(/\[[uú]ltimo servi[cç]o\]/gi, EXEMPLO_PREVIA.ultimoServico)
  .replace(/\[profissional\]/gi, EXEMPLO_PREVIA.profissional)
  .replace(/\[presente\]/gi, presente || 'um presente')
  .replace(/\[validade\]/gi, validade || '')
  .replace(/\[cupom\]/gi, cupom || '[cupom]')
  .replace(/\[link de agendamento\]/gi, link || '[link de agendamento]');
