// Lojas modelo para apresentacao a clientes (uma loja e uma clinica).
// Roda DENTRO do container do backend:
//   MODELO=loja|clinica MODO=simular|gravar SENHAS='{"dono":"..","gerente":"..","equipe":".."}' node -
//   simular -> mostra o que seria criado (nao grava nada, nao copia foto)
//   gravar  -> cria a conta, usuarios, catalogo (com as fotos copiadas da
//              conta Fashion) e 5 meses de historia
// Ninguem aqui tem telefone: o bot nao tem pra quem mandar lembrete.
// Este arquivo e montado por montar.js (cabecalho.js + o gerador de
// dados-demo-fashion/gerar.js adaptado). Nao editar o criar.js na mao.
const prisma = require('./src/prisma');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const MODO = process.env.MODO || 'simular';
const FASHION = 'ce6dc088-3e72-4cdc-8bc4-7eb2fc85b20f';

const TUDO = { criar: true, editar: true, excluir: true, visualizar: true };
const VER = { criar: false, editar: false, excluir: false, visualizar: true };
const VER_E_CRIAR = { criar: true, editar: true, excluir: false, visualizar: true };
const PERM_GERENTE = { CRM: TUDO, AGENDA: { ...TUDO, escopo: 'TODAS' }, VENDAS: TUDO, ALERTAS: TUDO, ESTOQUE: TUDO, CATALOGO: TUDO, FINANCEIRO: TUDO, RELATORIOS: TUDO };

