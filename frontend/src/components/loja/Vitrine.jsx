// Vitrine da loja online: abertura (capa com "Entrar"), barra fixa com logo,
// nome e sacola, categorias com banner e fileira de produtos, e o produto
// aberto em detalhe (fotos, descrição, opções). Visual suave de propósito.
import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { ShoppingBag, UserRound, Plus, Minus, X, ImageOff, ChevronRight } from 'lucide-react';
import { fmtBRL } from '../pedidos/util';
import { FONTES, useFonteGoogle } from '../visual/temaPublico';

const FOTO = { quadrada: 'aspect-square', retrato: 'aspect-[4/5]', paisagem: 'aspect-[4/3]' };

function Logo({ negocio, tamanho = 'w-9 h-9', className }) {
  return negocio.logo
    ? <img src={negocio.logo} alt="" className={clsx(tamanho, 'rounded-xl object-cover shrink-0', className)} />
    : <span aria-hidden="true" className={clsx(tamanho, 'rounded-xl grid place-items-center shrink-0 bg-[var(--primary)] text-[var(--text-on-primary)] text-xs font-bold', className)}>{negocio.nome.slice(0, 2).toUpperCase()}</span>;
}

/** Capa de abertura em tela cheia; some ao tocar em Entrar. */
export function Abertura({ negocio, ap, onEntrar }) {
  const fonte = FONTES[ap.fonteNome] || FONTES.padrao;
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[var(--primary)] text-white" role="dialog" aria-label={`Bem-vindo à ${negocio.nome}`}>
      {ap.capa && <img src={ap.capa} alt="" className="absolute inset-0 w-full h-full object-cover" />}
      <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/20 to-black/70" />
      <div className="relative flex-1 flex flex-col items-center justify-center text-center px-8 gap-4">
        <Logo negocio={negocio} tamanho="w-20 h-20" className="shadow-lg ring-1 ring-white/30 !rounded-2xl" />
        <h1 className="text-4xl leading-tight drop-shadow-sm" style={fonte.familia ? { fontFamily: fonte.familia } : undefined}>{negocio.nome}</h1>
        {ap.apresentacao && <p className="max-w-sm text-sm text-white/85 whitespace-pre-line">{ap.apresentacao}</p>}
      </div>
      <div className="relative px-6 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <button type="button" onClick={onEntrar} autoFocus
          className="w-full max-w-sm mx-auto block min-h-13 py-3.5 rounded-full bg-white text-neutral-900 text-base font-semibold shadow-lg active:scale-[0.99] transition">
          {ap.textoEntrar || 'Entrar na loja'}
        </button>
      </div>
    </div>
  );
}

/** Barra fixa: logo, nome e sacola; abaixo, atalhos das categorias. */
export function BarraLoja({ negocio, ap, qtdItens, onSacola, onInicio, categorias, onCategoria, mostrarCategorias, onConta }) {
  const fonte = FONTES[ap.fonteNome] || FONTES.padrao;
  useFonteGoogle(fonte.google);
  return (
    <header className="sticky top-[var(--altura-aviso,0px)] z-30 bg-[var(--bg-app)] border-b border-[var(--border-subtle,var(--border-main))]">
      <div className="max-w-3xl mx-auto px-4 h-14 flex items-center gap-3">
        <button type="button" onClick={onInicio} className="flex items-center gap-2.5 min-w-0 flex-1 text-left">
          <Logo negocio={negocio} />
          <span className="truncate text-lg text-[var(--text-main)]" style={fonte.familia ? { fontFamily: fonte.familia } : { fontWeight: 600 }}>{ap.titulo || negocio.nome}</span>
        </button>
        {onConta && (
          <button type="button" onClick={onConta} aria-label="Minha conta"
            className="w-11 h-11 grid place-items-center rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-main)]">
            <UserRound size={21} strokeWidth={1.8} />
          </button>
        )}
        <button type="button" onClick={onSacola} aria-label={`Sacola, ${qtdItens} ${qtdItens === 1 ? 'item' : 'itens'}`}
          className="relative w-11 h-11 grid place-items-center rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-main)]">
          <ShoppingBag size={21} strokeWidth={1.8} />
          {qtdItens > 0 && (
            <span className="absolute top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--primary)] text-[var(--text-on-primary)] text-[10px] font-bold grid place-items-center tabular-nums">{qtdItens}</span>
          )}
        </button>
      </div>
      {mostrarCategorias && categorias.length > 1 && (
        <nav aria-label="Categorias" className="max-w-3xl mx-auto flex gap-1.5 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none]">
          {categorias.map((c) => (
            <button key={c} type="button" onClick={() => onCategoria(c)}
              className="shrink-0 h-8 px-3.5 rounded-full text-[13px] text-[var(--text-secondary)] bg-[var(--bg-subtle)] hover:text-[var(--text-main)]">
              {c}
            </button>
          ))}
        </nav>
      )}
    </header>
  );
}

