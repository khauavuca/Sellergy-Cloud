// Historico do numero conectado por QR Code: ao parear, o WhatsApp entrega as
// conversas, os contatos e as mensagens antigas (evento messaging-history.set,
// em varios lotes). Aqui isso vira conversas na tela WhatsApp do sistema,
// com o cliente criado pra cada contato que ja escreveu.
//
// Midia antiga: baixa as dos ultimos DIAS_MIDIA dias (ate MAX_MIDIAS por
// lote); as mais velhas entram com o tipo (foto, audio...) sem o arquivo.

const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const conversas = require('../../conversas/servico');
const midiaConversa = require('../../conversas/midia');
const { lerConteudo } = require('./conteudoMensagem');

const DIAS_MIDIA = 30;
const MAX_MIDIAS = 300;

function digitosDoJid(jid) {
  const j = String(jid || '');
  return j.endsWith('@s.whatsapp.net') ? j.split('@')[0].split(':')[0] : null;
}

/** Mapa de nomes e de LID -> numero com o que veio no lote. PURA. */
function montarMapas({ contacts = [], lidPnMappings = [] }) {
  const lidParaPn = new Map();
  for (const m of lidPnMappings || []) {
    if (m?.lid && m?.pn) lidParaPn.set(m.lid, m.pn);
  }
  const nomes = new Map();
  const nomesPorLid = new Map(); // contato so com LID (numero escondido): resolve depois na sessao
  for (const c of contacts || []) {
    const nome = c.name || c.notify || c.verifiedName || null;
    if (c.lid && c.phoneNumber) lidParaPn.set(c.lid, c.phoneNumber);
    if (c.id?.endsWith('@lid') && c.phoneNumber) lidParaPn.set(c.id, c.phoneNumber);
    const pn = digitosDoJid(c.phoneNumber) || digitosDoJid(c.id) || digitosDoJid(lidParaPn.get(c.id)) || digitosDoJid(lidParaPn.get(c.lid));
    if (pn && nome) nomes.set(pn, nome);
    else if (!pn && nome) {
      const lid = String(c.id || '').endsWith('@lid') ? c.id : (String(c.lid || '').endsWith('@lid') ? c.lid : null);
      if (lid) nomesPorLid.set(lid, nome);
    }
  }
  return { lidParaPn, nomes, nomesPorLid };
}

/** Completa `nomes` (numero -> nome) com os contatos que so vieram com LID. */
async function resolverNomesPorLid(sock, nomes, nomesPorLid) {
  if (!nomesPorLid.size) return;
  try {
    const pares = (await sock?.signalRepository?.lidMapping?.getPNsForLIDs?.([...nomesPorLid.keys()])) || [];
    for (const par of pares) {
      const pn = digitosDoJid(par?.pn);
      const nome = nomesPorLid.get(par?.lid);
      if (pn && nome && !nomes.has(pn)) nomes.set(pn, nome);
    }
  } catch { /* sem mapa, fica sem nome */ }
}

async function telefoneDoChat(sock, jid, lidParaPn, key = {}) {
  const j = String(jid || '');
  if (j.endsWith('@s.whatsapp.net')) return digitosDoJid(j);
  if (!j.endsWith('@lid')) return null; // grupo, status, canal
  const direto = digitosDoJid(key.remoteJidAlt) || digitosDoJid(key.senderPn) || digitosDoJid(lidParaPn.get(j));
  if (direto) return direto;
  try {
    return digitosDoJid(await sock?.signalRepository?.lidMapping?.getPNForLID(j));
  } catch {
    return null;
  }
}