const MODELOS = {
  loja: {
    pre: 'de400000',
    nome: 'Boutique Aurora',
    segmento: 'PRODUTO',
    dono: ['Marina Duarte', 'loja.modelo@sellergycloud.com'],
    gerente: ['Rafael Nogueira', 'gerente.loja@sellergycloud.com'],
    equipe: ['Bianca Teles', 'vendas.loja@sellergycloud.com', 'VENDEDOR', { CRM: VER_E_CRIAR, VENDAS: VER_E_CRIAR, ESTOQUE: VER, CATALOGO: VER }],
    categorias: ['Roupas', 'Acessórios', 'Joias', 'Calçados', 'Moda Praia', 'Beleza'],
    // [nome na Fashion]: copia nome, descricao, preco, variacoes, estoque e foto.
    produtos: ['Vestido Longo Vermelho', 'Jaqueta Bomber Caramelo', 'Camiseta Estampada', 'Camiseta Básica Algodão', 'Biquíni Asa-Delta', 'Scarpin Floral',
      'Bolsa de Mão Vermelha', 'Pulseira Dourada Trançada', 'Colar de Pérolas Clássico', 'Colar Dourado com Pingente', 'Brinco de Cristal Azul', 'Kit Pincéis de Maquiagem',
      'Vestido de Festa Longo (aluguel)', 'Vestido Midi de Paetê (aluguel)'],
    extras: [],
    profissionais: [],
    taxaProdutos: 7, taxaServicos: 0, taxaAluguel: 0.36, clientes: 170,
    aviso: 'Frete grátis a partir de R$ 200,00',
    apresentacao: 'Moda feminina, acessórios e aluguel de vestidos de festa. Compre pelo site e retire na loja ou receba em casa.',
    aparencia: 'loja',
  },
  clinica: {
    pre: 'de500000',
    nome: 'Espaço Vitalle Estética',
    segmento: 'HIBRIDO',
    dono: ['Helena Prado', 'clinica.modelo@sellergycloud.com'],
    gerente: ['Rodrigo Sales', 'gerente.clinica@sellergycloud.com'],
    equipe: ['Paula Reis', 'recepcao.clinica@sellergycloud.com', 'VENDEDOR', { CRM: VER_E_CRIAR, AGENDA: { ...TUDO, escopo: 'TODAS' }, VENDAS: VER_E_CRIAR, CATALOGO: VER }],
    categorias: ['Cabelo', 'Unhas', 'Estética Facial', 'Estética Corporal', 'Massagem', 'Maquiagem', 'Beleza'],
    produtos: ['Corte Feminino', 'Escova Modelada', 'Manicure com Esmaltação', 'Esmaltação em Gel', 'Unhas Decoradas', 'Limpeza de Pele Profunda',
      'Máscara Hidratante Facial', 'Massagem Relaxante', 'Massagem com Pedras Quentes', 'Maquiagem para Eventos', 'Kit Pincéis de Maquiagem'],
    // Servicos de clinica que a Fashion nao tem: [nome, categoria, preco, minutos, descricao, foto emprestada de]
    extras: [
      ['Drenagem Linfática', 'Estética Corporal', 130, 60, 'Massagem suave que reduz o inchaço e a retenção de líquidos. Indicada no pós-operatório e para quem passa o dia em pé.', 'Massagem Relaxante'],
      ['Massagem Modeladora', 'Estética Corporal', 150, 60, 'Movimentos firmes e ritmados que ativam a circulação e ajudam a definir o contorno do corpo.', 'Massagem com Pedras Quentes'],
      ['Peeling de Diamante', 'Estética Facial', 170, 50, 'Esfoliação com ponteira de diamante que renova a pele, suaviza manchas e fecha os poros.', 'Limpeza de Pele Profunda'],
      ['Revitalização Facial', 'Estética Facial', 190, 60, 'Protocolo com vitamina C e máscara calmante. Devolve o viço e uniformiza o tom da pele.', 'Máscara Hidratante Facial'],
      ['Design de Sobrancelhas', 'Maquiagem', 45, 30, 'Medição do rosto, desenho e retirada dos pelos com pinça. Realça o olhar sem perder o natural.', 'Maquiagem para Eventos'],
      ['Hidratação Capilar', 'Cabelo', 85, 45, 'Tratamento com máscara nutritiva e touca térmica. Brilho e maciez já na primeira sessão.', 'Escova Modelada'],
      ['Pedicure Completa', 'Unhas', 45, 50, 'Escalda-pés, cutilagem, lixamento e esmaltação. Os pés saem lisos e hidratados.', 'Manicure com Esmaltação'],
    ],
    // [nome, categorias que atende, % de comissao sobre servico] — a dona atende por padrao.
    profissionais: [['Helena Prado', ['Estética Facial'], 0], ['Ana Beatriz', ['Cabelo', 'Maquiagem'], 40], ['Carla Mendes', ['Unhas'], 35], ['Juliana Rocha', ['Massagem', 'Estética Corporal'], 40]],
    taxaProdutos: 0.6, taxaServicos: 10, taxaAluguel: 0, clientes: 150,
    aviso: 'Agende pelo WhatsApp ou pelo link e ganhe 10% na primeira visita',
    apresentacao: 'Estética facial e corporal, massagem, cabelo e unhas num só lugar. Escolha o serviço, o profissional e o horário.',
    aparencia: 'agenda',
  },
  saude: {
    pre: 'de600000',
    nome: 'Clínica Bem Viver',
    segmento: 'HIBRIDO',
    dono: ['Dra. Camila Azevedo', 'clinica.saude@sellergycloud.com'],
    gerente: ['Thiago Barros', 'gerente.saude@sellergycloud.com'],
    equipe: ['Larissa Pinto', 'recepcao.saude@sellergycloud.com', 'VENDEDOR', { CRM: VER_E_CRIAR, AGENDA: { ...TUDO, escopo: 'TODAS' }, VENDAS: VER_E_CRIAR, CATALOGO: VER, ESTOQUE: VER }],
    categorias: ['Consultas', 'Fisioterapia', 'Odontologia', 'Nutrição', 'Psicologia', 'Exames', 'Farmácia e Bem-estar'],
    catsProduto: ['Farmácia e Bem-estar'],
    produtos: [], extras: [],
    // [nome, categoria, tipo, preco, minutos, descricao, figura]
    proprios: [
      ['Consulta Clínico Geral', 'Consultas', 'SERVICO', 180, 30, 'Avaliação completa com médico clínico: histórico, exame físico e pedido de exames quando necessário.', '🩺'],
      ['Consulta Dermatológica', 'Consultas', 'SERVICO', 250, 30, 'Avaliação da pele, cabelo e unhas. Inclui mapeamento de pintas e orientação de cuidados diários.', '🧴'],
      ['Retorno de Consulta', 'Consultas', 'SERVICO', 90, 20, 'Reavaliação em até 30 dias, com leitura dos exames e ajuste do tratamento.', '📋'],
      ['Sessão de Fisioterapia', 'Fisioterapia', 'SERVICO', 120, 50, 'Atendimento individual para dor, pós-operatório e reabilitação de lesões.', '🦵'],
      ['Pilates Clínico', 'Fisioterapia', 'SERVICO', 95, 50, 'Aula individual com fisioterapeuta. Fortalece o corpo e corrige a postura.', '🧘'],
      ['Acupuntura', 'Fisioterapia', 'SERVICO', 140, 45, 'Sessão para alívio de dor, tensão e ansiedade, com agulhas descartáveis.', '🌿'],
      ['Avaliação Odontológica', 'Odontologia', 'SERVICO', 80, 30, 'Exame completo da boca com plano de tratamento e orçamento.', '🪥'],
      ['Limpeza Dental', 'Odontologia', 'SERVICO', 160, 40, 'Remoção de tártaro e placa, polimento e aplicação de flúor.', '🦷'],
      ['Clareamento Dental', 'Odontologia', 'SERVICO', 480, 60, 'Clareamento em consultório com gel de alta concentração. Resultado já na primeira sessão.', '✨'],
      ['Consulta com Nutricionista', 'Nutrição', 'SERVICO', 170, 45, 'Avaliação alimentar e plano de refeições feito para a sua rotina e o seu objetivo.', '🥗'],
      ['Bioimpedância', 'Nutrição', 'SERVICO', 70, 20, 'Exame rápido que mede gordura, massa magra e água do corpo.', '⚖️'],
      ['Sessão de Psicoterapia', 'Psicologia', 'SERVICO', 160, 50, 'Atendimento individual com psicóloga, em ambiente reservado.', '🧠'],
      ['Eletrocardiograma', 'Exames', 'SERVICO', 110, 20, 'Exame do coração com laudo no mesmo dia.', '❤️'],
      ['Coleta de Exames Laboratoriais', 'Exames', 'SERVICO', 60, 15, 'Coleta de sangue na clínica, com resultado enviado em até 2 dias úteis.', '🧪'],
      ['Protetor Solar FPS 60', 'Farmácia e Bem-estar', 'FISICO', 79.9, 0, 'Toque seco, sem perfume. Indicado pela dermatologia para uso diário.', '☀️'],
      ['Vitamina D 2000 UI', 'Farmácia e Bem-estar', 'FISICO', 49.9, 0, 'Frasco com 60 cápsulas.', '💊'],
      ['Kit Higiene Bucal', 'Farmácia e Bem-estar', 'FISICO', 34.9, 0, 'Escova macia, fio dental e creme dental com flúor.', '🪥'],
      ['Faixa Elástica para Exercícios', 'Farmácia e Bem-estar', 'FISICO', 39.9, 0, 'Resistência média, para os exercícios passados na fisioterapia.', '🎗️'],
      ['Whey Protein 900 g', 'Farmácia e Bem-estar', 'FISICO', 149.9, 0, 'Proteína concentrada sabor baunilha.', '🥤'],
      ['Creme Hidratante Corporal', 'Farmácia e Bem-estar', 'FISICO', 59.9, 0, 'Hidratação de 24 horas para pele seca e sensível.', '🧴'],
    ],
    profissionais: [['Dra. Camila Azevedo', ['Consultas', 'Exames'], 0], ['Dr. Rafael Moura', ['Odontologia'], 40], ['Fernanda Lopes', ['Fisioterapia'], 40], ['Beatriz Nunes', ['Nutrição', 'Psicologia'], 40]],
    taxaProdutos: 1.6, taxaServicos: 9, taxaAluguel: 0, clientes: 160,
    aviso: 'Atendimento com hora marcada, de segunda a sábado',
    apresentacao: 'Consultas, fisioterapia, odontologia, nutrição e psicologia no mesmo endereço. Escolha o atendimento, o profissional e o horário.',
    aparencia: 'ambas',
    cores: { principal: '#0f766e', fundo: '#f0fdfa', claro: '#99f6e4' },
  },
  servicos: {
    pre: 'de700000',
    nome: 'TecFix Assistência Técnica',
    segmento: 'HIBRIDO',
    dono: ['Lucas Ferraz', 'servicos.modelo@sellergycloud.com'],
    gerente: ['Patrícia Gomes', 'gerente.servicos@sellergycloud.com'],
    equipe: ['Diego Martins', 'atendimento.servicos@sellergycloud.com', 'VENDEDOR', { CRM: VER_E_CRIAR, AGENDA: { ...TUDO, escopo: 'TODAS' }, VENDAS: VER_E_CRIAR, CATALOGO: VER, ESTOQUE: VER }],
    categorias: ['Celulares', 'Computadores', 'Instalações', 'Manutenção', 'Acessórios', 'Peças'],
    catsProduto: ['Acessórios', 'Peças'],
    produtos: [], extras: [],
    proprios: [
      ['Troca de Tela', 'Celulares', 'SERVICO', 280, 60, 'Troca da tela trincada ou sem toque, com peça de qualidade e garantia de 90 dias.', '📱'],
      ['Troca de Bateria', 'Celulares', 'SERVICO', 150, 40, 'Bateria nova para o celular voltar a durar o dia inteiro. Garantia de 90 dias.', '🔋'],
      ['Limpeza e Higienização de Celular', 'Celulares', 'SERVICO', 60, 30, 'Limpeza de conectores, alto-falantes e microfone. Resolve som baixo e falha ao carregar.', '🧽'],
      ['Formatação com Backup', 'Computadores', 'SERVICO', 140, 120, 'Cópia dos arquivos, instalação do sistema e dos programas do dia a dia.', '💻'],
      ['Limpeza Interna de Notebook', 'Computadores', 'SERVICO', 120, 60, 'Desmontagem, remoção de poeira e troca da pasta térmica. Acaba com o superaquecimento.', '🧹'],
      ['Upgrade de Memória e SSD', 'Computadores', 'SERVICO', 100, 45, 'Instalação de memória ou SSD com migração do sistema. Peça à parte.', '⚡'],
      ['Instalação de Roteador e Wi-Fi', 'Instalações', 'SERVICO', 130, 60, 'Configuração da rede, da senha e do melhor ponto para o sinal chegar na casa toda.', '📶'],
      ['Instalação de TV e Suporte', 'Instalações', 'SERVICO', 150, 60, 'Fixação do suporte na parede, organização dos cabos e configuração dos canais.', '📺'],
      ['Configuração de Impressora', 'Instalações', 'SERVICO', 80, 30, 'Instalação da impressora no computador e no celular, com teste de impressão.', '🖨️'],
      ['Diagnóstico Técnico', 'Manutenção', 'SERVICO', 50, 30, 'Avaliação do aparelho com orçamento. O valor é abatido se o conserto for aprovado.', '🔍'],
      ['Visita Técnica', 'Manutenção', 'SERVICO', 120, 60, 'Atendimento na sua casa ou empresa, com hora marcada.', '🧰'],
      ['Recuperação de Dados', 'Manutenção', 'SERVICO', 220, 90, 'Recuperação de fotos e arquivos de HD, SSD, pen drive e cartão de memória.', '💾'],
      ['Película de Vidro', 'Acessórios', 'FISICO', 29.9, 0, 'Película 9H aplicada na hora.', '🛡️'],
      ['Capinha Anti-impacto', 'Acessórios', 'FISICO', 49.9, 0, 'Bordas reforçadas e proteção da câmera.', '📲'],
      ['Carregador Turbo 20 W', 'Acessórios', 'FISICO', 69.9, 0, 'Carregamento rápido, com proteção contra sobrecarga.', '🔌'],
      ['Cabo USB-C 1 m', 'Acessórios', 'FISICO', 34.9, 0, 'Cabo reforçado em nylon.', '🔗'],
      ['Fone Bluetooth', 'Acessórios', 'FISICO', 129.9, 0, 'Sem fio, com estojo carregador e microfone.', '🎧'],
      ['Mouse Sem Fio', 'Acessórios', 'FISICO', 59.9, 0, 'Clique silencioso e pilha que dura meses.', '🖱️'],
      ['Power Bank 10.000 mAh', 'Acessórios', 'FISICO', 119.9, 0, 'Carrega o celular até duas vezes. Duas saídas USB.', '🔋'],
      ['SSD 480 GB', 'Peças', 'FISICO', 289.9, 0, 'Deixa o computador até 10 vezes mais rápido para ligar.', '💽'],
      ['Memória RAM 8 GB', 'Peças', 'FISICO', 189.9, 0, 'DDR4 para notebook e computador de mesa.', '🧩'],
    ],
    profissionais: [['Lucas Ferraz', ['Manutenção'], 0], ['Bruno Carvalho', ['Celulares'], 35], ['André Lima', ['Computadores'], 35], ['Vinícius Souza', ['Instalações'], 35]],
    taxaProdutos: 3, taxaServicos: 8, taxaAluguel: 0, clientes: 160,
    aviso: 'Orçamento sem compromisso e garantia de 90 dias em todo conserto',
    apresentacao: 'Conserto de celular e computador, instalações e visita técnica. Agende o serviço ou compre acessórios e peças pelo site.',
    aparencia: 'ambas',
    cores: { principal: '#1d4ed8', fundo: '#eff6ff', claro: '#bfdbfe' },
  },
};

