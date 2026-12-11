// Modelo unico dos e-mails do Sellergy pro dono do negocio (avisos do plano,
// boas-vindas, comprovante, resumo do caixa). PURO: recebe o conteudo e
// devolve { assunto, html, texto }. HTML em tabelas e estilo inline, que e o
// que Gmail, Outlook e celular respeitam.

const { esc } = require('./email');

const VERDE = '#136F4D';
const TINTA = '#16211B';
const TEXTO = '#3D4842';
const SUAVE = '#6B7670';
const LINHA = '#E8ECE7';
const FUNDO = '#F3F5F2';

// Cor e simbolo do selo redondo acima do titulo.
const TONS = {
  sucesso: { fundo: '#E3F4EC', cor: '#136F4D', simbolo: '&#10003;' },
  alerta: { fundo: '#FDF1DE', cor: '#A45B07', simbolo: '!' },
  erro: { fundo: '#FBE6E4', cor: '#B3261E', simbolo: '&#10005;' },
  info: { fundo: '#E7EFF9', cor: '#1F5FA8', simbolo: 'i' },
};

function baseUrlApp() {
  return (process.env.APP_URL_PUBLICA || process.env.VITE_URL_PUBLICA || 'http://localhost:5173').replace(/\/$/, '');
}

/**
 * @param {object} c
 * @param {string} c.assunto
 * @param {string} [c.marca]      nome ao lado do logo (padrao "Sellergy Cloud")
 * @param {string} [c.selo]       etiqueta curta acima do titulo
 * @param {'sucesso'|'alerta'|'erro'|'info'} [c.tom]  icone redondo acima do titulo
 * @param {string} c.titulo
 * @param {string} [c.destaque]   numero grande (ex.: R$ 1.234,00)
 * @param {string} [c.saudacao]   ex.: "Olá, Studio Ana!"
 * @param {string[]} [c.paragrafos]
 * @param {Array<{titulo?:string, linhas:Array<[string,string]>}>} [c.blocos]  tabelas rotulo/valor
 * @param {{texto:string, link:string}} [c.botao]
 * @param {Array<{texto:string, link:string}>} [c.links]  links discretos abaixo do botao
 * @param {string} [c.rodape]
 */