/** Importa um lote do historico. Devolve { conversasNovas, mensagensNovas }. */
async function importarLote({ bot, sock, lote }) {
  const { lidParaPn, nomes, nomesPorLid } = montarMapas(lote);
  await resolverNomesPorLid(sock, nomes, nomesPorLid);
  const pulos = { semNumero: 0, semConteudo: 0 };
  const limiteMidia = Date.now() - DIAS_MIDIA * 24 * 60 * 60 * 1000;
  let baixadas = 0;
  const itens = [];
  for (const msg of lote.messages || []) {
    const telefone = await telefoneDoChat(sock, msg.key?.remoteJid, lidParaPn, msg.key);
    if (!telefone) { if (String(msg.key?.remoteJid || '').endsWith('@lid')) pulos.semNumero += 1; continue; }
    const conteudo = lerConteudo(msg);
    if (!conteudo || conteudo.tipo === 'REACAO') { pulos.semConteudo += 1; continue; }
    const criadoEm = new Date(Number(msg.messageTimestamp?.low ?? msg.messageTimestamp ?? 0) * 1000 || Date.now());
    const deMim = Boolean(msg.key?.fromMe);
    let campos = {};
    if (conteudo.midia) {
      if (criadoEm.getTime() >= limiteMidia && baixadas < MAX_MIDIAS) {
        try {
          const buffer = await downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
          campos = await midiaConversa.guardar({ clienteId: bot.clienteId, conversaId: telefone, buffer, mime: conteudo.midia.mime, nome: conteudo.midia.nome, tipo: conteudo.tipo });
          baixadas += 1;
        } catch {
          campos = { extra: { ...(conteudo.extra || {}), falhaDownload: true } };
        }
      } else {
        campos = { extra: { ...(conteudo.extra || {}), historicoSemArquivo: true } };
      }
    }
    itens.push({
      telefone,
      nomeContato: deMim ? (nomes.get(telefone) || null) : (msg.pushName || nomes.get(telefone) || null),
      direcao: deMim ? 'SAIDA' : 'ENTRADA',
      origem: deMim ? 'EQUIPE' : 'CONTATO',
      autorNome: deMim ? 'Celular' : null,
      texto: conteudo.texto || '',
      tipo: conteudo.tipo,
      extra: campos.extra || conteudo.extra,
      idExterno: msg.key?.id || null,
      criadoEm,
      midiaSegundos: conteudo.midia?.segundos ?? null,
      ...(campos.midiaChave ? { midiaChave: campos.midiaChave, midiaMime: campos.midiaMime, midiaNome: campos.midiaNome, midiaTamanho: campos.midiaTamanho } : {}),
    });
  }
  // Chat sem nenhuma mensagem no lote (so o contato): entra a conversa vazia?
  // Nao: so chats com mensagem viram conversa, pra a caixa nao encher de vazio.
  // Contatos do lote tambem dao nome as conversas que ja existiam sem nome.
  await gravarNomes(bot, nomes).catch(() => {});
  const r = itens.length
    ? await conversas.importarHistorico({ clienteId: bot.clienteId, botId: bot.id, canal: 'BAILEYS', itens })
    : { conversasNovas: 0, mensagensNovas: 0 };
  console.log(`[baileys/historico] bot ${bot.id}: lote com ${lote.messages?.length || 0} msgs e ${lote.contacts?.length || 0} contatos -> ${r.conversasNovas} conversas e ${r.mensagensNovas} mensagens novas (${baixadas} arquivos; puladas: ${pulos.semNumero} LID sem numero, ${pulos.semConteudo} sem conteudo)`);
  return r;
}

/** Contatos que chegam depois (contacts.upsert/update): completa o nome das conversas. */
async function atualizarNomes({ bot, sock = null, contatos }) {
  const { nomes, nomesPorLid } = montarMapas({ contacts: contatos });
  await resolverNomesPorLid(sock, nomes, nomesPorLid);
  return gravarNomes(bot, nomes);
}

/** Poe o nome nas conversas que estao sem (so as sem nome: nunca sobrescreve). */
async function gravarNomes(bot, nomes) {
  if (!nomes.size) return 0;
  const prisma = require('../../prisma');
  const semNome = await prisma.conversa.findMany({
    where: { clienteId: bot.clienteId, OR: [{ nomeContato: null }, { nomeContato: '' }] },
    select: { id: true, telefone: true },
  });
  let gravados = 0;
  for (const c of semNome) {
    // Compara pelos 8 ultimos digitos: cobre o numero com e sem o 9.
    const fim = String(c.telefone).slice(-8);
    const nome = [...nomes].find(([pn]) => pn.slice(-8) === fim)?.[1];
    if (!nome) continue;
    await prisma.conversa.update({ where: { id: c.id }, data: { nomeContato: String(nome).slice(0, 120) } }).catch(() => {});
    gravados += 1;
  }
  if (gravados) console.log(`[baileys/contatos] bot ${bot.id}: nome em ${gravados} conversa(s)`);
  return gravados;
}

module.exports = { montarMapas, resolverNomesPorLid, importarLote, atualizarNomes, gravarNomes, DIAS_MIDIA };