function Cartao({ p, ap, onAbrir, onAdicionar, qtd, largura }) {
  const v0 = p.variacoes[0];
  const varias = p.variacoes.length > 1;
  const esgotado = p.variacoes.every((v) => !v.disponivel);
  return (
    <div className={clsx('group text-left', largura)}>
      <div className="relative">
        <button type="button" onClick={() => onAbrir(p)} className={clsx('block w-full overflow-hidden rounded-2xl bg-[var(--bg-subtle)]', FOTO[ap.fotos] || FOTO.retrato)} aria-label={`Ver ${p.nome}`}>
          {p.imagemUrl
            ? <img src={p.imagemUrl} alt="" loading="lazy" decoding="async" className={clsx('w-full h-full object-cover transition duration-300 group-hover:scale-[1.03]', esgotado && 'opacity-60')} />
            : <span className="w-full h-full grid place-items-center text-[var(--text-muted)]"><ImageOff size={20} strokeWidth={1.5} /></span>}
        </button>
        {esgotado ? (
          <span className="absolute left-2 top-2 px-2 py-0.5 rounded-full bg-white/90 text-[11px] font-semibold text-neutral-700">Esgotado</span>
        ) : (
          <button type="button" onClick={() => (varias ? onAbrir(p) : onAdicionar(v0))} aria-label={varias ? `Escolher opção de ${p.nome}` : `Pôr ${p.nome} na sacola`}
            className="absolute right-2 bottom-2 w-9 h-9 rounded-full grid place-items-center bg-white/95 text-neutral-900 shadow-md">
            {qtd > 0 ? <span className="text-xs font-bold tabular-nums">{qtd}</span> : <Plus size={17} />}
          </button>
        )}
      </div>
      <button type="button" onClick={() => onAbrir(p)} className="block w-full text-left pt-2 px-0.5">
        <span className="block text-[13px] text-[var(--text-main)] truncate">{p.nome}</span>
        <span className="block text-sm font-semibold text-[var(--text-main)] tabular-nums">{varias ? 'a partir de ' : ''}{fmtBRL(v0.preco)}</span>
        {p.aluguel && <span className="block text-xs text-[var(--text-muted)]">Aluguel{p.aluguel.entradaPct ? `, entrada de ${p.aluguel.entradaPct}%` : ''}</span>}
      </button>
    </div>
  );
}

function SecaoCategoria({ id, titulo, banner, produtos, ap, sacola, onAbrir, onAdicionar }) {
  const [tudo, setTudo] = useState(false);
  const qtdDe = (p) => p.variacoes.reduce((t, v) => t + (sacola[v.id] || 0), 0);
  return (
    <section id={id} className="scroll-mt-28 mt-6 first:mt-4">
      {banner ? (
        <div className="relative mx-4 overflow-hidden rounded-2xl aspect-[16/5] max-h-36 w-[calc(100%-2rem)]">
          <img src={banner} alt="" className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/45 via-black/10 to-transparent" />
          <h2 className="absolute left-4 bottom-3 text-white text-lg font-semibold drop-shadow">{titulo}</h2>
        </div>
      ) : (
        <h2 className="px-4 text-base font-semibold text-[var(--text-main)]">{titulo}</h2>
      )}
      <div className="flex items-center justify-between px-4 mt-3 mb-2">
        <span className="text-xs text-[var(--text-muted)]">{produtos.length} {produtos.length === 1 ? 'produto' : 'produtos'}</span>
        {produtos.length > 2 && (
          <button type="button" onClick={() => setTudo((x) => !x)} className="inline-flex items-center gap-0.5 text-xs font-semibold text-[var(--primary)] min-h-8">
            {tudo ? 'Ver menos' : 'Ver todos'} <ChevronRight size={14} className={clsx('transition', tudo && 'rotate-90')} />
          </button>
        )}
      </div>
      {tudo ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-5 px-4">
          {produtos.map((p) => <Cartao key={p.id} p={p} ap={ap} qtd={qtdDe(p)} onAbrir={onAbrir} onAdicionar={onAdicionar} />)}
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto px-4 pb-1 snap-x snap-mandatory [scrollbar-width:none]">
          {produtos.map((p) => <Cartao key={p.id} p={p} ap={ap} qtd={qtdDe(p)} onAbrir={onAbrir} onAdicionar={onAdicionar} largura="w-[42%] sm:w-44 shrink-0 snap-start" />)}
        </div>
      )}
    </section>
  );
}