function montarEmail(c) {
  const paragrafos = (c.paragrafos || []).filter(Boolean);
  const blocos = (c.blocos || []).filter((b) => b && Array.isArray(b.linhas) && b.linhas.length > 0);
  const links = (c.links || []).filter((l) => l && l.link);
  const tom = TONS[c.tom] || null;
  const base = baseUrlApp();
  const marca = c.marca || 'Sellergy Cloud';
  const agora = c.data ? new Date(c.data) : new Date();
  const ano = agora.getFullYear();
  const dataExtenso = agora.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' });

  const htmlTom = tom ? `
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px;"><tr>
            <td width="44" height="44" align="center" valign="middle" style="width:44px;height:44px;border-radius:22px;background:${tom.fundo};color:${tom.cor};font-size:20px;font-weight:700;line-height:44px;">${tom.simbolo}</td>
          </tr></table>` : '';

  const htmlBlocos = blocos.map((b) => `
        <tr><td colspan="2" style="padding:24px 40px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAFBF9;border:1px solid ${LINHA};border-radius:10px;">
            ${b.titulo ? `<tr><td colspan="2" style="padding:14px 18px 4px;font-size:11px;font-weight:700;color:${SUAVE};letter-spacing:.8px;">${esc(String(b.titulo).toUpperCase())}</td></tr>` : ''}
            ${b.linhas.map(([rotulo, valor], i) => `
            <tr>
              <td style="padding:11px 18px;${i > 0 ? `border-top:1px solid ${LINHA};` : ''}font-size:14px;color:${SUAVE};">${esc(rotulo)}</td>
              <td style="padding:11px 18px;${i > 0 ? `border-top:1px solid ${LINHA};` : ''}font-size:14px;font-weight:600;color:${TINTA};text-align:right;">${esc(valor)}</td>
            </tr>`).join('')}
          </table>
        </td></tr>`).join('');

  const htmlBotao = c.botao?.link ? `
        <tr><td colspan="2" style="padding:28px 40px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="border-radius:8px;background:${VERDE};">
              <a href="${esc(c.botao.link)}" style="display:inline-block;padding:13px 28px;font-size:15px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:8px;">${esc(c.botao.texto || 'Abrir o Sellergy')}</a>
            </td>
          </tr></table>
        </td></tr>` : '';

  const htmlLinks = links.length ? `
        <tr><td colspan="2" style="padding:16px 40px 0;font-size:14px;line-height:1.6;">
          ${links.map((l) => `<a href="${esc(l.link)}" style="color:${VERDE};font-weight:600;text-decoration:none;">${esc(l.texto)} &rarr;</a>`).join('<br>')}
        </td></tr>` : '';

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${esc(c.assunto)}</title>
</head>
<body style="margin:0;padding:0;background:${FUNDO};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(paragrafos[0] || c.titulo)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${FUNDO};">
    <tr><td align="center" style="padding:40px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#FFFFFF;border:1px solid ${LINHA};border-radius:12px;">
        <tr><td style="padding:28px 40px 24px;border-bottom:1px solid ${LINHA};">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td valign="middle"><img src="${esc(`${base}/logo-sellergy.png`)}" width="28" height="28" alt="" style="display:block;border:0;border-radius:7px;"></td>
            <td valign="middle" style="padding-left:10px;font-size:15px;font-weight:700;color:${TINTA};">${esc(marca)}</td>
          </tr></table>
        </td><td align="right" valign="middle" style="padding:28px 40px 24px 0;border-bottom:1px solid ${LINHA};font-size:13px;color:${SUAVE};white-space:nowrap;">${esc(dataExtenso)}</td></tr>
        <tr><td colspan="2" style="padding:36px 40px 0;">${htmlTom}
          ${c.selo ? `<p style="margin:0 0 8px;font-size:12px;font-weight:700;color:${SUAVE};letter-spacing:.8px;">${esc(String(c.selo).toUpperCase())}</p>` : ''}
          <h1 style="margin:0;font-size:24px;line-height:1.3;font-weight:700;color:${TINTA};letter-spacing:-.3px;">${esc(c.titulo)}</h1>
          ${c.destaque ? `<p style="margin:10px 0 0;font-size:36px;line-height:1.1;font-weight:800;color:${TINTA};letter-spacing:-.5px;">${esc(c.destaque)}</p>` : ''}
          ${c.saudacao ? `<p style="margin:24px 0 0;font-size:15px;line-height:1.65;color:${TEXTO};">${esc(c.saudacao)}</p>` : ''}
          ${paragrafos.map((p, i) => `<p style="margin:${i === 0 && !c.saudacao ? '24px' : '10px'} 0 0;font-size:15px;line-height:1.65;color:${TEXTO};">${esc(p)}</p>`).join('')}
        </td></tr>${htmlBlocos}${htmlBotao}${htmlLinks}
        <tr><td colspan="2" style="padding:36px 40px 32px;">
          <p style="margin:0;font-size:14px;line-height:1.65;color:${TEXTO};">Abraços,<br><strong style="color:${TINTA};">Equipe Sellergy Cloud</strong></p>
        </td></tr>
        <tr><td colspan="2" style="padding:18px 40px;background:#FAFBF9;border-top:1px solid ${LINHA};border-radius:0 0 12px 12px;font-size:13px;line-height:1.6;color:${SUAVE};">
          Precisa de ajuda? Fale com o suporte pelo sistema ou acesse a <a href="https://ajuda.sellergycloud.com" style="color:${VERDE};text-decoration:none;font-weight:600;">Central de Ajuda</a>.
        </td></tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
        <tr><td style="padding:22px 8px 0;font-size:12px;line-height:1.6;color:#98A29C;text-align:center;">
          ${c.rodape ? `${esc(c.rodape)}<br>` : ''}
          &copy; ${ano} Sellergy Cloud &middot; <a href="${esc(base)}" style="color:#98A29C;text-decoration:underline;">sellergycloud.com</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const texto = [
    c.titulo + (c.destaque ? `: ${c.destaque}` : ''),
    ...(c.saudacao ? ['', c.saudacao] : []),
    ...paragrafos,
    ...blocos.flatMap((b) => ['', ...(b.titulo ? [`${b.titulo}:`] : []), ...b.linhas.map(([r, v]) => `${r}: ${v}`)]),
    ...(c.botao?.link ? ['', `${c.botao.texto || 'Abrir o Sellergy'}: ${c.botao.link}`] : []),
    ...links.map((l) => `${l.texto}: ${l.link}`),
    '', 'Abraços,', 'Equipe Sellergy Cloud',
    '', 'Precisa de ajuda? Fale com o suporte pelo sistema ou acesse https://ajuda.sellergycloud.com',
    ...(c.rodape ? ['', c.rodape] : []),
  ].join('\n');

  return { assunto: c.assunto, html, texto };
}

/**
 * Tira os links soltos do texto de um aviso ("Recibo: https://...") e devolve
 * os paragrafos limpos + os links com um nome legivel. PURA.
 */
function separarLinks(mensagem) {
  const paragrafos = [];
  const links = [];
  for (const linha of String(mensagem || '').split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
    const m = linha.match(/https?:\/\/\S+/);
    if (!m) { paragrafos.push(linha); continue; }
    const url = m[0].replace(/[.,;)]+$/, '');
    const antes = linha.slice(0, m.index).replace(/[:\s]+$/, '').trim();
    const rotulo = /recibo/i.test(antes) ? 'Ver recibo'
      : /pag|pix|boleto|cart/i.test(antes) ? 'Pagar agora'
        : 'Abrir link';
    // Frase antes do link continua no texto, sem o "Recibo:" solto.
    if (antes && !/^(recibo|link|pague aqui|pague por aqui|pagar)$/i.test(antes)) paragrafos.push(antes.endsWith('.') ? antes : `${antes}.`);
    links.push({ texto: rotulo, link: url });
  }
  return { paragrafos, links };
}

module.exports = { montarEmail, baseUrlApp, separarLinks };