const M = MODELOS[process.env.MODELO];
if (!M) { console.error('ERRO informe MODELO=loja, clinica, saude ou servicos'); process.exit(1); }
const PRE = M.pre;
const novoId = () => PRE + crypto.randomUUID().slice(8);
const custoPadrao = (preco, nome) => Math.round(preco * (0.38 + ((nome.length * 7) % 18) / 100) * 100) / 100;

async function paraBuffer(corpo) {
  const pedacos = [];
  for await (const p of corpo) pedacos.push(p);
  return Buffer.concat(pedacos);
}

/** Copia uma imagem do storage pra pasta do novo negocio (nunca compartilha o arquivo da Fashion). */
async function copiarImagem(url, pasta, clienteId) {
  if (!url || MODO !== 'gravar') return url ? '(foto copiada na gravacao)' : null;
  if (!/^https?:/.test(url)) return url; // data-URL: vai junto no JSON
  const minio = require('./src/storage/minio');
  const chave = minio.chaveDeUrl(url);
  if (!chave) return null;
  try {
    const { corpo, tipo } = await minio.baixar(chave);
    const ext = (chave.split('.').pop() || 'webp').toLowerCase();
    const key = `${pasta}/${clienteId}/${crypto.randomBytes(8).toString('hex')}-${Date.now()}.${ext}`;
    return await minio.upload({ key, body: await paraBuffer(corpo), contentType: tipo || `image/${ext === 'jpg' ? 'jpeg' : ext}` });
  } catch (e) {
    console.log('AVISO foto nao copiada', chave, e.message);
    return null;
  }
}

