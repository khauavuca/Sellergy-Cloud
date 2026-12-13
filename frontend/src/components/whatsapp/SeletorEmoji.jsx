// Botão 😊 do campo da conversa: emojis (vão pro texto), figurinhas e GIFs
// salvos (enviam na hora). Figurinha recebida é salva pelo botão da própria
// mensagem; aqui também dá pra criar uma a partir de imagem do computador.
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Plus, Smile, Trash2 } from 'lucide-react';
import api from '../../services/api';
import { IconButton, useToast } from '../ui';

const EMOJIS = {
  Carinhas: '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😜 🤪 😎 🤩 🥳 😏 😌 😴 🤔 🤗 🤭 🫡 😐 😶 🙄 😬 😮 😲 🥺 😢 😭 😤 😡 🤯 😳 🥵 🥶 😱 🤒 🤧 😷',
  Gestos: '👍 👎 👌 🤌 ✌️ 🤞 🤝 🙏 👏 🙌 👋 💪 👊 ✋ 🫶 👉 👈 ☝️ 👇 🤙',
  Corações: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💕 💖 💗 💓 💞 💯 ✨ 🔥 ⭐ 🌟 💥 🎉 🎊 🎁',
  Coisas: '✅ ❌ ⚠️ ❓ ❗ 📌 📍 📅 ⏰ 🕐 📞 📱 💬 📦 🛒 🛍️ 💳 💰 💵 🧾 🏷️ 🚚 🛵 🏪 💇 💅 💄 🦷 💆 🧴 👗 👟 👜 🍔 🍕 ☕ 🎂 🌸 🌹',
};

const urlFigurinha = (id) => `${api.defaults.baseURL}/conversas/figurinhas/${id}/arquivo`;

