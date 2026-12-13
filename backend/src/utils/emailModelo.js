// Modelo unico dos e-mails do Sellergy pro dono do negocio (avisos do plano,
// boas-vindas, comprovante, resumo do caixa). PURO: recebe o conteudo e
// devolve { assunto, html, texto }. HTML em tabelas e estilo inline, que e o
// que Gmail, Outlook e celular respeitam.

const { esc } = require('./email');

const VERDE = '#136F4D';
const TINTA = '#16211B';
const TEXTO = '#3D4842';
const SUAVE = '#6B7670';
const FUNDO = '#F3F5F2';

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
  const base = baseUrlApp();
  const marca = c.marca || 'Sellergy Cloud';
  const agora = c.data ? new Date(c.data) : new Date();
  const ano = agora.getFullYear();

  const empresa = {
    nome: process.env.EMPRESA_RAZAO_SOCIAL || 'Sellergy Cloud',
    cnpj: process.env.EMPRESA_CNPJ || '',
    email: process.env.EMPRESA_EMAIL || 'contato@sellergycloud.com',
    endereco: process.env.EMPRESA_ENDERECO || '',
  };

  // Dados no formato do recibo: "Rotulo: valor", um por linha.
  const htmlBlocos = blocos.map((b) => `
        <tr><td style="padding:6px 44px 0;">
          ${b.titulo ? `<p style="margin:14px 0 4px;font-size:13px;font-weight:700;color:${TINTA};">${esc(b.titulo)}</p>` : ''}
          ${b.linhas.map(([rotulo, valor]) => `<p style="margin:0;padding:7px 0;font-size:15px;line-height:1.5;color:${TEXTO};"><strong style="color:${TINTA};">${esc(rotulo)}:</strong> ${esc(valor)}</p>`).join('')}
        </td></tr>`).join('');

  const htmlLinks = links.length ? `
        <tr><td style="padding:14px 44px 0;font-size:15px;line-height:1.6;color:${TEXTO};">
          ${links.map((l) => `<a href="${esc(l.link)}" style="color:${VERDE};font-weight:600;text-decoration:underline;">${esc(l.texto)}</a>`).join(' &nbsp;·&nbsp; ')}
        </td></tr>` : '';

  const htmlBotao = c.botao?.link ? `
        <tr><td align="center" style="padding:30px 44px 6px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="border-radius:999px;background:${VERDE};">
              <a href="${esc(c.botao.link)}" style="display:inline-block;padding:14px 34px;font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:999px;">${esc(c.botao.texto || 'Abrir o Sellergy')}</a>
            </td>
          </tr></table>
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
<body style="margin:0;padding:0;background:${FUNDO};font-family:Arial,Helvetica,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(paragrafos[0] || c.titulo)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${FUNDO};">
    <tr><td style="height:8px;background:${VERDE};font-size:0;line-height:0;">&nbsp;</td></tr>
    <tr><td align="center" style="padding:24px 12px 40px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:6px;overflow:hidden;">
        <tr><td style="background:${VERDE};padding:26px 32px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td valign="middle"><img src="${esc(`${base}/logo-sellergy.png`)}" width="44" height="44" alt="" style="display:block;border:0;border-radius:10px;background:#FFFFFF;"></td>
            <td valign="middle" style="padding-left:14px;">
              <p style="margin:0;font-size:22px;font-weight:700;color:#FFFFFF;">${esc(marca)}</p>
              <p style="margin:4px 0 0;font-size:14px;font-weight:600;color:#CFEBDD;">${esc(empresa.cnpj ? `CNPJ ${empresa.cnpj}` : (c.selo || 'Gestão para clínicas e lojas'))}</p>
            </td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:28px 44px 0;">
          <h1 style="margin:0;padding-bottom:22px;border-bottom:1px solid #D9DDD8;font-size:21px;line-height:1.35;font-weight:700;color:${TINTA};text-align:center;">${esc(c.titulo)}${c.destaque ? ` - ${esc(c.destaque)}` : ''}</h1>
        </td></tr>
        <tr><td style="padding:22px 44px 0;">
          ${c.saudacao ? `<p style="margin:0 0 14px;font-size:15px;font-weight:700;color:${TINTA};">${esc(c.saudacao)}</p>` : ''}
          ${paragrafos.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${TEXTO};">${esc(p)}</p>`).join('')}
        </td></tr>${htmlBlocos}${htmlLinks}${htmlBotao}
        <tr><td style="padding:26px 44px 30px;font-size:14px;line-height:1.6;color:${SUAVE};">
          Ficou com dúvida? Fale com o suporte pelo sistema ou acesse a <a href="https://ajuda.sellergycloud.com" style="color:${VERDE};">Central de Ajuda</a>.
        </td></tr>
        <tr><td align="center" style="background:#F6F7F5;padding:24px 32px;font-size:13px;line-height:1.7;color:${TEXTO};text-align:center;">
          <strong style="color:${TINTA};">${esc(empresa.nome)}</strong><br>
          ${empresa.cnpj ? `${esc(empresa.cnpj)}<br>` : ''}
          <a href="mailto:${esc(empresa.email)}" style="color:${TEXTO};text-decoration:none;">${esc(empresa.email)}</a><br>
          ${empresa.endereco ? `${esc(empresa.endereco)}<br>` : ''}
          <a href="${esc(base)}" style="color:${VERDE};">sellergycloud.com</a>
        </td></tr>
      </table>
      <p style="max-width:600px;margin:16px auto 0;font-size:12px;line-height:1.6;color:#98A29C;text-align:center;">${c.rodape ? `${esc(c.rodape)} ` : ''}&copy; ${ano} ${esc(empresa.nome)}.</p>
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
