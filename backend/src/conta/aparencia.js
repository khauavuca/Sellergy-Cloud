// Aparencia dos links publicos (loja online e agenda), cada um com a sua.
// Tudo opcional: o que nao vier usa o padrao. normalizarAparencia e PURA.
const { validarImagem } = require('../seguranca/validarConta');

const TIPOS = ['loja', 'agenda'];
const HEX = /^#[0-9a-f]{6}$/i;
const opcao = (v, lista, padrao) => (lista.includes(v) ? v : padrao);
const texto = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const textoLongo = (v, max) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '');

const semAssinatura = (u) => (typeof u === 'string' && u.startsWith('http') ? u.split('?')[0] : u);

const FONTES_OK = ['padrao', 'elegante', 'moderna', 'arredondada', 'classica', 'manuscrita', 'luxo'];

/** { 'Nome da categoria': url } — ate 30 banners, so imagem valida. */
function bannersLimpos(b, campos) {
  const saida = {};
  if (!b || typeof b !== 'object' || Array.isArray(b)) return saida;
  for (const [cat, url] of Object.entries(b).slice(0, 30)) {
    const nome = texto(cat, 60);
    if (!nome || !url) continue;
    const v = validarImagem(semAssinatura(url));
    if (v.erro) { campos.push('banners'); continue; }
    saida[nome] = v.valor;
  }
  return saida;
}

const PADRAO = {
  tema: 'claro',
  corPrincipal: null,
  corFundo: null,
  fonte: 'padrao',
  cantos: 'suaves',
  // Capa de abertura: foto em pe, tela cheia ao abrir (loja e agenda).
  capa: null,
  // Banner da unidade: faixa larga no topo da pagina (alturaCapa = altura dele).
  banner: null,
  alturaCapa: 'media',
  textoEntrar: '',
  titulo: '',
  apresentacao: '',
  instagram: '',
  // Texto do link do Instagram na loja (o link usa o perfil acima).
  instagramNome: '',
  endereco: '',
  aviso: '',
  corAviso: 'destaque',
  textoBotao: '',
  mensagemFinal: '',
  // Pedir login/cadastro ao entrar (antes da vitrine ou dos horarios).
  exigirConta: false,
  // so loja
  layout: 'grade3',
  fotos: 'quadrada',
  ordem: 'nome',
  destaques: [],
  mostrarCategoria: true,
  fonteNome: 'padrao',
  banners: {},
  // so agenda
  mostrarDuracao: true,
};

/**
 * Limpa o que veio do painel. Devolve { dados } ou { erro, campos }.
 * @param {'loja'|'agenda'} tipo
 */
function normalizarAparencia(tipo, e = {}) {
  if (!e || typeof e !== 'object') e = {};
  const campos = [];
  const cor = (v, campo) => {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'string' && HEX.test(v)) return v.toLowerCase();
    campos.push(campo);
    return null;
  };
  const capa = validarImagem(semAssinatura(e.capa));
  if (capa.erro) campos.push('capa');
  // Agenda antiga: a mesma imagem era capa e faixa do topo. Sem banner salvo,
  // a capa continua aparecendo como banner ate o dono trocar.
  const bannerBruto = e.banner === undefined && tipo === 'agenda' && !capa.erro ? capa.valor : e.banner;
  const banner = validarImagem(semAssinatura(bannerBruto));
  if (banner.erro) campos.push('banner');
  // Aceita @perfil, perfil ou o link inteiro (https://www.instagram.com/perfil/?igsh=...).
  const insta = texto(e.instagram, 200).replace(/^@+/, '').replace(/^(https?:\/\/)?(www\.|m\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '');
  if (insta && !/^[a-z0-9._]{1,30}$/i.test(insta)) campos.push('instagram');

  const dados = {
    tema: opcao(e.tema, ['claro', 'escuro'], PADRAO.tema),
    corPrincipal: cor(e.corPrincipal, 'corPrincipal'),
    corFundo: cor(e.corFundo, 'corFundo'),
    fonte: opcao(e.fonte, FONTES_OK, PADRAO.fonte),
    cantos: opcao(e.cantos, ['retos', 'suaves', 'redondos'], PADRAO.cantos),
    capa: capa.erro ? null : capa.valor,
    banner: banner.erro ? null : banner.valor,
    alturaCapa: opcao(e.alturaCapa, ['baixa', 'media', 'alta'], PADRAO.alturaCapa),
    titulo: texto(e.titulo, 60),
    apresentacao: textoLongo(e.apresentacao, 280),
    instagram: insta,
    instagramNome: insta ? texto(e.instagramNome, 40) : '',
    endereco: texto(e.endereco, 120),
    aviso: texto(e.aviso, 140),
    corAviso: opcao(e.corAviso, ['destaque', 'alerta', 'neutro'], PADRAO.corAviso),
    textoBotao: texto(e.textoBotao, 30),
    // Botao da capa de abertura (loja e agenda).
    textoEntrar: texto(e.textoEntrar, 24),
    mensagemFinal: textoLongo(e.mensagemFinal, 280),
    // Vale pra loja e pra agenda: pedir a conta logo na entrada.
    exigirConta: e.exigirConta === true,
    // Loja: banner por categoria de produto. Agenda: por categoria de servico.
    banners: bannersLimpos(e.banners, campos),
  };
  if (tipo === 'loja') {
    Object.assign(dados, {
      layout: opcao(e.layout, ['grade2', 'grade3', 'grade4', 'lista'], PADRAO.layout),
      fotos: opcao(e.fotos, ['quadrada', 'retrato', 'paisagem'], PADRAO.fotos),
      ordem: opcao(e.ordem, ['nome', 'menorPreco', 'maiorPreco', 'recentes'], PADRAO.ordem),
      destaques: Array.isArray(e.destaques) ? [...new Set(e.destaques.filter((x) => typeof x === 'string' && x.length <= 64))].slice(0, 12) : [],
      mostrarCategoria: e.mostrarCategoria !== false,
      fonteNome: opcao(e.fonteNome, FONTES_OK, PADRAO.fonteNome),
    });
  } else {
    dados.mostrarDuracao = e.mostrarDuracao !== false;
  }
  if (campos.length) return { erro: 'Confira os campos destacados.', campos };
  return { dados };
}

/** O que vai pra pagina publica: salvo por cima do padrao. */
function aparenciaPublica(tipo, salvo) {
  const r = normalizarAparencia(tipo, salvo || {});
  return r.dados || normalizarAparencia(tipo, {}).dados;
}

module.exports = { TIPOS, PADRAO, normalizarAparencia, aparenciaPublica };