export default function SeletorEmoji({ desabilitado, onEmoji, onEnviarArquivo }) {
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const [aba, setAba] = useState('emoji');
  const [figurinhas, setFigurinhas] = useState(null);
  const [enviando, setEnviando] = useState(null);
  const ref = useRef(null);
  const entrada = useRef(null);

  useEffect(() => {
    if (!aberto) return undefined;
    const fechar = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    const esc = (e) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fechar);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fechar); document.removeEventListener('keydown', esc); };
  }, [aberto]);

  useEffect(() => {
    if (!aberto || aba === 'emoji' || figurinhas) return;
    api.get('/conversas/figurinhas').then((r) => setFigurinhas(r.data.figurinhas || [])).catch(() => setFigurinhas([]));
  }, [aberto, aba, figurinhas]);

  const enviar = async (f) => {
    if (enviando) return;
    setEnviando(f.id);
    try {
      const r = await api.get(`/conversas/figurinhas/${f.id}/arquivo`, { responseType: 'blob' });
      const blob = r.data;
      const ext = f.tipo === 'GIF' ? 'mp4' : 'webp';
      await onEnviarArquivo(new File([blob], `${f.tipo === 'GIF' ? 'gif' : 'figurinha'}.${ext}`, { type: blob.type }), { tipo: f.tipo });
      setAberto(false);
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível enviar.');
    } finally {
      setEnviando(null);
    }
  };

  const apagar = async (f) => {
    try {
      await api.delete(`/conversas/figurinhas/${f.id}`);
      setFigurinhas((l) => l.filter((x) => x.id !== f.id));
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível apagar.');
    }
  };

  const criar = async (file) => {
    if (!file) return;
    const dados = new FormData();
    dados.append('arquivo', file, file.name);
    try {
      const r = await api.post('/conversas/figurinhas/upload', dados);
      setFigurinhas((l) => [r.data.figurinha, ...(l || [])]);
      toast.success('Figurinha criada.');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível criar a figurinha.');
    }
  };

  const lista = (figurinhas || []).filter((f) => (aba === 'gif' ? f.tipo === 'GIF' : f.tipo === 'FIGURINHA'));

  return (
    <div ref={ref} className="relative flex-none">
      <IconButton icon={Smile} ariaLabel="Emoji, figurinha e GIF" disabled={desabilitado} onClick={() => setAberto((v) => !v)} />
      {aberto && (
        <div role="dialog" aria-label="Emoji, figurinhas e GIFs"
          className="absolute bottom-12 left-0 z-50 w-[320px] max-w-[calc(100vw-24px)] h-[340px] flex flex-col rounded-xl border border-[var(--border-main)] bg-[var(--bg-elevated)] shadow-[var(--shadow-lg)]">
          <div role="tablist" className="flex gap-1 p-1.5 border-b border-[var(--border-subtle)]">
            {[['emoji', 'Emoji'], ['figurinha', 'Figurinhas'], ['gif', 'GIFs']].map(([v, r]) => (
              <button key={v} type="button" role="tab" aria-selected={aba === v} onClick={() => setAba(v)}
                className={clsx('flex-1 h-7 rounded-md text-xs font-semibold', aba === v ? 'bg-[var(--bg-subtle)] text-[var(--text-main)]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]')}>
                {r}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2">
            {aba === 'emoji' && Object.entries(EMOJIS).map(([grupo, texto]) => (
              <div key={grupo} className="mb-2">
                <div className="text-[11px] font-semibold text-[var(--text-muted)] px-1 mb-1">{grupo}</div>
                <div className="grid grid-cols-8 gap-0.5">
                  {texto.split(' ').map((e) => (
                    <button key={e} type="button" onClick={() => onEmoji(e)} aria-label={e}
                      className="text-xl leading-none h-9 rounded hover:bg-[var(--bg-subtle)]">{e}</button>
                  ))}
                </div>
              </div>
            ))}

            {aba !== 'emoji' && (figurinhas === null ? (
              <p className="text-xs text-[var(--text-muted)] p-2">Carregando…</p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {aba === 'figurinha' && (
                  <button type="button" onClick={() => entrada.current?.click()}
                    className="aspect-square rounded-lg border border-dashed border-[var(--border-strong)] grid place-items-center text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]">
                    <span className="flex flex-col items-center gap-1"><Plus size={18} aria-hidden="true" />Criar de imagem</span>
                  </button>
                )}
                {lista.map((f) => (
                  <div key={f.id} className="relative group aspect-square">
                    <button type="button" onClick={() => enviar(f)} disabled={Boolean(enviando)}
                      aria-label={f.tipo === 'GIF' ? 'Enviar GIF' : 'Enviar figurinha'}
                      className={clsx('w-full h-full rounded-lg grid place-items-center hover:bg-[var(--bg-subtle)] overflow-hidden', enviando === f.id && 'opacity-50')}>
                      {f.tipo === 'GIF'
                        ? <video src={urlFigurinha(f.id)} autoPlay loop muted playsInline className="max-w-full max-h-full" />
                        : <img src={urlFigurinha(f.id)} alt="" loading="lazy" className="max-w-full max-h-full object-contain" />}
                    </button>
                    <button type="button" onClick={() => apagar(f)} aria-label="Apagar dos salvos"
                      className="absolute top-0.5 right-0.5 w-6 h-6 rounded-md grid place-items-center bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--danger-text)] opacity-0 group-hover:opacity-100 focus:opacity-100">
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </div>
                ))}
                {!lista.length && aba === 'gif' && (
                  <p className="col-span-3 text-xs text-[var(--text-muted)] p-2 leading-relaxed">
                    Nenhum GIF salvo. Quando o cliente mandar um GIF, use “Salvar” embaixo dele para guardar aqui.
                  </p>
                )}
                {!lista.length && aba === 'figurinha' && (
                  <p className="col-span-2 text-xs text-[var(--text-muted)] p-1 leading-relaxed">
                    Use “Salvar” embaixo de uma figurinha recebida, ou crie uma a partir de imagem.
                  </p>
                )}
              </div>
            ))}
          </div>
          <input ref={entrada} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" tabIndex={-1}
            onChange={(e) => { criar(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      )}
    </div>
  );
}
