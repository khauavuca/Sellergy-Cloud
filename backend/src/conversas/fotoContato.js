// Foto do perfil do WhatsApp de cada contato. So existe no numero conectado
// por QR Code (Baileys): a API oficial da Meta nao entrega foto de perfil.
//
// O socket mora no worker. A API so PEDE a foto (fila "baileys-comando", acao
// "foto"); quem busca, guarda no MinIO privado e avisa a tela e o worker. O
// navegador nunca recebe URL do WhatsApp: pega por /conversas/:id/foto.
//
// A mesma foto vale pra conta do cliente final (ContaCliente), pelo telefone.

const prisma = require('../prisma');
const r = require('./regras');

const DIA = 24 * 3600 * 1000;
const DIAS_COM_FOTO = 7; // a pessoa troca de foto: confere de novo depois disso
const DIAS_SEM_FOTO = 3; // sem foto (ou escondida): tenta de novo mais cedo
const TAMANHO_MAX = 2 * 1024 * 1024;
const ESPERA_ENTRE_PEDIDOS_MS = 10 * 60 * 1000;
const MAX_PEDIDOS_POR_LISTA = 25;

/** Ja passou do prazo de conferir a foto dessa conversa? PURA. */
function precisaConferir(conversa, agora = new Date()) {
  if (!conversa) return false;
  if (!conversa.fotoConferidaEm) return true;
  const dias = conversa.fotoChave ? DIAS_COM_FOTO : DIAS_SEM_FOTO;
  return agora.getTime() - new Date(conversa.fotoConferidaEm).getTime() > dias * DIA;
}

/** O WhatsApp respondeu que nao tem foto ou que o contato esconde a foto. PURA. */
function respostaSemFoto(e) {
  const codigo = Number(e?.output?.statusCode || e?.data || e?.status || 0);
  if (codigo === 404 || codigo === 401 || codigo === 403) return true;
  return /item-not-found|not-authorized|forbidden/i.test(String(e?.message || ''));
}

/** So aceita endereco https do proprio WhatsApp. PURA. */
function enderecoDoWhatsapp(url) {
  try {
    const u = new URL(String(url || ''));
    return u.protocol === 'https:' && /(^|\.)whatsapp\.net$/i.test(u.hostname);
  } catch {
    return false;
  }
}

/** Marca que muda quando a foto muda (o navegador nao reaproveita a antiga). PURA. */
function versaoDaFoto(chave) {
  if (!chave) return null;
  return String(chave).match(/-(\d+)\.jpg$/)?.[1] || '1';
}

async function baixarImagem(url) {
  if (!enderecoDoWhatsapp(url)) throw new Error('endereco da foto fora do WhatsApp');
  const resp = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!resp.ok) throw new Error(`foto respondeu ${resp.status}`);
  const tipo = String(resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!/^image\/(jpeg|png|webp)$/.test(tipo)) throw new Error(`foto com tipo ${tipo || 'desconhecido'}`);
  const buffer = Buffer.from(await resp.arrayBuffer());
  if (!buffer.length || buffer.length > TAMANHO_MAX) throw new Error('foto vazia ou grande demais');
  return { buffer, tipo };
}

const emAndamento = new Set();

/**
 * Busca a foto no WhatsApp e guarda. Roda SO no worker (precisa do socket).
 * Devolve { ok, temFoto }. Falha de rede nao marca nada: tenta de novo depois.
 */