/** Produto aberto: fotos, descrição, opção e quantidade. */
export function DetalheProduto({ p, sacola, onFechar, onDefinir }) {
  const [variacaoId, setVariacaoId] = useState(() => (p.variacoes.find((v) => v.disponivel) || p.variacoes[0]).id);
  const v = p.variacoes.find((x) => x.id === variacaoId) || p.variacoes[0];
  const [qtd, setQtd] = useState(1);
  const fotos = useMemo(() => {
    const base = p.fotos?.length ? p.fotos : (p.imagemUrl ? [p.imagemUrl] : []);
    return v.imagemUrl ? [v.imagemUrl, ...base.filter((f) => f !== v.imagemUrl)] : base;
  }, [p, v]);
  const fechar = useRef(null);
  useEffect(() => {
    fechar.current?.focus();
    const esc = (e) => e.key === 'Escape' && onFechar();
    document.addEventListener('keydown', esc);
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = antes; };
  }, [onFechar]);
  const naSacola = sacola[v.id] || 0;
  const max = Math.max(0, v.maximo - naSacola);

  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={p.nome}>
      <button type="button" aria-label="Fechar" onClick={onFechar} className="absolute inset-0 bg-black/45" tabIndex={-1} />
      <div className="relative w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto overscroll-none rounded-t-3xl sm:rounded-3xl bg-[var(--bg-card)] shadow-2xl">
        <button ref={fechar} type="button" onClick={onFechar} aria-label="Fechar" className="absolute right-3 top-3 z-10 w-10 h-10 rounded-full grid place-items-center bg-white/90 text-neutral-900 shadow">
          <X size={18} />
        </button>
        {fotos.length ? (
          <div className="flex overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] bg-[var(--bg-subtle)]">
            {fotos.map((f, i) => <img key={f} src={f} alt={p.nome} loading={i ? 'lazy' : undefined} decoding="async" className="w-full shrink-0 snap-center aspect-square object-cover" />)}
          </div>
        ) : (
          <div className="aspect-[4/3] grid place-items-center bg-[var(--bg-subtle)] text-[var(--text-muted)]"><ImageOff size={28} strokeWidth={1.5} /></div>
        )}
        {fotos.length > 1 && <p className="text-center text-[11px] text-[var(--text-muted)] pt-2">Arraste para ver as {fotos.length} fotos</p>}
        <div className="p-5 space-y-4">
          <div>
            <p className="text-xs text-[var(--text-muted)]">{p.categoria}</p>
            <h2 className="text-xl font-semibold text-[var(--text-main)] leading-snug">{p.nome}</h2>
            <p className="text-lg font-semibold text-[var(--text-main)] tabular-nums mt-1">{fmtBRL(v.preco)}</p>
            {p.aluguel && (
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Aluguel{p.aluguel.dias ? ` por ${p.aluguel.dias} ${p.aluguel.dias === 1 ? 'dia' : 'dias'}` : ''}.
                {p.aluguel.entradaPct ? ` Você reserva com ${fmtBRL(v.preco * p.aluguel.entradaPct / 100)} (${p.aluguel.entradaPct}%) e paga o restante na retirada.` : ''}
              </p>
            )}
          </div>
          {p.descricao && <p className="text-sm leading-relaxed text-[var(--text-secondary)] whitespace-pre-line">{p.descricao}</p>}
          {p.variacoes.length > 1 && (
            <div>
              <p className="text-sm font-semibold text-[var(--text-main)] mb-2">Opção</p>
              <div className="flex flex-wrap gap-2">
                {p.variacoes.map((x) => (
                  <button key={x.id} type="button" disabled={!x.disponivel} onClick={() => { setVariacaoId(x.id); setQtd(1); }}
                    className={clsx('min-h-10 px-3.5 rounded-full border text-sm disabled:opacity-40 disabled:line-through',
                      x.id === v.id ? 'border-[var(--primary)] text-[var(--primary)] font-semibold' : 'border-[var(--border-main)] text-[var(--text-secondary)]')}>
                    {x.rotulo || x.nome}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="sticky bottom-0 p-4 pt-3 bg-[var(--bg-card)] border-t border-[var(--border-main)] flex items-center gap-3">
          {v.disponivel && max > 0 ? (
            <>
              <div className="flex items-center rounded-full border border-[var(--border-main)]">
                <button type="button" onClick={() => setQtd((q) => Math.max(1, q - 1))} aria-label="Menos um" className="w-11 h-11 grid place-items-center text-[var(--text-main)]"><Minus size={16} /></button>
                <span className="w-6 text-center text-sm font-semibold tabular-nums text-[var(--text-main)]" aria-live="polite">{qtd}</span>
                <button type="button" onClick={() => setQtd((q) => Math.min(max, q + 1))} disabled={qtd >= max} aria-label="Mais um" className="w-11 h-11 grid place-items-center text-[var(--text-main)] disabled:opacity-30"><Plus size={16} /></button>
              </div>
              <button type="button" onClick={() => { onDefinir(v.id, naSacola + qtd, v.maximo); onFechar(); }}
                className="flex-1 min-h-11 rounded-full bg-[var(--primary)] text-[var(--text-on-primary)] text-sm font-semibold">
                Adicionar · {fmtBRL(v.preco * qtd)}
              </button>
            </>
          ) : (
            <p className="flex-1 text-center text-sm text-[var(--text-muted)] py-2.5">{v.disponivel ? 'Você já pôs o máximo disponível na sacola.' : 'Esgotado'}</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Lista das categorias (destaques primeiro), cada uma com banner e fileira. */
/**
 * Pacotes de sessoes na vitrine, com a foto do servico. A compra e o
 * agendamento acontecem no link da agenda (/agendar/:slug?pacote=id).
 */
function SecaoPacotes({ pacotes, slug, ap, modo = 'ONLINE' }) {
  if (!pacotes?.length) return null;
  // Pago na loja: o cartao leva pra agenda (escolhe o pacote ao confirmar o horario).
  const naLoja = modo === 'LOJA';
  return (
    <section id="cat-pacotes" className="scroll-mt-28 mt-6 first:mt-4">
      <h2 className="px-4 text-base font-semibold text-[var(--text-main)]">Pacotes de sessões</h2>
      <p className="px-4 mt-0.5 text-xs text-[var(--text-muted)]">{naLoja ? 'Agende a primeira sessão e pague o pacote na loja.' : 'Compre agora e agende as sessões quando quiser.'}</p>
      <div className="flex gap-3 overflow-x-auto px-4 scroll-px-4 pt-3 pb-1 snap-x snap-mandatory [scrollbar-width:none]">
        {pacotes.map((p) => (
          <a key={p.id} href={naLoja ? `/agendar/${slug}` : `/agendar/${slug}?pacote=${p.id}`} className="group block w-[46%] sm:w-48 shrink-0 snap-start text-left">
            <span className={clsx('relative block w-full overflow-hidden rounded-2xl bg-[var(--bg-subtle)]', FOTO[ap.fotos] || FOTO.retrato)}>
              {p.imagemUrl
                ? <img src={p.imagemUrl} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover transition duration-300 group-hover:scale-[1.03]" />
                : (
                  <span className="absolute inset-0 flex items-end bg-[var(--primary)] p-3">
                    <span className="text-lg font-semibold leading-tight text-[var(--text-on-primary)] [overflow-wrap:anywhere]">{p.servico}</span>
                  </span>
                )}
              <span className="absolute left-2 top-2 px-2 py-0.5 rounded-full bg-white/95 text-[11px] font-semibold text-neutral-800">{p.sessoes} sessões</span>
            </span>
            <span className="block pt-2 px-0.5">
              <span className="block text-[13px] text-[var(--text-main)] truncate">{p.servico}</span>
              <span className="block text-sm font-semibold text-[var(--text-main)] tabular-nums">{fmtBRL(p.preco)}</span>
              <span className="block text-xs text-[var(--text-muted)] tabular-nums">{fmtBRL(p.valorSessao)} por sessão</span>
              {p.economia > 0 && <span className="inline-block mt-1 whitespace-nowrap rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--success-text)]">Economize {fmtBRL(p.economia)}</span>}
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

export default function Vitrine({ loja, ap, sacola, ordenar, onAbrir, onAdicionar, slug }) {
  const porCategoria = useMemo(() => {
    const m = new Map();
    for (const p of ordenar(loja.produtos)) {
      if (!m.has(p.categoria)) m.set(p.categoria, []);
      m.get(p.categoria).push(p);
    }
    return [...m.entries()];
  }, [loja.produtos, ordenar]);
  const destaques = (ap.destaques || []).map((id) => loja.produtos.find((p) => p.id === id)).filter(Boolean);

  if (!loja.produtos.length && !loja.pacotes?.length) return <p className="text-sm text-[var(--text-muted)] mt-16 text-center">Nenhum produto disponível agora.</p>;
  return (
    <div className="max-w-3xl mx-auto pb-6">
      {destaques.length > 0 && (
        <SecaoCategoria id="cat-destaques" titulo="Destaques" banner={ap.banners?.Destaques} produtos={destaques} ap={ap} sacola={sacola} onAbrir={onAbrir} onAdicionar={onAdicionar} />
      )}
      {porCategoria.map(([cat, lista]) => (
        <SecaoCategoria key={cat} id={`cat-${encodeURIComponent(cat)}`} titulo={cat} banner={ap.banners?.[cat]} produtos={lista} ap={ap} sacola={sacola} onAbrir={onAbrir} onAdicionar={onAdicionar} />
      ))}
      <SecaoPacotes pacotes={loja.pacotes} slug={slug} ap={ap} modo={loja.pacotePagamento} />
    </div>
  );
}
