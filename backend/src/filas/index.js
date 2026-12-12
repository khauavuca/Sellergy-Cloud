// Infra de filas BullMQ (esqueleto pós-pivô ERP-first).
//
// A execução de fluxo do bot-vendedor foi removida na limpeza do pivô. Esta
// camada permanece como base para os jobs do ERP que entram nas próximas fases:
// lembrete de agendamento, disparo de campanha, emissão fiscal, conciliação de
// pagamento e expiração de cobrança (ver erp-arquitetura-e-operacao.md §8.4).
//
// Para adicionar um job: crie a Queue aqui, registre o consumidor no worker.js
// e exporte os helpers de enfileiramento.

const IORedis = require('ioredis');
const { Queue } = require('bullmq');

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

// Producer e Worker exigem opcoes de connection diferentes:
//  - Producer: aceita defaults
//  - Worker  : exige `maxRetriesPerRequest: null` (BullMQ usa BLOCKING commands)
//
// Toda conexao sai com listener de 'error': sem ele, uma queda do Redis vira
// excecao nao tratada e derruba o processo (API ou worker). O ioredis segue
// reconectando sozinho; o log e limitado a 1 a cada 30 s por processo.
let ultimoErroRedis = 0;
function logarErroRedis(err) {
  const agora = Date.now();
  if (agora - ultimoErroRedis < 30_000) return;
  ultimoErroRedis = agora;
  console.error('[redis] conexao com problema (reconectando):', err?.message || err);
}

function criarConexaoRedis({ paraWorker = false } = {}) {
  const conexao = new IORedis(REDIS_URL, {
    maxRetriesPerRequest: paraWorker ? null : 3,
    enableReadyCheck: !paraWorker,
    lazyConnect: false,
  });
  conexao.on('error', logarErroRedis);
  return conexao;
}

// ==========================================
// CAMPANHA-DISPARO — 1 job por lead (nao por campanha inteira), pra falha de
// 1 envio nao travar nem repetir os outros. Consumidor registrado em
// worker.js; logica de envio em services/campanhaService.js.
// ==========================================
const NOME_FILA_CAMPANHA = 'campanha-disparo';

let filaCampanhaDisparo = null;
function obterFilaCampanhaDisparo() {
  if (!filaCampanhaDisparo) {
    filaCampanhaDisparo = new Queue(NOME_FILA_CAMPANHA, {
      connection: criarConexaoRedis(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });
    filaCampanhaDisparo.on('error', logarErroRedis);
  }
  return filaCampanhaDisparo;
}

// jobId = campanhaEnvioId -> BullMQ ignora tentativa de re-enfileirar o mesmo
// envio enquanto o job anterior ainda esta pendente/ativo (idempotencia).
async function enfileirarEnvioCampanha(campanhaEnvioId) {
  await obterFilaCampanhaDisparo().add('enviar', { campanhaEnvioId }, { jobId: campanhaEnvioId });
}

// ==========================================
// CAMPANHA-DISPARO-BAILEYS — fila PROPRIA (nao a de cima), pra poder ter um
// espacamento MUITO mais conservador entre envios do que a Meta precisa.
// BullMQ so aceita 1 limiter por Worker, entao "usar a mesma fila com uma
// regra diferente" nao existe — precisa ser uma fila separada mesmo.
// O espacamento NAO e decidido aqui: cada job, na hora de rodar, pede a vez
// ao "envio humano" (services/baileys/envioHumano.js), que aplica cota
// diaria com aquecimento do numero, horario comercial e intervalo aleatorio
// entre mensagens. Se nao e a vez, o job volta pra fila com o atraso certo.
// ==========================================
const NOME_FILA_CAMPANHA_BAILEYS = 'campanha-disparo-baileys';

let filaCampanhaDisparoBaileys = null;
function obterFilaCampanhaDisparoBaileys() {
  if (!filaCampanhaDisparoBaileys) {
    filaCampanhaDisparoBaileys = new Queue(NOME_FILA_CAMPANHA_BAILEYS, {
      connection: criarConexaoRedis(),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });
    filaCampanhaDisparoBaileys.on('error', logarErroRedis);
  }
  return filaCampanhaDisparoBaileys;
}

async function enfileirarEnvioCampanhaBaileys(campanhaEnvioId) {
  await obterFilaCampanhaDisparoBaileys().add('enviar', { campanhaEnvioId }, { jobId: campanhaEnvioId });
}

// ==========================================
// AVISO-PLATAFORMA — WhatsApp do proprio Sellergy pros clientes (fatura,
// pagamento confirmado, teste acabando). Quem gera o aviso pode ser a API
// (webhook do Asaas), mas o socket do QR Code so existe no worker.
// ==========================================
const NOME_FILA_AVISO_PLATAFORMA = 'aviso-plataforma';

let filaAvisoPlataforma = null;
function obterFilaAvisoPlataforma() {
  if (!filaAvisoPlataforma) {
    filaAvisoPlataforma = new Queue(NOME_FILA_AVISO_PLATAFORMA, {
      connection: criarConexaoRedis(),
      defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 30_000 }, removeOnComplete: 200, removeOnFail: 200 },
    });
    filaAvisoPlataforma.on('error', logarErroRedis);
  }
  return filaAvisoPlataforma;
}