/** Figura do item: fundo nas cores do negocio com um simbolo no centro. */
async function imagemSvg(figura, clienteId, capa = false) {
  const minio = require('./src/storage/minio');
  const c = M.cores;
  const [w, h] = capa ? [1600, 700] : [800, 800];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${capa ? c.principal : c.fundo}"/><stop offset="1" stop-color="${capa ? '#0f172a' : c.claro}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${w * 0.82}" cy="${h * 0.2}" r="${h * 0.42}" fill="#ffffff" opacity="${capa ? 0.07 : 0.45}"/><circle cx="${w * 0.12}" cy="${h * 0.95}" r="${h * 0.3}" fill="#ffffff" opacity="${capa ? 0.05 : 0.35}"/>${capa ? '' : `<circle cx="400" cy="400" r="210" fill="#ffffff" opacity="0.9"/><text x="400" y="400" font-size="230" text-anchor="middle" dominant-baseline="central" font-family="Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif">${figura}</text>`}</svg>`;
  const key = `${capa ? 'vitrine' : 'produtos'}/${clienteId}/${crypto.randomBytes(8).toString('hex')}-${Date.now()}.svg`;
  return minio.upload({ key, body: Buffer.from(svg, 'utf8'), contentType: 'image/svg+xml' });
}

/** Cria a conta, os usuarios, o catalogo e os profissionais do modelo. */
async function montarConta() {
  const senhas = JSON.parse(process.env.SENHAS || '{}');
  const emails = [M.dono[1], M.gerente[1], M.equipe[1]];
  const jaTem = await prisma.usuario.findMany({ where: { email: { in: emails } }, select: { email: true } });
  if (jaTem.length) throw new Error(`ja existe usuario com este e-mail: ${jaTem.map((u) => u.email).join(', ')}`);

  const fashion = await prisma.cliente.findUnique({ where: { id: FASHION }, select: { aparenciaLoja: true, aparenciaAgenda: true, modulosLiberados: true } });
  const origem = await prisma.produto.findMany({ where: { clienteId: FASHION, visibilidade: 'ATIVO' }, include: { variacoes: true, categoria: { select: { nome: true, uso: true } } } });
  const daFashion = (nome) => origem.find((p) => p.nome === nome);
  const faltando = [...M.produtos, ...M.extras.map((e) => e[5])].filter((n) => !daFashion(n));
  if (faltando.length) throw new Error(`produto nao encontrado na Fashion: ${faltando.join(', ')}`);
  const catalogoFashion = await prisma.configuracaoCatalogo.findUnique({ where: { clienteId: FASHION } });
  const etapasFashion = await prisma.etapaLead.findMany({ where: { clienteId: FASHION, slug: { not: null } } });

  console.log('MODELO', M.nome, '|', M.segmento, '|', M.produtos.length + M.extras.length, 'itens |', M.profissionais.length, 'profissionais | usuarios:', emails.join(', '));
  if (MODO !== 'gravar') {
    console.log('APARENCIA LOJA chaves', Object.keys(fashion.aparenciaLoja || {}).join(','));
    console.log('APARENCIA AGENDA chaves', Object.keys(fashion.aparenciaAgenda || {}).join(','));
    return null;
  }
  for (const k of ['dono', 'gerente', 'equipe']) if (typeof senhas[k] !== 'string' || senhas[k].length < 10) throw new Error(`senha de ${k} ausente ou curta`);

  const { criarContaComTeste } = require('./src/onboarding/cadastro');
  const { VERSAO_TERMOS } = require('./src/legal/versao');
  const agora = new Date();
  const criadoEm = new Date(Date.UTC(2026, 6, 10, 11, 0));
  const { cliente, usuario } = await criarContaComTeste({ nomeNegocio: M.nome, nomeResponsavel: M.dono[0], email: M.dono[1], senha: senhas.dono, telefone: null, segmento: M.segmento }, agora);
  const clienteId = cliente.id;
  console.log('CONTA CRIADA', clienteId, cliente.slugPublico);

  // Assinatura ativa, sem cobranca (sem aviso de teste na apresentacao).
  const modulos = { ...(M.cores ? fashion.modulosLiberados : {}), ...cliente.modulosLiberados, WHATSAPP_BAILEYS: true };
  const prepararAparencia = async (aparenciaBase) => {
  const aparencia = aparenciaBase ? JSON.parse(JSON.stringify(aparenciaBase)) : null;
  if (aparencia) {
    for (const k of ['capa', 'banner']) if (aparencia[k] && !M.cores) aparencia[k] = await copiarImagem(aparencia[k], 'vitrine', clienteId);
    if (aparencia.banners) for (const [k, v] of Object.entries(aparencia.banners)) {
      if (!M.cores && M.categorias.includes(k)) aparencia.banners[k] = await copiarImagem(v, 'vitrine', clienteId); else delete aparencia.banners[k];
    }
    if ('aviso' in aparencia) aparencia.aviso = M.aviso;
    if ('endereco' in aparencia) aparencia.endereco = 'Av. Central, 1200 · Centro';
    if ('instagram' in aparencia) aparencia.instagram = 'sellergycloud';
    if ('titulo' in aparencia) aparencia.titulo = '';
    if ('apresentacao' in aparencia) aparencia.apresentacao = M.apresentacao;
    if ('instagramNome' in aparencia) aparencia.instagramNome = 'Sellergy Cloud';
    if ('destaques' in aparencia) aparencia.destaques = [];
    if (M.cores) {
      aparencia.capa = await imagemSvg('', clienteId, true);
      aparencia.banner = null;
      aparencia.corPrincipal = M.cores.principal;
      aparencia.corFundo = M.cores.fundo;
    }
  }
  return aparencia;
  };
  const aparLoja = M.aparencia !== 'agenda' ? await prepararAparencia(fashion.aparenciaLoja) : null;
  const aparAgenda = M.aparencia !== 'loja' ? await prepararAparencia(fashion.aparenciaAgenda) : null;
  await prisma.cliente.update({
    where: { id: clienteId },
    data: {
      plano: 'PRO', statusAssinatura: 'ATIVA', trialAte: null, mensalidade: 0, modulosLiberados: modulos, brandNome: M.nome,
      observacoes: 'Loja modelo para apresentação a clientes. Dados fictícios.', criadoEm,
      horarioFuncionamento: { dias: [1, 2, 3, 4, 5, 6], abertura: '08:00', fechamento: '18:00' },
      ...(aparLoja ? { aparenciaLoja: aparLoja } : {}), ...(aparAgenda ? { aparenciaAgenda: aparAgenda, sinalPadraoPct: null } : {}),
    },
  });
  await prisma.usuario.update({ where: { id: usuario.id }, data: { criadoEm } });

  const novoUsuario = async ([nome, email, perfil, permissoes], senha) => prisma.usuario.create({
    data: { nome, email, senha: await bcrypt.hash(senha, 12), perfil: perfil || 'ADMINISTRADOR', permissoes: permissoes || PERM_GERENTE, clienteId, deveTrocarSenha: false, termosAceitosEm: agora, versaoTermos: VERSAO_TERMOS, criadoEm },
  });
  await novoUsuario(M.gerente, senhas.gerente);
  await novoUsuario(M.equipe, senhas.equipe);

  // Funil completo (o cadastro cria so 3 etapas).
  const etapasAtuais = await prisma.etapaLead.findMany({ where: { clienteId }, select: { slug: true } });
  const etapasNovas = etapasFashion.filter((e) => !etapasAtuais.some((x) => x.slug === e.slug));
  if (etapasNovas.length) await prisma.etapaLead.createMany({ data: etapasNovas.map((e) => ({ clienteId, nome: e.nome, ordem: e.ordem, cor: e.cor, slug: e.slug })) });

  // Categorias do catalogo.
  const usoDe = (nome) => ((M.catsProduto || ['Roupas', 'Acessórios', 'Joias', 'Calçados', 'Moda Praia', 'Beleza']).includes(nome) ? 'PRODUTO' : 'SERVICO');
  await prisma.categoriaFinanceira.createMany({ data: M.categorias.map((nome) => ({ clienteId, nome, tipo: 'RECEITA', uso: usoDe(nome) })) });
  const cats = await prisma.categoriaFinanceira.findMany({ where: { clienteId } });
  const cat = (nome) => cats.find((c) => c.nome === nome)?.id || null;

  // Catalogo: copia da Fashion (com a foto) + os servicos extras.
  const inicio = new Date(Date.UTC(2026, 6, 10, 11, 30));
  const movs = [];
  const criarProduto = async ({ nome, descricao, tipo, categoria, imagem, variacoes, aluguel, figura }) => {
    const id = novoId();
    await prisma.produto.create({
      data: {
        id, clienteId, categoriaId: cat(categoria), nome, descricao, tipo, visibilidade: 'ATIVO', imagemUrl: figura ? await imagemSvg(figura, clienteId) : await copiarImagem(imagem, 'produtos', clienteId),
        temDevolucao: !!aluguel, diasParaDevolucaoPadrao: aluguel ? 3 : null, criadoEm: inicio,
        variacoes: { create: variacoes.map((v) => ({ id: novoId(), nome: v.nome, preco: v.preco, precoCusto: tipo === 'FISICO' && !aluguel ? custoPadrao(v.preco, nome) : 0, estoqueAtual: v.estoque, estoqueMinimo: tipo === 'FISICO' ? 2 : 0, estoqueIdeal: tipo === 'FISICO' ? Math.max(6, v.estoque) : 0, duracaoMin: v.duracaoMin || null, criadoEm: inicio })) },
      },
      include: { variacoes: true },
    }).then((p) => {
      if (tipo === 'FISICO') for (const v of p.variacoes) if (v.estoqueAtual > 0) movs.push({ id: novoId(), variacaoId: v.id, tipo: 'AJUSTE', quantidade: v.estoqueAtual, custoUnitario: v.precoCusto || 0, motivo: 'Saldo inicial', data: inicio });
    });
    return id;
  };
  const servicosPorCategoria = new Map();
  for (const nome of M.produtos) {
    const p = daFashion(nome);
    const aluguel = /\(aluguel\)/.test(nome);
    const id = await criarProduto({
      nome, descricao: p.descricao, tipo: p.tipo, categoria: p.categoria?.nome, imagem: p.imagemUrl, aluguel,
      variacoes: p.variacoes.map((v) => ({ nome: v.nome, preco: v.preco, duracaoMin: v.duracaoMin, estoque: p.tipo === 'FISICO' ? (aluguel ? 3 : Math.max(v.estoqueAtual, 6) + 4) : 0 })),
    });
    if (p.tipo === 'SERVICO') servicosPorCategoria.set(id, p.categoria?.nome);
  }
  for (const [nome, categoria, preco, duracaoMin, descricao, fotoDe] of M.extras) {
    const id = await criarProduto({ nome, descricao, tipo: 'SERVICO', categoria, imagem: daFashion(fotoDe).imagemUrl, variacoes: [{ nome: 'Padrão', preco, duracaoMin, estoque: 0 }] });
    servicosPorCategoria.set(id, categoria);
  }
  for (const [nome, categoria, tipo, preco, duracaoMin, descricao, figura] of M.proprios || []) {
    const id = await criarProduto({ nome, descricao, tipo, categoria, figura, variacoes: [{ nome: 'Padrão', preco, duracaoMin: duracaoMin || null, estoque: tipo === 'FISICO' ? 14 + (nome.length % 9) : 0 }] });
    if (tipo === 'SERVICO') servicosPorCategoria.set(id, categoria);
  }
  if (movs.length) await prisma.movimentacaoEstoque.createMany({ data: movs });

  // Profissionais e o que cada um atende.
  for (const [nome, categorias, pct] of M.profissionais) {
    let esp = await prisma.especialista.findFirst({ where: { clienteId, nome } });
    if (!esp) esp = await prisma.especialista.create({ data: { id: novoId(), clienteId, nome, ativo: true, comissaoServicoPct: pct || null, comissaoProdutoPct: pct ? 5 : null, criadoEm: inicio } });
    const meus = [...servicosPorCategoria].filter(([, c]) => categorias.includes(c)).map(([id]) => id);
    await prisma.especialistaServico.createMany({ data: meus.map((produtoId) => ({ especialistaId: esp.id, produtoId })), skipDuplicates: true });
  }

  // Loja online: mesma configuracao visual da Fashion, com endereco ficticio.
  if (M.aparencia !== 'agenda' && catalogoFashion) {
    const { id: _id, clienteId: _c, criadoEm: _a, atualizadoEm: _b, ...config } = catalogoFashion;
    await prisma.configuracaoCatalogo.upsert({
      where: { clienteId },
      create: { clienteId, ...config, ...(M.cores && 'corDestaque' in config ? { corDestaque: M.cores.principal } : {}), origemEntrega: config.origemEntrega ? { ...config.origemEntrega, rua: 'Av. Central', numero: '1200', bairro: 'Centro' } : undefined },
      update: {},
    }).catch((e) => console.log('AVISO loja online nao configurada:', e.message.split('\n').pop()));
  }
  console.log('CONTA MONTADA', JSON.stringify({ produtos: await prisma.produto.count({ where: { clienteId } }), profissionais: await prisma.especialista.count({ where: { clienteId } }), usuarios: await prisma.usuario.count({ where: { clienteId } }) }));
  return prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true, nome: true, slugPublico: true } });
}
