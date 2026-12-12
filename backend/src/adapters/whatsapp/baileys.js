// Adapter BAILEYS — WhatsApp Web nao oficial (QR Code), sem app/aprovacao da
// Meta. Precisa de uma conexao viva (`this.socket`, um `sock` do Baileys) —
// so existe dentro do processo worker.js, onde o gerenciador de conexao
// (services/baileys/gerenciadorConexao.js) mantem o registro por bot.
//
// Todo envio passa pelo "envio humano" (services/baileys/envioHumano.js):
// espera a vez do numero, mostra "digitando..." e confere se o destino tem
// WhatsApp. E isso que segura o risco de banimento do numero do cliente.
//
// Sem templates HSM (isso e da API oficial). Em troca o WhatsApp Web aceita
// texto livre, imagem, documento e ENQUETE — usada no lembrete de horario
// (Confirmar / Remarcar), que o cliente responde com um toque.
//
// BAILEYS_ENVIO_REAL=1 liga o envio de verdade (sem isso, so loga).

const { ProvedorWhatsApp } = require('./ProvedorWhatsApp');
const envioHumano = require('../../services/baileys/envioHumano');
const { previaDoTexto } = require('../../services/baileys/previaLink');

function digitosDe(para) {
  return String(para || '').replace(/\D/g, '');
}

class BaileysAdapter extends ProvedorWhatsApp {
  static get provedor() { return 'BAILEYS'; }

  get _envioReal() { return process.env.BAILEYS_ENVIO_REAL === '1'; }

  get _numeroProprio() {
    return String(this.socket?.user?.id || '').split(':')[0].split('@')[0] || 'desconhecido';
  }

  /**
   * @param {string} descricao  pra log
   * @param {string} para
   * @param {object|function} conteudo  payload do sock.sendMessage (ou fn(jid) => payload)
   * @param {{ tipo?: 'conversa'|'lembrete'|'campanha', textoParaDigitar?: string }} [opcoes]
   */
  async _enviar(descricao, para, conteudo, { tipo = 'conversa', textoParaDigitar = '' } = {}) {
    if (!this._envioReal || this.modo !== 'live') {
      console.log('[baileys:DRY_RUN]', descricao);
      return { ok: true, simulado: true };
    }
    if (!this.socket) return { ok: false, simulado: false, erro: 'Sessão WhatsApp Web não conectada.' };

    const ehJid = String(para || '').includes('@');
    const digitos = digitosDe(para);
    if (!ehJid && digitos.length < 10) return { ok: false, simulado: false, erro: 'Telefone inválido.' };
    const numero = this._numeroProprio;

    try {
      // LID do contato (a conversa que o celular do negocio mostra) ou o
      // numero no formato que o WhatsApp reconhece (com ou sem o 9).
      const jid = await envioHumano.resolverDestino(this.socket, para);
      if (!jid) {
        return { ok: false, simulado: false, erro: 'Esse número não tem WhatsApp.', codigo: 'SEM_WHATSAPP' };
      }
      if (typeof conteudo === 'function') conteudo = conteudo(jid);
      await envioHumano.aguardarVez(numero, tipo);
      await envioHumano.simularDigitacao(this.socket, jid, textoParaDigitar);
      const resultado = await this.socket.sendMessage(jid, conteudo);
      await envioHumano.registrarResultado(numero, true);
      return { ok: true, simulado: false, idMensagem: resultado?.key?.id || null, mensagem: resultado };
    } catch (erro) {
      await envioHumano.registrarResultado(numero, false);
      console.error('[baileys] envio falhou', erro?.message);
      return { ok: false, simulado: false, erro: erro?.message || 'falha no envio' };
    }
  }

  async enviarTexto({ para, texto, tipo = 'conversa' }) {
    const final = tipo === 'campanha' ? envioHumano.variarTexto(texto) : texto;
    // Link público nosso: prévia com o nome e o logo da loja (não do Sellergy).
    const linkPreview = this._envioReal && this.modo === 'live' ? await previaDoTexto(final) : undefined;
    const conteudo = linkPreview ? { text: final, linkPreview } : { text: final };
    return this._enviar(`texto -> ${para}`, para, conteudo, { tipo, textoParaDigitar: final });
  }

  enviarDocumento({ para, link, filename, caption, tipo = 'conversa' }) {
    return this._enviar(`documento -> ${para}`, para,
      { document: { url: link }, fileName: filename, caption, mimetype: 'application/pdf' },
      { tipo, textoParaDigitar: caption || '' });
  }

  enviarImagem({ para, link, legenda, tipo = 'conversa' }) {
    const final = tipo === 'campanha' ? envioHumano.variarTexto(legenda) : legenda;
    return this._enviar(`imagem -> ${para}`, para, { image: { url: link }, caption: final }, { tipo, textoParaDigitar: final || '' });
  }

  /**
   * Enquete de escolha unica. Devolve tambem a mensagem enviada (com o
   * messageSecret) — quem chama guarda pra conseguir ler o voto depois.
   */
  enviarEnquete({ para, pergunta, opcoes, tipo = 'lembrete' }) {
    return this._enviar(`enquete -> ${para}`, para,
      { poll: { name: pergunta, values: opcoes, selectableCount: 1 } },
      { tipo, textoParaDigitar: pergunta });
  }

  /**
   * Foto, video, GIF, audio, mensagem de voz, documento ou figurinha a partir
   * do arquivo (Buffer). Voz vai como "bolinha" (ptt).
   */
  enviarMidia({ para, tipo, buffer, mime, nome, legenda, segundos, tipoEnvio = 'conversa' }) {
    const montar = {
      IMAGEM: () => ({ image: buffer, caption: legenda || undefined, mimetype: mime }),
      VIDEO: () => ({ video: buffer, caption: legenda || undefined, mimetype: mime }),
      GIF: () => ({ video: buffer, caption: legenda || undefined, gifPlayback: true, mimetype: mime }),
      AUDIO: () => ({ audio: buffer, mimetype: mime, ptt: false, seconds: segundos || undefined }),
      VOZ: () => ({ audio: buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true, seconds: segundos || undefined }),
      DOCUMENTO: () => ({ document: buffer, mimetype: mime || 'application/octet-stream', fileName: nome || 'arquivo', caption: legenda || undefined }),
      FIGURINHA: () => ({ sticker: buffer, mimetype: mime || 'image/webp' }),
    }[tipo];
    if (!montar) return Promise.resolve({ ok: false, erro: `Tipo de mídia não suportado: ${tipo}` });
    return this._enviar(`${tipo.toLowerCase()} -> ${para}`, para, montar(), { tipo: tipoEnvio, textoParaDigitar: legenda || '' });
  }

  /** Reacao com emoji (emoji vazio tira a reacao). */
  enviarReacao({ para, alvoId, emoji, deMim = false }) {
    return this._enviar(`reacao -> ${para}`, para, (jid) => ({ react: { text: emoji || '', key: { remoteJid: jid, id: alvoId, fromMe: deMim } } }));
  }

  async enviarTemplate() {
    throw Object.assign(new Error('Templates HSM não existem no WhatsApp Web.'), {
      status: 501, codigo: 'BAILEYS_TEMPLATE_INDISPONIVEL',
    });
  }
}

module.exports = BaileysAdapter;