async function enfileirarAvisoPlataforma(clienteId, texto) {
  await obterFilaAvisoPlataforma().add('avisar', { clienteId, texto });
}

// ==========================================
// BAILEYS-COMANDO — backend (rota HTTP) -> worker (onde a conexao vive de
// verdade). O worker so tem 1 instancia hoje.
//
// SEM jobId fixo de proposito: um jobId deterministico (ex: `conectar-<botId>`)
// parecia uma boa ideia pra evitar 2 comandos empilhados por clique duplo, mas
// o BullMQ nunca reprocessa um job com um ID que ja rodou antes (sucesso OU
// falha) — um job "conectar" que falhou uma vez ficaria bloqueando TODA
// tentativa seguinte pro mesmo bot, silenciosamente (o botao "Conectar"
// pareceria nao fazer nada, sem nenhum log de erro). A protecao contra
// clique duplo real ja existe no lugar certo — gerenciadorConexao.js checa o
// ESTADO da conexao em memoria (`conexoes.has(botId)`), nao "ja tentei uma
// vez", entao permite retry depois de falha sem risco de duplicar conexao viva.
// removeOnComplete/removeOnFail baixos: e so um comando de disparo, nao
// precisa reter historico.
// Consumidor registrado em worker.js; logica em services/baileys/.
// ==========================================
const NOME_FILA_BAILEYS_COMANDO = 'baileys-comando';

let filaBaileysComando = null;
function obterFilaBaileysComando() {
  if (!filaBaileysComando) {
    filaBaileysComando = new Queue(NOME_FILA_BAILEYS_COMANDO, {
      connection: criarConexaoRedis(),
      defaultJobOptions: { attempts: 1, removeOnComplete: 20, removeOnFail: 20 },
    });
    filaBaileysComando.on('error', logarErroRedis);
  }
  return filaBaileysComando;
}

async function enfileirarComandoBaileys(acao, botId, dados = {}) {
  await obterFilaBaileysComando().add(acao, { ...dados, acao, botId });
}

// ==========================================
// WHATSAPP-TENANT — mensagem do numero do NEGOCIO pro cliente final, gerada
// na API (oferta de encaixe, Pix do pedido, convite...). Envio no worker.
// ==========================================
const NOME_FILA_WHATSAPP_TENANT = 'whatsapp-tenant';

let filaWhatsappTenant = null;
function obterFilaWhatsappTenant() {
  if (!filaWhatsappTenant) {
    filaWhatsappTenant = new Queue(NOME_FILA_WHATSAPP_TENANT, {
      connection: criarConexaoRedis(),
      defaultJobOptions: { attempts: 4, backoff: { type: 'exponential', delay: 20_000 }, removeOnComplete: 500, removeOnFail: 500 },
    });
    filaWhatsappTenant.on('error', logarErroRedis);
  }
  return filaWhatsappTenant;
}

async function enfileirarMensagemTenant(msg) {
  await obterFilaWhatsappTenant().add('enviar', msg);
}

// Fecha as filas/conexões no shutdown.
async function fecharFilas() {
  if (filaCampanhaDisparo) await filaCampanhaDisparo.close();
  if (filaCampanhaDisparoBaileys) await filaCampanhaDisparoBaileys.close();
  if (filaBaileysComando) await filaBaileysComando.close();
  if (filaAvisoPlataforma) await filaAvisoPlataforma.close();
  if (filaWhatsappTenant) await filaWhatsappTenant.close();
}

module.exports = {
  criarConexaoRedis,
  fecharFilas,
  enfileirarEnvioCampanha,
  enfileirarEnvioCampanhaBaileys,
  enfileirarComandoBaileys,
  enfileirarAvisoPlataforma,
  enfileirarMensagemTenant,
  NOME_FILA_WHATSAPP_TENANT,
  NOME_FILA_AVISO_PLATAFORMA,
  NOME_FILA_CAMPANHA,
  NOME_FILA_CAMPANHA_BAILEYS,
  NOME_FILA_BAILEYS_COMANDO,
  REDIS_URL,
};
