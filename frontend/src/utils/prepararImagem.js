// Antes de subir uma imagem: o servidor so aceita JPEG, PNG e WebP de
// verdade (confere o conteudo, nao a extensao). Muita foto baixada da
// internet vem em AVIF com nome .jpg/.png, e do iPhone vem HEIC. Se o
// navegador consegue abrir, convertemos aqui pra WebP (mantem transparencia).

const LADO_MAX = 3000;

export async function formatoReal(arquivo) {
  const b = new Uint8Array(await arquivo.slice(0, 12).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  const txt = String.fromCharCode(...b);
  if (txt.startsWith('RIFF') && txt.slice(8, 12) === 'WEBP') return 'webp';
  return null;
}

function carregar(arquivo) {
  return new Promise((ok, falha) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('erro')); };
    img.src = url;
  });
}

const paraBlob = (canvas, tipo, qualidade) => new Promise((ok) => canvas.toBlob(ok, tipo, qualidade));

/** Devolve o proprio arquivo (JPEG/PNG/WebP) ou um WebP convertido. Lanca Error com mensagem pro usuario. */
export async function prepararImagem(arquivo) {
  if (!arquivo) throw new Error('Selecione uma imagem.');
  if (await formatoReal(arquivo)) return arquivo;
  let img;
  try {
    img = await carregar(arquivo);
  } catch {
    throw new Error('Não conseguimos abrir essa imagem. Salve como JPG ou PNG e tente de novo.');
  }
  const escala = Math.min(1, LADO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * escala));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * escala));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  let blob = await paraBlob(canvas, 'image/webp', 0.9);
  if (!blob || blob.type !== 'image/webp') blob = await paraBlob(canvas, 'image/png');
  if (!blob) throw new Error('Não conseguimos converter essa imagem. Salve como JPG ou PNG e tente de novo.');
  const ext = blob.type === 'image/webp' ? 'webp' : 'png';
  const nome = (arquivo.name || 'imagem').replace(/\.[^.]+$/, '') + '.' + ext;
  return new File([blob], nome, { type: blob.type });
}