async function conferir({ sock, clienteId, telefone }) {
  const chave = r.chaveTelefone(telefone);
  if (!sock || !clienteId || !chave) return { ok: false, motivo: 'sem_dados' };
  const trava = `${clienteId}:${chave}`;
  if (emAndamento.has(trava)) return { ok: false, motivo: 'em_andamento' };
  emAndamento.add(trava);
  try {
    const conversa = await prisma.conversa.findUnique({
      where: { clienteId_telefone: { clienteId, telefone: chave } },
      select: { id: true, telefoneEnvio: true, fotoChave: true },
    });
    // Numero do jeito que o WhatsApp conhece (pode ser sem o 9). Sem conversa
    // (conta criada antes da primeira mensagem), pergunta ao WhatsApp.
    let numero = r.digitos(conversa?.telefoneEnvio || '');
    if (!numero) {
      const achados = await sock.onWhatsApp(chave).catch(() => null);
      const jidAchado = achados?.find((a) => a?.exists)?.jid;
      numero = jidAchado ? String(jidAchado).split('@')[0].split(':')[0] : chave;
    }
    const jid = `${numero}@s.whatsapp.net`;

    let url = null;
    try {
      url = await sock.profilePictureUrl(jid, 'image', 10000);
    } catch (e) {
      if (!respostaSemFoto(e)) throw e;
    }

    let nova = null;
    if (url) {
      const { buffer, tipo } = await baixarImagem(url);
      const { upload } = require('../storage/minio');
      nova = `contatos/${clienteId}/${chave}-${Date.now()}.jpg`;
      await upload({ key: nova, body: buffer, contentType: tipo, cacheControl: 'private, max-age=0' });
    }

    const antiga = conversa?.fotoChave || null;
    await prisma.conversa.updateMany({ where: { clienteId, telefone: chave }, data: { fotoChave: nova, fotoConferidaEm: new Date() } });
    // Conta do cliente final: so recebe foto, nunca perde por aqui (um negocio
    // bloqueado pelo contato nao enxerga a foto, mas a conta continua com ela).
    if (nova) await prisma.contaCliente.updateMany({ where: { telefone: chave }, data: { fotoChave: nova } });

    if (antiga && antiga !== nova) {
      const emUso = await prisma.contaCliente.count({ where: { fotoChave: antiga } });
      if (!emUso) await require('../storage/minio').remover(antiga).catch(() => {});
    }
    if (conversa) {
      const servico = require('./servico');
      const atual = await prisma.conversa.findUnique({ where: { id: conversa.id } });
      await servico.publicar(clienteId, 'conversa_atualizada', { conversa: servico.resumoConversa(atual) });
    }
    return { ok: true, temFoto: Boolean(nova) };
  } finally {
    emAndamento.delete(trava);
  }
}

/** No worker, depois de uma mensagem que chegou: confere se ja venceu o prazo. Nunca lanca. */
async function conferirSePreciso({ sock, clienteId, telefone }) {
  try {
    const chave = r.chaveTelefone(telefone);
    if (!chave) return;
    const conversa = await prisma.conversa.findUnique({
      where: { clienteId_telefone: { clienteId, telefone: chave } },
      select: { fotoChave: true, fotoConferidaEm: true },
    });
    if (conversa && !precisaConferir(conversa)) return;
    await conferir({ sock, clienteId, telefone });
  } catch (e) {
    console.error('[foto-contato]', e?.message);
  }
}

// ---------- lado da API: so pede ----------

const pedidosRecentes = new Map();

function podePedir(trava, agora = Date.now()) {
  const ultimo = pedidosRecentes.get(trava);
  if (ultimo && agora - ultimo < ESPERA_ENTRE_PEDIDOS_MS) return false;
  if (pedidosRecentes.size > 5000) pedidosRecentes.clear();
  pedidosRecentes.set(trava, agora);
  return true;
}

/** Numero por QR Code conectado do negocio (so ele consegue buscar foto). */
async function botQueBuscaFoto(clienteId) {
  const bot = await prisma.bot.findFirst({
    where: { clienteId, provedorCanal: 'BAILEYS', statusConexaoBaileys: 'CONECTADO' },
    select: { id: true },
    orderBy: { criadoEm: 'asc' },
  });
  return bot?.id || null;
}

/** Pede ao worker a foto de um telefone. Nunca lanca. */
async function pedir({ clienteId, telefone, botId = null }) {
  try {
    const chave = r.chaveTelefone(telefone);
    if (!clienteId || !chave || process.env.NODE_TEST_CONTEXT) return false;
    if (!podePedir(`${clienteId}:${chave}`)) return false;
    const bot = botId || await botQueBuscaFoto(clienteId);
    if (!bot) return false;
    const { enfileirarComandoBaileys } = require('../filas');
    await enfileirarComandoBaileys('foto', bot, { telefone: chave });
    return true;
  } catch (e) {
    console.error('[foto-contato/pedir]', e?.message);
    return false;
  }
}

/** Lista de conversas aberta na tela: pede as fotos que faltam ou venceram. Nunca lanca. */
async function pedirDasConversas({ clienteId, conversas, botId }) {
  try {
    const agora = new Date();
    const faltam = (conversas || []).filter((c) => precisaConferir(c, agora)).slice(0, MAX_PEDIDOS_POR_LISTA);
    if (!faltam.length || process.env.NODE_TEST_CONTEXT) return 0;
    const bot = botId || await botQueBuscaFoto(clienteId);
    if (!bot) return 0;
    let pedidos = 0;
    for (const c of faltam) {
      if (await pedir({ clienteId, telefone: c.telefone, botId: bot })) pedidos += 1;
    }
    return pedidos;
  } catch (e) {
    console.error('[foto-contato/lista]', e?.message);
    return 0;
  }
}

module.exports = {
  precisaConferir, respostaSemFoto, enderecoDoWhatsapp, versaoDaFoto,
  conferir, conferirSePreciso, pedir, pedirDasConversas, botQueBuscaFoto,
  DIAS_COM_FOTO, DIAS_SEM_FOTO,
};
