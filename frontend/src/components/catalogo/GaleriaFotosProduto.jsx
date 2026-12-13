import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Star, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import catalogoService from '../../services/catalogoService';
import { prepararImagem } from '../../utils/prepararImagem';

const TIPOS_ESCOLHA = 'image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp';
const TAMANHO_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Fotos do produto na loja: a primeira e a principal (capa). Envia varias de
 * uma vez, apaga e troca a principal. Cada acao grava na hora.
 */
export default function GaleriaFotosProduto({ produtoId }) {
  const [fotos, setFotos] = useState(null);
  const [maximo, setMaximo] = useState(8);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  const input = useRef(null);

  useEffect(() => {
    let vivo = true;
    catalogoService.listarFotos(produtoId)
      .then((d) => { if (vivo) { setFotos(d.fotos); setMaximo(d.maximo || 8); } })
      .catch(() => { if (vivo) { setFotos([]); setErro('Não foi possível carregar as fotos.'); } });
    return () => { vivo = false; };
  }, [produtoId]);

  const msg = (e, padrao) => e?.response?.data?.erro || e?.message || padrao;

  const enviar = async (arquivos) => {
    const lista = [...arquivos].slice(0, Math.max(0, maximo - (fotos?.length || 0)));
    if (!lista.length) return;
    setErro(null);
    setOcupado(true);
    try {
      for (const original of lista) {
        const f = await prepararImagem(original);
        if (f.size > TAMANHO_MAX_BYTES) throw new Error(`"${original.name}" passa de 5 MB.`);
        const d = await catalogoService.enviarFoto(produtoId, f);
        setFotos(d.fotos);
      }
    } catch (e) {
      setErro(msg(e, 'Erro ao enviar a foto.'));
    } finally {
      setOcupado(false);
      if (input.current) input.current.value = '';
    }
  };

  const acao = async (fn, padrao) => {
    setErro(null);
    setOcupado(true);
    try { setFotos((await fn()).fotos); } catch (e) { setErro(msg(e, padrao)); } finally { setOcupado(false); }
  };

  if (fotos === null) {
    return <div className="flex items-center gap-2 text-sm text-[var(--text-muted)]"><Loader2 size={14} className="animate-spin" />Carregando fotos…</div>;
  }
  const cabe = fotos.length < maximo;

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide text-[var(--text-secondary)]">Fotos do produto na loja</p>
        <p className="text-xs text-[var(--text-muted)] tabular-nums">{fotos.length} de {maximo}</p>
      </div>
      <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
        {fotos.map((url, i) => (
          <div key={url} className={clsx('relative aspect-square rounded-xl overflow-hidden border bg-[var(--bg-subtle)]', i === 0 ? 'border-[var(--primary)] border-2' : 'border-[var(--border-main)]')}>
            <img src={url} alt={i === 0 ? 'Foto principal' : `Foto ${i + 1}`} className="w-full h-full object-cover" />
            {i === 0 && <span className="absolute left-1 top-1 rounded-md bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-semibold text-white">Principal</span>}
            <div className="absolute right-1 bottom-1 flex gap-1">
              {i > 0 && (
                <button type="button" disabled={ocupado} title="Usar como principal" aria-label="Usar como principal"
                  onClick={() => acao(() => catalogoService.fotoPrincipal(produtoId, i), 'Erro ao trocar a principal.')}
                  className="w-7 h-7 grid place-items-center rounded-full bg-white/90 text-neutral-800 shadow disabled:opacity-50">
                  <Star size={14} />
                </button>
              )}
              <button type="button" disabled={ocupado} title="Apagar foto" aria-label="Apagar foto"
                onClick={() => acao(() => catalogoService.apagarFoto(produtoId, i), 'Erro ao apagar a foto.')}
                className="w-7 h-7 grid place-items-center rounded-full bg-white/90 text-red-600 shadow disabled:opacity-50">
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
        {cabe && (
          <button type="button" disabled={ocupado} onClick={() => input.current?.click()}
            className="aspect-square rounded-xl border-2 border-dashed border-[var(--border-main)] grid place-items-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] disabled:opacity-60">
            <span className="flex flex-col items-center gap-1 text-[11px] font-medium">
              {ocupado ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={18} />}
              {ocupado ? 'Enviando…' : 'Adicionar'}
            </span>
          </button>
        )}
      </div>
      <input ref={input} type="file" accept={TIPOS_ESCOLHA} multiple className="hidden" onChange={(e) => enviar(e.target.files)} />
      <p className="text-xs text-[var(--text-muted)]">A foto com a estrela vira a principal (capa na loja). Dá pra escolher várias de uma vez.</p>
      {erro && <p className="text-xs text-red-600">{erro}</p>}
    </div>
  );
}
