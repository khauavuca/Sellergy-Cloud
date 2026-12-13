// Envio de e-mail da plataforma (SMTP da Hostinger).
//
// Variaveis no .env do servidor:
//   SMTP_HOST   smtp.hostinger.com
//   SMTP_PORT   465 (SSL) ou 587 (STARTTLS)
//   SMTP_USER   avisos@sellergycloud.com
//   SMTP_PASS   senha da caixa
//   SMTP_FROM   opcional, ex.: "Sellergy Cloud <avisos@sellergycloud.com>"
//
// Sem SMTP_HOST/USER/PASS o envio e ignorado (log), nunca derruba o fluxo.

let transporte = null;

function emailConfigurado() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function obterTransporte() {
  if (transporte) return transporte;
  const nodemailer = require('nodemailer');
  const porta = Number(process.env.SMTP_PORT) || 465;
  transporte = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: porta,
    secure: porta === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporte;
}

function remetente() {
  return process.env.SMTP_FROM || `Sellergy Cloud <${process.env.SMTP_USER}>`;
}

/** Envia um e-mail. Devolve { ok, motivo? }; nunca lanca. */
async function enviarEmail({ para, assunto, html, texto }) {
  if (!emailConfigurado()) return { ok: false, motivo: 'SEM_SMTP' };
  const destinos = (Array.isArray(para) ? para : [para]).filter(Boolean);
  if (destinos.length === 0) return { ok: false, motivo: 'SEM_DESTINO' };
  try {
    await obterTransporte().sendMail({ from: remetente(), to: destinos.join(', '), subject: assunto, html, text: texto });
    return { ok: true };
  } catch (e) {
    console.error('[email] falha ao enviar:', e?.message);
    return { ok: false, motivo: 'FALHA' };
  }
}

/** Escapa texto do usuario antes de por no HTML. */
function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = { enviarEmail, emailConfigurado, esc };
