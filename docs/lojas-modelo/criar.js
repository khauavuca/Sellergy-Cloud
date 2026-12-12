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

// ---------- acaso com semente (o mesmo resultado toda vez) ----------
let semente = 20261210;
const rnd = () => {
  semente |= 0; semente = (semente + 0x6D2B79F5) | 0;
  let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const entre = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const um = (lista) => lista[Math.floor(rnd() * lista.length)];
const pesado = (itens, peso) => {
  const total = itens.reduce((s, i) => s + peso(i), 0);
  let r = rnd() * total;
  for (const i of itens) { r -= peso(i); if (r <= 0) return i; }
  return itens[itens.length - 1];
};
const poisson = (media) => {
  const L = Math.exp(-media); let k = 0; let p = 1;
  do { k += 1; p *= rnd(); } while (p > L);
  return k - 1;
};
const r2 = (n) => Math.round(n * 100) / 100;

// ---------- datas (horario de Brasilia = UTC-3) ----------
const brt = (ano, mes, dia, h = 12, min = 0) => new Date(Date.UTC(ano, mes - 1, dia, h + 3, min));
const INICIO = [2026, 7, 10];
const FIM = [2026, 12, 11]; // ontem
const FUTURO_ATE = [2026, 12, 27];
const diaUTC = ([a, m, d]) => Date.UTC(a, m - 1, d);
const chave = (t) => new Date(t).toISOString().slice(0, 10);
const partes = (t) => { const d = new Date(t); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; };
const noDia = (t, h, min = 0) => { const [a, m, d] = partes(t); return brt(a, m, d, h, min); };
const competencia = (data) => new Date(data.getTime() - 3 * 3600e3).toISOString().slice(0, 7);
const DIA = 86400e3;

const FERIADOS = new Set(['2026-09-07', '2026-10-12', '2026-11-02']);
const fatorDoDia = (t) => {
  const k = chave(t);
  const sem = new Date(t).getUTCDay();
  if (sem === 0 || FERIADOS.has(k)) return 0;
  const progresso = (t - diaUTC(INICIO)) / (diaUTC(FIM) - diaUTC(INICIO));
  let f = 0.6 + 0.4 * progresso;
  f *= [0, 0.8, 0.85, 0.95, 1, 1.25, 1.5][sem];
  if (k >= '2026-09-14' && k <= '2026-09-19') f *= 0.3; // semana fraca
  if (k >= '2026-11-23' && k <= '2026-11-28') f *= 2.0; // semana da Black Friday
  if (k === '2026-11-27') f *= 1.6;
  return f;
};

const NOMES = ['Ana', 'Beatriz', 'Camila', 'Daniela', 'Eduarda', 'Fernanda', 'Gabriela', 'Helena', 'Isabela', 'Juliana', 'Karina', 'Larissa', 'Mariana', 'Natália', 'Olívia', 'Patrícia', 'Rafaela', 'Sabrina', 'Tatiane', 'Vanessa', 'Yasmin', 'Aline', 'Bruna', 'Carolina', 'Débora', 'Elaine', 'Flávia', 'Giovana', 'Heloísa', 'Ingrid', 'Jéssica', 'Letícia', 'Michele', 'Nicole', 'Priscila', 'Renata', 'Simone', 'Thaís', 'Viviane', 'Luana', 'Marcos', 'Rodrigo', 'Felipe', 'Gustavo'];
const SOBRENOMES = ['Silva', 'Santos', 'Oliveira', 'Souza', 'Rodrigues', 'Ferreira', 'Alves', 'Pereira', 'Lima', 'Gomes', 'Costa', 'Ribeiro', 'Martins', 'Carvalho', 'Almeida', 'Lopes', 'Soares', 'Fernandes', 'Vieira', 'Barbosa', 'Rocha', 'Dias', 'Nascimento', 'Andrade', 'Moreira', 'Nunes', 'Marques', 'Machado', 'Mendes', 'Freitas', 'Cardoso', 'Ramos', 'Teixeira', 'Araújo', 'Cavalcanti', 'Moraes'];
const ORIGENS = ['WhatsApp', 'WhatsApp', 'Instagram', 'Instagram', 'Indicação', 'Loja', 'Link da agenda'];
const MOTIVOS_CANCELA = ['Cliente desistiu da compra', 'Produto com defeito', 'Tamanho errado, cliente trocou', 'Venda lançada em duplicidade', 'Pagamento não aprovado'];
const MOTIVOS_AGENDA = ['Cliente desmarcou', 'Cliente não compareceu', 'Cliente não compareceu', 'Remarcado para outro dia', 'Profissional indisponível'];
const POPULARIDADE = { 'Manicure com Esmaltação': 5, 'Corte Feminino': 4, 'Escova Modelada': 4, 'Esmaltação em Gel': 3.5, 'Unhas Decoradas': 2.5, 'Limpeza de Pele Profunda': 1.6, 'Máscara Hidratante Facial': 1.4, 'Massagem Relaxante': 1.6, 'Massagem com Pedras Quentes': 1, 'Maquiagem para Eventos': 1.3 };

async function historia(cliente) {
  const clienteId = cliente.id;

  const [produtos, categorias, etapas, especialistasReais, usuario, maxVenda, primeiraSessao] = await Promise.all([
    prisma.produto.findMany({ where: { clienteId, visibilidade: 'ATIVO' }, include: { variacoes: true } }),
    prisma.categoriaFinanceira.findMany({ where: { clienteId } }),
    prisma.etapaLead.findMany({ where: { clienteId } }),
    prisma.especialista.findMany({ where: { clienteId, ativo: true }, include: { servicos: true } }),
    prisma.usuario.findFirst({ where: { clienteId, perfil: 'CLIENT' }, select: { id: true, nome: true } }),
    prisma.venda.aggregate({ where: { clienteId }, _max: { numero: true } }),
    prisma.sessaoCaixa.findFirst({ where: { clienteId }, orderBy: { abertaEm: 'asc' }, select: { abertaEm: true } }),
  ]);
  const cat = (nome) => categorias.find((c) => c.nome === nome)?.id || null;
  const etapa = (slug) => etapas.find((e) => e.slug === slug)?.id || null;
  // Dias que ja tem caixa de verdade: as vendas geradas ficam sem caixa, pra nao mexer nos fechamentos reais.
  const corteCaixa = primeiraSessao ? chave(primeiraSessao.abertaEm.getTime() - 3 * 3600e3) : '9999';

  const out = { categorias: [], especialistas: [], espServicos: [], produtos: [], variacoes: [], leads: [], contas: [], sessoes: [], agendamentos: [], vendas: [], lancamentos: [], movs: [], devolucoes: [], comissoes: [] };
  const criadoNoInicio = brt(...INICIO, 8, 30);

  // ---------- categorias de despesa que faltam ----------
  const novaCat = (nome, subTipo) => { const c = { id: novoId(), clienteId, nome, tipo: 'DESPESA', uso: 'DESPESA', subTipo }; out.categorias.push(c); return c.id; };
  const catFixas = cat('Despesas fixas');
  const catFornecedores = novaCat('Fornecedores', 'VARIAVEL');
  const catMarketing = novaCat('Marketing', 'VARIAVEL');
  const catComissoes = novaCat('Comissões', 'VARIAVEL');
  const catManutencao = novaCat('Manutenção', 'VARIAVEL');

  // ---------- profissionais ----------
  const servicos = produtos.filter((p) => p.tipo === 'SERVICO' && p.variacoes.length);
  const fisicos = produtos.filter((p) => p.tipo === 'FISICO' && p.variacoes.length && !p.temDevolucao);
  const deAluguel = produtos.filter((p) => p.tipo === 'FISICO' && p.temDevolucao);
  const nomeCat = (p) => categorias.find((c) => c.id === p.categoriaId)?.nome || '';
  const profissionais = especialistasReais.map((e) => ({ id: e.id, nome: e.nome, pctServico: e.comissaoServicoPct || 0, pctProduto: e.comissaoProdutoPct || 0, fixa: e.comissaoFixa || 0, servicos: servicos.filter((s) => e.servicos.some((x) => x.produtoId === s.id)), peso: 0.3 }));
  for (const [nome, cats, pct] of []) {
    const e = { id: novoId(), clienteId, nome, ativo: true, comissaoServicoPct: pct, comissaoProdutoPct: 5, criadoEm: criadoNoInicio, atualizadoEm: criadoNoInicio };
    out.especialistas.push(e);
    const meus = servicos.filter((s) => cats.includes(nomeCat(s)));
    for (const s of meus) out.espServicos.push({ id: novoId(), especialistaId: e.id, produtoId: s.id, criadoEm: criadoNoInicio });
    profissionais.push({ id: e.id, nome, pctServico: pct, pctProduto: 5, fixa: 0, servicos: meus, peso: 0.35 });
  }
  const profAtivos = profissionais.filter((p) => p.servicos.length);

  // ---------- pecas de aluguel (pra ter devolucao) ----------
  const aluguel = [];
  for (const [nome, preco] of []) {
    const p = { id: novoId(), clienteId, categoriaId: cat('Roupas'), nome, descricao: 'Peça para aluguel. Devolução em 3 dias.', tipo: 'FISICO', visibilidade: 'ATIVO', temDevolucao: true, diasParaDevolucaoPadrao: 3, criadoEm: criadoNoInicio, atualizadoEm: criadoNoInicio };
    out.produtos.push(p);
    for (const tam of ['P', 'M', 'G']) {
      const v = { id: novoId(), produtoId: p.id, nome: tam, preco, precoCusto: 0, estoqueAtual: 3, estoqueMinimo: 1, criadoEm: criadoNoInicio, atualizadoEm: criadoNoInicio };
      out.variacoes.push(v);
      aluguel.push({ variacao: v, produto: p, fora: 0 });
    }
  }

  for (const p of deAluguel) for (const v of p.variacoes) aluguel.push({ variacao: v, produto: p, fora: 0 });

  // ---------- clientes ----------
  const usados = new Set();
  const dias = [];
  for (let t = diaUTC(INICIO); t <= diaUTC(FIM); t += DIA) if (fatorDoDia(t) > 0) dias.push(t);
  const leads = [];
  for (let i = 0; i < M.clientes; i += 1) {
    let nome;
    do { nome = `${um(NOMES)} ${um(SOBRENOMES)}`; } while (usados.has(nome));
    usados.add(nome);
    const t = i < 30 ? dias[entre(0, 2)] : pesado(dias, fatorDoDia);
    const criadoEm = noDia(t, entre(9, 17), entre(0, 59));
    leads.push({ id: novoId(), nome, criadoEm, prospecto: i >= M.clientes - 25, peso: 0.3 + rnd() * rnd() * 5, ultimo: criadoEm, compras: 0 });
  }
  const clienteDoDia = (quando) => {
    const aptos = leads.filter((l) => !l.prospecto && l.criadoEm <= quando);
    return aptos.length ? pesado(aptos, (l) => l.peso) : null;
  };
  const tocou = (lead, quando) => { if (lead && quando > lead.ultimo) lead.ultimo = quando; };

  // ---------- o dia a dia ----------
  const eventos = []; // vendas, em ordem de hora, pra numerar depois
  const vendidoNoMes = new Map(); // variacaoId|YYYY-MM -> qtd
  const custoDe = (v, p) => r2(v.preco * (0.38 + ((p.nome.length * 7) % 18) / 100));
  const metodo = () => pesado(['PIX', 'CREDITO', 'DEBITO', 'DINHEIRO'], (m) => ({ PIX: 45, CREDITO: 25, DEBITO: 15, DINHEIRO: 15 })[m]);
  const sessaoDoDia = new Map();
  let alugueisPendentes = 0;

  const marcarAgendamentos = (t, quantos, futuro) => {
    if (!profAtivos.length) return;
    const ocupado = new Map(profAtivos.map((p) => [p.id, []]));
    for (let i = 0; i < quantos; i += 1) {
      const prof = pesado(profAtivos, (p) => p.peso);
      const s = pesado(prof.servicos, (x) => POPULARIDADE[x.nome] || 1);
      const v = s.variacoes[0];
      const dur = v.duracaoMin || 60;
      let ini = null;
      for (let tent = 0; tent < 12 && ini === null; tent += 1) {
        const m = 8 * 60 + entre(0, (10 * 60 - dur) / 15) * 15;
        if (!ocupado.get(prof.id).some(([a, b]) => m < b && m + dur > a)) ini = m;
      }
      if (ini === null) continue;
      ocupado.get(prof.id).push([ini, ini + dur]);
      const data = noDia(t, Math.floor(ini / 60), ini % 60);
      const fim = new Date(data.getTime() + dur * 60e3);
      const lead = rnd() < 0.88 ? clienteDoDia(data) : null;
      const marcadoEm = new Date(Math.max(criadoNoInicio.getTime(), data.getTime() - entre(1, 9) * DIA + entre(-3, 3) * 3600e3));
      const sorte = rnd();
      let status = 'COMPLETED';
      if (futuro) status = sorte < 0.6 ? 'CONFIRMED' : 'PENDING';
      else if (sorte < 0.11) status = 'CANCELED';
      else if (chave(t) >= '2026-12-09' && sorte < 0.2) status = 'CONFIRMED'; // ficou sem concluir
      const criadoEm = futuro ? new Date(Math.min(marcadoEm.getTime(), brt(...FIM, 18).getTime() - entre(1, 96) * 3600e3)) : marcadoEm;
      const ag = {
        id: novoId(), clienteId, leadId: lead?.id || null, nomeCliente: lead?.nome || `${um(NOMES)} ${um(SOBRENOMES)}`, telefoneCliente: null,
        duracao: dur, origem: pesado(['MANUAL', 'AI', 'LINK_PUBLICO'], (o) => ({ MANUAL: 45, AI: 30, LINK_PUBLICO: 25 })[o]), data, servico: s.nome, preco: v.preco,
        status, observacoes: status === 'CANCELED' ? um(MOTIVOS_AGENDA) : null, especialistaId: prof.id, criadoEm, atualizadoEm: status === 'COMPLETED' ? fim : criadoEm,
        confirmadoEm: status === 'CONFIRMED' || (status === 'COMPLETED' && rnd() < 0.7) ? new Date(criadoEm.getTime() + entre(5, 600) * 60e3) : null,
      };
      out.agendamentos.push(ag);
      tocou(lead, criadoEm);
      if (status === 'COMPLETED') {
        eventos.push({ tipo: 'servico', quando: fim, t, lead, ag, prof, valor: v.preco, categoriaId: s.categoriaId, metodo: metodo() });
        tocou(lead, fim);
      }
    }
  };

  for (const t of dias) {
    const f = fatorDoDia(t);
    const k = chave(t);
    if (k < corteCaixa) {
      sessaoDoDia.set(k, { id: novoId(), clienteId, fundoCaixa: 200, usuarioAbriuId: usuario?.id || null, usuarioAbriuNome: usuario?.nome || null, usuarioFechouId: usuario?.id || null, usuarioFechouNome: usuario?.nome || null, abertaEm: noDia(t, 7, entre(45, 59)), fechadaEm: noDia(t, 18, entre(5, 40)), status: 'FECHADA', origem: 'MANUAL', total: 0 });
    }
    // produtos
    const nVendas = poisson(M.taxaProdutos * f) + (k === '2026-10-24' ? 1 : 0);
    for (let i = 0; i < nVendas; i += 1) {
      const quando = noDia(t, entre(9, 17), entre(0, 59));
      const gigante = k === '2026-10-24' && i === 0;
      const nItens = gigante ? 9 : pesado([1, 2, 3], (n) => [0, 60, 30, 10][n]);
      const itens = [];
      for (let j = 0; j < nItens; j += 1) {
        const p = um(fisicos); const v = um(p.variacoes);
        const ja = itens.find((x) => x.v.id === v.id);
        if (ja) ja.qtd += 1; else itens.push({ p, v, qtd: gigante ? entre(1, 3) : 1 });
      }
      const lead = gigante || rnd() < 0.7 ? clienteDoDia(quando) : null;
      const vendedora = profissionais.length && rnd() < 0.35 ? um(profissionais) : null;
      eventos.push({ tipo: 'produto', quando, t, lead, itens, metodo: gigante ? 'CREDITO' : metodo(), vendedora, cancelada: !gigante && rnd() < 0.035 });
      tocou(lead, quando);
    }
    // aluguel
    if (aluguel.length && rnd() < M.taxaAluguel * Math.min(f, 1.4)) {
      const quando = noDia(t, entre(10, 17), entre(0, 59));
      const lead = clienteDoDia(quando);
      if (lead) {
        const peca = um(aluguel);
        const devolver = noDia(t + 3 * DIA, 12);
        const ontem = brt(...FIM, 18);
        let devolvidoEm = null;
        if (devolver < ontem) {
          const atraso = rnd() < 0.22 ? entre(1, 5) : 0;
          devolvidoEm = new Date(devolver.getTime() + atraso * DIA + entre(-4, 5) * 3600e3);
          // 3 pecas que venceram e ainda nao voltaram
          if (k >= '2026-11-24' && alugueisPendentes < 3) { devolvidoEm = null; alugueisPendentes += 1; }
          if (devolvidoEm && devolvidoEm > ontem) devolvidoEm = null;
        }
        eventos.push({ tipo: 'aluguel', quando, t, lead, peca, devolver, devolvidoEm, metodo: metodo(), itens: [{ p: peca.produto, v: peca.variacao, qtd: 1 }] });
        tocou(lead, quando);
      }
    }
    // servicos
    marcarAgendamentos(t, poisson(M.taxaServicos * f), false);
  }
  for (let t = diaUTC(FIM) + DIA; t <= diaUTC(FUTURO_ATE); t += DIA) {
    if (new Date(t).getUTCDay() === 0) continue;
    const longe = (t - diaUTC(FIM)) / DIA;
    marcarAgendamentos(t, Math.max(1, poisson(longe <= 3 ? 7 : longe <= 7 ? 4.5 : 2)), true);
  }

  // ---------- vendas numeradas em ordem ----------
  eventos.sort((a, b) => a.quando - b.quando);
  let numero = maxVenda._max.numero || 0;
  const comissaoPorProf = new Map();
  const somaComissao = (profId, comp, valor) => comissaoPorProf.set(`${profId}|${comp}`, r2((comissaoPorProf.get(`${profId}|${comp}`) || 0) + valor));
  for (const e of eventos) {
    numero += 1;
    const k = chave(e.t);
    const sessao = sessaoDoDia.get(k) || null;
    const base = { id: novoId(), clienteId, numero, leadId: e.lead?.id || null, sessaoCaixaId: sessao?.id || null, metodoPagamento: e.metodo, data: e.quando, criadoEm: e.quando, atualizadoEm: e.quando };
    const lanc = (valor, categoriaId, descricao, cancelado) => out.lancamentos.push({
      id: novoId(), clienteId, leadId: e.lead?.id || null, vendaId: base.id, sessaoCaixaId: sessao?.id || null, categoriaId, descricao, valor: r2(valor), tipo: 'RECEITA',
      status: cancelado ? 'CANCELADO' : 'PAGO', metodoPagamento: e.metodo, dataVencimento: e.quando, dataPagamento: e.quando,
      dataCancelamento: cancelado || null, motivoCancelamento: cancelado ? base.motivoCancelamento : null, criadoEm: e.quando, atualizadoEm: cancelado || e.quando,
    });
    if (e.tipo === 'servico') {
      const descricao = `Atendimento: ${e.ag.servico}`;
      out.vendas.push({ ...base, valor: e.valor, descricao, status: 'COMPLETED', agendamentoId: e.ag.id });
      lanc(e.valor, e.categoriaId, `Receita Venda #${numero}: ${descricao}`, null);
      if (sessao) sessao.total += e.valor;
      const com = r2(e.valor * e.prof.pctServico / 100 + e.prof.fixa);
      if (com > 0) {
        const comp = competencia(e.quando);
        out.comissoes.push({ id: novoId(), clienteId, especialistaId: e.prof.id, tipo: 'ATENDIMENTO', agendamentoId: e.ag.id, descricao: e.ag.servico, base: e.valor, valor: com, competencia: comp, criadoEm: e.quando });
        somaComissao(e.prof.id, comp, com);
      }
      continue;
    }
    const valor = r2(e.itens.reduce((s, i) => s + i.v.preco * i.qtd, 0));
    const primeiro = e.itens[0];
    const descricao = e.itens.length === 1 ? `${primeiro.p.nome} (${primeiro.v.nome}) x${primeiro.qtd}` : `${primeiro.p.nome} +${e.itens.length - 1} item(s)`;
    const canceladaEm = e.cancelada ? new Date(e.quando.getTime() + entre(10, 1500) * 60e3) : null;
    if (canceladaEm) base.motivoCancelamento = um(MOTIVOS_CANCELA);
    out.vendas.push({ ...base, valor, descricao, status: canceladaEm ? 'CANCELLED' : 'COMPLETED', dataCancelamento: canceladaEm, canceladaPorId: canceladaEm ? usuario?.id || null : null, especialistaId: e.vendedora?.id || null, atualizadoEm: canceladaEm || e.quando });
    const grupos = new Map();
    for (const it of e.itens) {
      const c = it.p.categoriaId || null;
      if (!grupos.has(c)) grupos.set(c, []);
      grupos.get(c).push(it);
      out.movs.push({ id: novoId(), variacaoId: it.v.id, tipo: 'VENDA', quantidade: -it.qtd, custoUnitario: e.tipo === 'aluguel' ? 0 : custoDe(it.v, it.p), motivo: `Venda #${numero}`, vendaId: base.id, data: e.quando });
      if (canceladaEm) out.movs.push({ id: novoId(), variacaoId: it.v.id, tipo: 'DEVOLUCAO', quantidade: it.qtd, motivo: `Cancelamento da venda #${numero}: ${base.motivoCancelamento}`, vendaId: base.id, data: canceladaEm });
      else if (e.tipo === 'produto') { const km = `${it.v.id}|${competencia(e.quando)}`; vendidoNoMes.set(km, (vendidoNoMes.get(km) || 0) + it.qtd); }
    }
    for (const [c, its] of grupos) lanc(its.reduce((s, i) => s + i.v.preco * i.qtd, 0), c, `Receita Venda #${numero}: ${its.map((i) => `${i.p.nome} (${i.v.nome}) x${i.qtd}`).join(', ')}`, canceladaEm);
    if (sessao && !canceladaEm) sessao.total += valor;
    if (e.tipo === 'aluguel') {
      // Vencida e ainda fora: o aviso ja teria saido. A que vence nos proximos dias fica pro sistema avisar.
      const vencida = !e.devolvidoEm && e.devolver < brt(...FIM, 18);
      out.devolucoes.push({ id: novoId(), clienteId, vendaId: base.id, variacaoId: e.peca.variacao.id, leadId: e.lead.id, quantidade: 1, dataDevolucao: e.devolver, devolvidoEm: e.devolvidoEm, lembreteEnviadoEm: e.devolvidoEm || vencida ? new Date(e.devolver.getTime() - DIA) : null, criadoEm: e.quando, atualizadoEm: e.devolvidoEm || e.quando });
      if (e.devolvidoEm) out.movs.push({ id: novoId(), variacaoId: e.peca.variacao.id, tipo: 'DEVOLUCAO', quantidade: 1, motivo: `Devolução do aluguel (venda #${numero})`, vendaId: base.id, data: e.devolvidoEm });
      else e.peca.fora += 1;
    }
    if (e.vendedora && !canceladaEm && e.vendedora.pctProduto > 0) {
      const com = r2(valor * e.vendedora.pctProduto / 100);
      const comp = competencia(e.quando);
      out.comissoes.push({ id: novoId(), clienteId, especialistaId: e.vendedora.id, tipo: 'PRODUTO', vendaId: base.id, descricao: `Venda #${numero} no caixa`, base: valor, valor: com, competencia: comp, criadoEm: e.quando });
      somaComissao(e.vendedora.id, comp, com);
    }
  }

  // ---------- caixa: fechamento de cada dia ----------
  const DIFERENCAS = { '2026-08-21': [-50, 'Faltou R$ 50 na contagem. Troco dado a mais.'], '2026-10-09': [20, 'Sobrou R$ 20. Venda em dinheiro não lançada.'], '2026-11-27': [-35.5, 'Dia de muito movimento. Diferença na contagem do dinheiro.'] };
  for (const [k, s] of sessaoDoDia) {
    const { total, ...dados } = s;
    const esperado = r2(200 + total);
    const [dif, obs] = DIFERENCAS[k] || [0, null];
    out.sessoes.push({ ...dados, saldoFinalEsperado: esperado, saldoFinalReal: r2(esperado + dif), diferenca: dif, observacaoFechamento: obs });
  }

  // ---------- estoque: reposicao de cada mes ----------
  const hoje = brt(...FIM, 18);
  const despesa = (descricao, valor, categoriaId, venc, { status = 'PAGO', contaPagarId = null, forma = 'PIX' } = {}) => {
    if (venc < criadoNoInicio) return;
    out.lancamentos.push({ id: novoId(), clienteId, categoriaId, descricao, valor: r2(valor), tipo: 'DESPESA', status, metodoPagamento: status === 'PAGO' ? forma : null, dataVencimento: venc, dataPagamento: status === 'PAGO' ? venc : null, contaPagarId, criadoEm: new Date(Math.min(venc.getTime(), hoje.getTime()) - 2 * DIA), atualizadoEm: status === 'PAGO' ? venc : hoje });
  };
  const MESES = [[2026, 7], [2026, 8], [2026, 9], [2026, 10], [2026, 11], [2026, 12]];
  const faltar = new Map(); // deixa 2 itens com o estoque baixo/zerado
  const scarpin36 = fisicos.find((p) => p.nome === 'Scarpin Floral')?.variacoes.find((v) => v.nome === '36');
  const bolsa = fisicos.find((p) => p.nome === 'Bolsa de Mão Vermelha')?.variacoes[0];
  if (scarpin36) faltar.set(scarpin36.id, scarpin36.estoqueAtual);
  if (bolsa) faltar.set(bolsa.id, Math.max(0, bolsa.estoqueAtual - 1));
  for (const [ano, mes] of [...MESES].reverse()) {
    const comp = `${ano}-${String(mes).padStart(2, '0')}`;
    const quando = mes === 7 ? brt(2026, 7, 10, 9, 30) : brt(ano, mes, 2, 9, 30);
    let custoTotal = 0;
    for (const p of fisicos) for (const v of p.variacoes) {
      let qtd = vendidoNoMes.get(`${v.id}|${comp}`) || 0;
      const corta = Math.min(qtd, faltar.get(v.id) || 0);
      if (corta) { qtd -= corta; faltar.set(v.id, faltar.get(v.id) - corta); }
      if (!qtd) continue;
      out.movs.push({ id: novoId(), variacaoId: v.id, tipo: 'COMPRA_FORNECEDOR', quantidade: qtd, custoUnitario: custoDe(v, p), motivo: 'Reposição de estoque', data: quando });
      custoTotal += qtd * custoDe(v, p);
    }
    if (custoTotal) despesa(`Compra de mercadorias (${String(mes).padStart(2, '0')}/${ano})`, custoTotal, catFornecedores, quando, { forma: 'BOLETO' });
  }

  // ---------- contas e despesas ----------
  const conta = (nome, valorPadrao, diaVencimento) => { const c = { id: novoId(), clienteId, nome, valorPadrao, categoriaId: catFixas, periodicidade: 'MENSAL', diaVencimento, ativa: true, criadoEm: criadoNoInicio, atualizadoEm: criadoNoInicio }; out.contas.push(c); return c.id; };
  const cAluguel = conta('Aluguel do ponto', 2800, 5);
  const cEnergia = conta('Energia elétrica', 420, 10);
  const cInternet = conta('Internet', 129.9, 15);
  const cContador = conta('Contador', 450, 20);
  for (const [ano, mes] of MESES) {
    const rot = `${String(mes).padStart(2, '0')}/${ano}`;
    const st = (dia) => (brt(ano, mes, dia) <= hoje ? 'PAGO' : 'PENDENTE');
    despesa(`Aluguel do ponto (${rot})`, 2800, catFixas, brt(ano, mes, 5), { contaPagarId: cAluguel, forma: 'TRANSFERENCIA' });
    despesa(`Pró-labore e ajudante (${rot})`, 3200, catFixas, brt(ano, mes, 5), { forma: 'TRANSFERENCIA' });
    despesa(`Energia elétrica (${rot})`, mes === 10 ? 1040.37 : 380 + entre(0, 8000) / 100, catFixas, brt(ano, mes, 10), { status: st(10), contaPagarId: cEnergia, forma: 'BOLETO' });
    despesa(`Internet (${rot})`, 129.9, catFixas, brt(ano, mes, 15), { status: st(15), contaPagarId: cInternet, forma: 'BOLETO' });
    despesa(`Contador (${rot})`, 450, catFixas, brt(ano, mes, 20), { status: st(20), contaPagarId: cContador });
    despesa(`Anúncios no Instagram (${rot})`, mes === 11 ? 1400 : 250 + entre(0, 35) * 10, catMarketing, brt(ano, mes, 12), { status: st(12), forma: 'CARTAO_CREDITO' });
  }
  despesa('Conserto do ar-condicionado', 680, catManutencao, brt(2026, 9, 22));
  despesa('Sacolas e embalagens personalizadas', 540, catMarketing, brt(2026, 11, 18));
  despesa('Mensalidade da maquininha (12/2026)', 189, catFixas, brt(2026, 12, 3), { status: 'ATRASADO' });

  // ---------- comissoes: meses fechados ja pagos ----------
  const compAtual = competencia(hoje);
  for (const c of out.comissoes) {
    const [a, m] = c.competencia.split('-').map(Number);
    if (c.competencia < compAtual) { c.status = 'PAGA'; c.pagaEm = brt(m === 12 ? a + 1 : a, m === 12 ? 1 : m + 1, 5, 10); } else c.status = 'A_PAGAR';
  }
  const carla = profissionais.find((p) => p.nome === 'Carla Mendes');
  if (carla) out.comissoes.push({ id: novoId(), clienteId, especialistaId: carla.id, tipo: 'VALE', descricao: 'Vale (adiantamento)', base: 0, valor: -150, competencia: '2026-10', status: 'PAGA', pagaEm: brt(2026, 11, 5, 10), criadoEm: brt(2026, 10, 17, 15) });
  if (carla) somaComissao(carla.id, '2026-10', -150);
  for (const [k, total] of comissaoPorProf) {
    const [profId, comp] = k.split('|');
    if (comp >= compAtual || total <= 0) continue;
    const [a, m] = comp.split('-').map(Number);
    despesa(`Comissões de ${profissionais.find((p) => p.id === profId).nome} (${String(m).padStart(2, '0')}/${a})`, total, catComissoes, brt(m === 12 ? a + 1 : a, m === 12 ? 1 : m + 1, 5, 10));
  }

  // ---------- clientes: etapa do funil ----------
  const compraram = new Set(out.vendas.filter((v) => v.leadId && v.status === 'COMPLETED').map((v) => v.leadId));
  const FUNIL = [['novo', 22], ['em-contato', 22], ['qualificado', 14], ['em-negociacao', 14], ['proposta-enviada', 10], ['fechado-perdido', 12], ['em-pausa', 6]];
  for (const l of leads) {
    const comprou = compraram.has(l.id);
    const slug = comprou ? 'fechado-ganho' : pesado(FUNIL, (x) => x[1])[0];
    out.leads.push({
      id: l.id, clienteId, etapaId: etapa(slug) || etapa('novo'), nome: l.nome, telefone: null, origem: um(ORIGENS), criadoEm: l.criadoEm, atualizadoEm: l.ultimo, ultimoContato: l.ultimo,
      valor: comprou ? null : entre(8, 60) * 10, prioridade: pesado(['LOW', 'MEDIUM', 'HIGH'], (p) => ({ LOW: 25, MEDIUM: 55, HIGH: 20 })[p]),
      dataNascimento: rnd() < 0.6 ? new Date(Date.UTC(entre(1972, 2004), entre(0, 11), entre(1, 28), 12)) : null,
    });
  }

  // ---------- resumo ----------
  const porMes = {};
  for (const l of out.lancamentos) {
    if (l.status !== 'PAGO') continue;
    const m = competencia(l.dataPagamento);
    porMes[m] = porMes[m] || { receita: 0, despesa: 0 };
    porMes[m][l.tipo === 'RECEITA' ? 'receita' : 'despesa'] += l.valor;
  }
  console.log('CONTA', cliente.nome, clienteId, '| caixa real a partir de', corteCaixa, '| vendas numeradas de', (maxVenda._max.numero || 0) + 1, 'a', numero);
  console.log('TOTAIS', JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length]))));
  console.log('VENDAS', JSON.stringify({ canceladas: out.vendas.filter((v) => v.status === 'CANCELLED').length, servicos: out.vendas.filter((v) => v.agendamentoId).length, maior: Math.max(...out.vendas.map((v) => v.valor)) }));
  console.log('AGENDA', JSON.stringify(out.agendamentos.reduce((s, a) => { const k = a.data > hoje ? `futuro_${a.status}` : a.status; s[k] = (s[k] || 0) + 1; return s; }, {})));
  console.log('DEVOLUCOES', JSON.stringify({ total: out.devolucoes.length, devolvidas: out.devolucoes.filter((d) => d.devolvidoEm).length, atrasadas: out.devolucoes.filter((d) => !d.devolvidoEm && d.dataDevolucao < hoje).length, a_vencer: out.devolucoes.filter((d) => !d.devolvidoEm && d.dataDevolucao >= hoje).length }));
  for (const [m, v] of Object.entries(porMes).sort()) console.log('MES', m, 'receita', r2(v.receita), 'despesa', r2(v.despesa), 'resultado', r2(v.receita - v.despesa));

  // ---------- estoque dos produtos que ja existiam ----------
  const saldoMov = new Map();
  const idsNovos = new Set(out.variacoes.map((v) => v.id));
  for (const m of out.movs) if (!idsNovos.has(m.variacaoId)) saldoMov.set(m.variacaoId, (saldoMov.get(m.variacaoId) || 0) + m.quantidade);
  const ajustes = [...saldoMov].filter(([, q]) => q !== 0);
  console.log('ESTOQUE', JSON.stringify(ajustes.map(([id, q]) => { const v = produtos.flatMap((p) => p.variacoes.map((x) => ({ ...x, p: p.nome }))).find((x) => x.id === id); return `${v.p} ${v.nome}: ${v.estoqueAtual} -> ${v.estoqueAtual + q}`; })));

  if (MODO !== 'gravar') { console.log('SIMULACAO: nada foi gravado.'); return; }

  await prisma.$transaction([
    prisma.categoriaFinanceira.createMany({ data: out.categorias }),
    prisma.especialista.createMany({ data: out.especialistas }),
    prisma.especialistaServico.createMany({ data: out.espServicos }),
    prisma.produto.createMany({ data: out.produtos }),
    prisma.variacaoProduto.createMany({ data: out.variacoes }),
    prisma.lead.createMany({ data: out.leads }),
    prisma.contaPagar.createMany({ data: out.contas }),
    prisma.sessaoCaixa.createMany({ data: out.sessoes }),
    prisma.agendamento.createMany({ data: out.agendamentos }),
    prisma.venda.createMany({ data: out.vendas }),
    prisma.lancamentoFinanceiro.createMany({ data: out.lancamentos }),
    prisma.movimentacaoEstoque.createMany({ data: out.movs }),
    prisma.devolucao.createMany({ data: out.devolucoes }),
    prisma.comissao.createMany({ data: out.comissoes }),
    ...ajustes.map(([id, q]) => prisma.variacaoProduto.update({ where: { id }, data: { estoqueAtual: { increment: q } } })),
  ], { timeout: 120000 });
  console.log('GRAVADO.');

  // Fechamento dos meses que ja passaram (o de novembro ja existia e e refeito).
  const { gerarSnapshot } = require('./src/jobs/gerarRelatorioMensal');
  for (const mes of [7, 8, 9, 10]) await gerarSnapshot({ clienteId, ano: 2026, mes, geradoPor: 'DEMO' });
  await gerarSnapshot({ clienteId, ano: 2026, mes: 11, geradoPor: 'DEMO' });
  console.log('RELATORIOS MENSAIS de 07 a 11 gerados.');
}


async function principal() {
  let cliente;
  if (process.env.SO_HISTORIA) {
    const dono = await prisma.usuario.findUnique({ where: { email: M.dono[1] }, select: { clienteId: true } });
    cliente = dono && await prisma.cliente.findUnique({ where: { id: dono.clienteId }, select: { id: true, nome: true, slugPublico: true } });
    if (!cliente) throw new Error('conta do modelo nao encontrada');
    if (await prisma.lead.count({ where: { clienteId: cliente.id } })) throw new Error('a conta ja tem historia');
  } else {
    cliente = await montarConta();
  }
  if (!cliente) { console.log('SIMULACAO: nada foi gravado.'); return; }
  await historia(cliente);
  console.log('PRONTO', cliente.nome, cliente.slugPublico);
}

principal().catch((e) => { console.error('ERRO', e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
