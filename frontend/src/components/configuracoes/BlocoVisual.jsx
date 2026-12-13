// Configurações › Visual da loja e agenda: cada link público tem o seu visual
// (tema, cores, fonte, cantos, capa, apresentação, aviso, layout e textos).
// Prévia ao vivo ao lado; salva em /aparencia/:tipo.
import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Save, ExternalLink, Upload, Trash2, Loader2, ImageOff, Plus, Store, CalendarDays, ShoppingBag } from 'lucide-react';
import api from '../../services/api';
import catalogoService from '../../services/catalogoService';
import { prepararImagem } from '../../utils/prepararImagem';
import { Button, Input, Select, Switch, Textarea, Painel } from '../ui';
import VisualPublico, { Apresentacao, RodapeLoja } from '../visual/VisualPublico';
import { FONTES, useFonteGoogle } from '../visual/temaPublico';

const CORES_PRONTAS = ['#136f4d', '#111827', '#4f24eb', '#be123c', '#c2410c', '#b45309', '#0e7490', '#7c3aed', '#db2777', '#57534e'];
const FUNDOS_PRONTOS = ['', '#ffffff', '#faf7f2', '#f4f1ea', '#f1f5f9', '#fdf2f8', '#0a0a0a', '#111827'];

function Opcoes({ valor, onChange, opcoes, rotulo }) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="flex flex-wrap gap-2">
      {opcoes.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={valor === o.v} onClick={() => onChange(o.v)}
          className={clsx('min-h-10 px-3 rounded-lg border text-sm font-semibold',
            valor === o.v ? 'border-[var(--primary)] bg-[var(--primary-soft,var(--bg-subtle))] text-[var(--primary)]' : 'border-[var(--border-main)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]')}>
          {o.r}
        </button>
      ))}
    </div>
  );
}

function Campo({ titulo, dica, children }) {
  return (
    <div className="space-y-2">
      <div>
        <p className="text-sm font-semibold text-[var(--text-main)]">{titulo}</p>
        {dica && <p className="text-xs text-[var(--text-muted)]">{dica}</p>}
      </div>
      {children}
    </div>
  );
}

function SeletorCor({ valor, onChange, prontas, rotulo, permitirPadrao }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {prontas.map((c) => (
        <button key={c || 'padrao'} type="button" onClick={() => onChange(c || null)} aria-label={c ? `${rotulo} ${c}` : `${rotulo} padrão`} aria-pressed={(valor || '') === c}
          className={clsx('w-9 h-9 rounded-full border-2 grid place-items-center text-[10px] font-bold', (valor || '') === c ? 'border-[var(--text-main)]' : 'border-[var(--border-main)]')}
          style={c ? { background: c } : undefined}>
          {!c && 'Auto'}
        </button>
      ))}
      <label className="relative w-9 h-9 rounded-full border-2 border-dashed border-[var(--border-strong)] grid place-items-center cursor-pointer" title="Outra cor">
        <Plus size={14} className="text-[var(--text-muted)]" />
        <input type="color" className="absolute inset-0 opacity-0 cursor-pointer" value={valor || '#136f4d'} onChange={(e) => onChange(e.target.value)} aria-label={`Escolher ${rotulo}`} />
      </label>
      <Input aria-label={`${rotulo} em código`} className="!w-28" placeholder={permitirPadrao ? 'Auto' : '#000000'} value={valor || ''}
        onChange={(e) => { const v = e.target.value.trim(); onChange(v === '' ? null : v); }} />
    </div>
  );
}

function PreviaLoja({ ap, nome, logo, produtos }) {
  const fonte = FONTES[ap.fonteNome] || FONTES.padrao;
  const foto = { quadrada: 'aspect-square', retrato: 'aspect-[4/5]', paisagem: 'aspect-[4/3]' }[ap.fotos] || 'aspect-[4/5]';
  const lista = produtos.length ? produtos : [{ id: 'a', nome: 'Produto', categoria: 'Novidades', preco: 59.9 }, { id: 'b', nome: 'Produto', categoria: 'Novidades', preco: 89.9 }, { id: 'c', nome: 'Produto', categoria: 'Mais vendidos', preco: 39.9 }];
  const cats = [...new Set(lista.map((p) => p.categoria))];
  const [capa, setCapa] = useState(true);
  useFonteGoogle(fonte.google);
  const titulo = ap.titulo || nome || 'Sua loja';
  const logoEl = (t) => (logo ? <img src={logo} alt="" className={clsx(t, 'rounded-lg object-cover')} /> : <span className={clsx(t, 'rounded-lg bg-[var(--primary)] text-[var(--text-on-primary)] grid place-items-center text-[10px] font-bold')}>{(nome || 'LO').slice(0, 2).toUpperCase()}</span>);
  return (
    <div className="relative isolate transform-gpu rounded-[28px] border-[6px] border-neutral-900 overflow-hidden h-[600px] w-full max-w-[320px] mx-auto">
      <VisualPublico previa aparencia={{ ...ap, capa: null }} className="!min-h-full h-full overflow-y-auto">
        {ap.capa && capa && (
          <div className="absolute inset-0 z-20 flex flex-col text-white bg-[var(--primary)]">
            <img src={ap.capa} alt="" className="absolute inset-0 w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/20 to-black/70" />
            <div className="relative flex-1 flex flex-col items-center justify-center gap-2 text-center px-4">
              {logoEl('w-14 h-14')}
              <p className="text-2xl" style={fonte.familia ? { fontFamily: fonte.familia } : undefined}>{titulo}</p>
              {ap.apresentacao && <p className="text-[11px] text-white/85 line-clamp-3">{ap.apresentacao}</p>}
            </div>
            <button type="button" onClick={() => setCapa(false)} className="relative m-4 py-2.5 rounded-full bg-white text-neutral-900 text-sm font-semibold">{ap.textoEntrar || 'Entrar na loja'}</button>
          </div>
        )}
        <div className="sticky top-0 z-10 bg-[color-mix(in_srgb,var(--bg-app)_88%,transparent)] backdrop-blur border-b border-[var(--border-main)]">
          <div className="flex items-center gap-2 px-3 h-11">
            {logoEl('w-7 h-7')}
            <span className="flex-1 truncate text-sm" style={fonte.familia ? { fontFamily: fonte.familia } : { fontWeight: 600 }}>{titulo}</span>
            <ShoppingBag size={16} />
          </div>
          {cats.length > 1 && <div className="flex gap-1 px-3 pb-2 overflow-hidden">{cats.map((c) => <span key={c} className="shrink-0 px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[10px] text-[var(--text-secondary)]">{c}</span>)}</div>}
        </div>
        {cats.map((c) => (
          <div key={c} className="mt-3">
            {ap.banners?.[c]
              ? <div className="relative mx-3 rounded-xl overflow-hidden aspect-[16/5]"><img src={ap.banners[c]} alt="" className="w-full h-full object-cover" /><span className="absolute left-2 bottom-1.5 text-white text-xs font-semibold drop-shadow">{c}</span></div>
              : <p className="px-3 text-xs font-semibold">{c}</p>}
            <div className="flex gap-2 px-3 mt-2 overflow-hidden">
              {lista.filter((p) => p.categoria === c).map((p) => (
                <div key={p.id} className="w-[42%] shrink-0">
                  <div className={clsx('relative rounded-xl overflow-hidden bg-[var(--bg-subtle)]', foto)}>
                    {p.imagemUrl ? <img src={p.imagemUrl} alt="" className="w-full h-full object-cover" /> : <ImageOff size={14} className="absolute inset-0 m-auto text-[var(--text-muted)]" />}
                    <span className="absolute right-1 bottom-1 w-6 h-6 rounded-full bg-white/95 text-neutral-900 grid place-items-center shadow"><Plus size={12} /></span>
                  </div>
                  <p className="text-[10px] truncate mt-1">{p.nome}</p>
                  <p className="text-[11px] font-semibold">R$ {Number(p.preco || 0).toFixed(2).replace('.', ',')}</p>
                </div>
              ))}
            </div>
          </div>
        ))}
        {ap.capa && !capa && <button type="button" onClick={() => setCapa(true)} className="m-3 text-[11px] underline text-[var(--text-muted)]">Ver a capa de novo</button>}
      </VisualPublico>
    </div>
  );
}

function Previa({ tipo, ap, nome, logo, produtos }) {
  if (tipo === 'loja') return <PreviaLoja ap={ap} nome={nome} logo={logo} produtos={produtos} />;
  const exemplo = produtos.length ? produtos.slice(0, 4) : [{ id: 'a', nome: 'Produto exemplo', preco: 59.9 }, { id: 'b', nome: 'Outro produto', preco: 89.9 }, { id: 'c', nome: 'Mais um', preco: 39.9 }];
  const destaques = (ap.destaques || []).map((id) => produtos.find((p) => p.id === id)).filter(Boolean);
  const lista = ap.layout === 'lista';
  const cols = { grade2: 'grid-cols-2', grade3: 'grid-cols-3', grade4: 'grid-cols-4' }[ap.layout] || 'grid-cols-3';
  const foto = { quadrada: 'aspect-square', retrato: 'aspect-[3/4]', paisagem: 'aspect-[4/3]' }[ap.fotos] || 'aspect-square';
  const cartao = (p, extra) => (
    <div key={p.id} className={clsx('rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden flex', lista ? 'flex-row' : 'flex-col', extra)}>
      {p.imagemUrl
        ? <img src={p.imagemUrl} alt="" className={clsx('object-cover', lista ? 'w-16 shrink-0' : clsx(foto, 'w-full'))} />
        : <div className={clsx('grid place-items-center bg-[var(--bg-subtle)] text-[var(--text-muted)]', lista ? 'w-16 shrink-0' : clsx(foto, 'w-full'))}><ImageOff size={14} /></div>}
      <div className="p-2 flex-1 min-w-0">
        <p className="text-[11px] font-semibold truncate">{p.nome}</p>
        <div className="flex items-center justify-between mt-1">
          <span className="text-[11px] font-semibold">R$ {Number(p.preco || 0).toFixed(2).replace('.', ',')}</span>
          <span className="w-6 h-6 rounded-md grid place-items-center bg-[var(--primary)] text-[var(--text-on-primary)]"><Plus size={12} /></span>
        </div>
      </div>
    </div>
  );
  return (
    <div className="rounded-2xl border border-[var(--border-main)] overflow-hidden h-[560px] overflow-y-auto">
      <VisualPublico aparencia={ap} className="!min-h-full pb-6">
        <div className="px-4 pt-4">
          <div className="flex items-center gap-2">
            {logo ? <img src={logo} alt="" className="w-10 h-10 rounded-xl object-cover" /> : <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] grid place-items-center text-xs font-bold">{(nome || 'LO').slice(0, 2).toUpperCase()}</div>}
            <div className="min-w-0">
              <p className="text-base font-semibold truncate">{ap.titulo || nome || 'Seu negócio'}</p>
              {tipo !== 'loja' && <p className="text-xs text-[var(--text-muted)]">Agende seu horário</p>}
            </div>
          </div>
          <Apresentacao aparencia={ap} semContato={tipo === 'loja'} />
          {tipo === 'loja' ? (
            <>
              {destaques.length > 0 && (
                <>
                  <p className="text-xs font-semibold mt-4 mb-1">Destaques</p>
                  <div className="flex gap-2 overflow-hidden">{destaques.map((p) => cartao(p, 'w-28 shrink-0'))}</div>
                </>
              )}
              <div className={clsx('gap-2 mt-3', lista ? 'flex flex-col' : clsx('grid', cols))}>{exemplo.map((p) => cartao(p))}</div>
              <div className="mt-4 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] text-center text-sm font-semibold py-2.5">{ap.textoBotao || 'Enviar pedido'} · R$ 99,80</div>
              <div className="-mx-4"><RodapeLoja aparencia={ap} textoEntrega="Retire no local ou receba em casa" /></div>
            </>
          ) : (
            <div className="mt-4 space-y-2">
              <p className="text-xs font-semibold">1 · Escolha o serviço</p>
              {['Corte', 'Escova', 'Manicure'].map((s, i) => (
                <div key={s} className={clsx('rounded-xl border p-2.5 flex justify-between text-xs', i === 0 ? 'border-[var(--primary)] bg-[var(--bg-card)]' : 'border-[var(--border-main)] bg-[var(--bg-card)]')}>
                  <span><b>{s}</b>{ap.mostrarDuracao !== false && <span className="block text-[var(--text-muted)]">45 min</span>}</span><b>R$ 60,00</b>
                </div>
              ))}
              <div className="rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] text-center text-sm font-semibold py-2.5">{ap.textoBotao || 'Confirmar'} 14:00</div>
            </div>
          )}
        </div>
      </VisualPublico>
    </div>
  );
}

export default function BlocoVisual({ temLoja, temAgenda, slug, nome, logo, podeEditar, toast }) {
  const [tipo, setTipo] = useState(temLoja ? 'loja' : 'agenda');
  const [ap, setAp] = useState(null);
  const [original, setOriginal] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [campos, setCampos] = useState([]);
  const [produtos, setProdutos] = useState([]);
  // Foto, descricao e sem estoque ficam na config do catalogo (o backend da loja ja le de la).
  const [vitrine, setVitrine] = useState(null);
  const [vitrineOriginal, setVitrineOriginal] = useState('');

  useEffect(() => {
    api.get(`/aparencia/${tipo}`).then((r) => { setAp(r.data.aparencia); setOriginal(JSON.stringify(r.data.aparencia)); })
      .catch(() => setAp({ erroCarga: true }));
  }, [tipo]);

  useEffect(() => {
    if (!temLoja) return;
    catalogoService.obterConfig().then((c) => {
      const v = { mostrarFoto: c?.mostrarFoto !== false, mostrarDescricao: c?.mostrarDescricao !== false, ocultarSemEstoque: c?.ocultarSemEstoque !== false };
      setVitrine(v); setVitrineOriginal(JSON.stringify(v));
    }).catch(() => {});
    catalogoService.listar().then((r) => {
      const lista = Array.isArray(r) ? r : r?.produtos || r?.dados || [];
      setProdutos(lista.filter((p) => !p.tipo || p.tipo === 'FISICO').map((p) => ({
        id: p.id, nome: p.nome, categoria: p.categoria?.nome || 'Outros',
        imagemUrl: p.imagemUrl || (p.variacoes || []).find((v) => v.imagemUrl)?.imagemUrl || null,
        preco: Math.min(...(p.variacoes || []).map((v) => Number(v.preco) || 0).filter((x) => x > 0), Infinity) || 0,
      })).map((p) => ({ ...p, preco: Number.isFinite(p.preco) ? p.preco : 0 })));
    }).catch(() => {});
  }, [temLoja]);

  const vitrineMudou = tipo === 'loja' && vitrine && JSON.stringify(vitrine) !== vitrineOriginal;
  const mudou = useMemo(() => (ap && JSON.stringify(ap) !== original) || vitrineMudou, [ap, original, vitrineMudou]);
  const set = (m) => setAp((a) => ({ ...a, ...m }));
  const erro = (c, t) => (campos.includes(c) ? t : undefined);

  const [subindo, setSubindo] = useState('');
  // Sobe pro storage e devolve a URL (capa e banners nao pesam no banco).
  const enviarImagem = async (arquivo, chave) => {
    if (!arquivo) return null;
    if (!arquivo.type?.startsWith('image/') || arquivo.type === 'image/svg+xml') { toast?.error?.('Use uma imagem PNG, JPG ou WEBP.'); return null; }
    setSubindo(chave);
    try {
      // AVIF/HEIC (mesmo com nome .jpg) vira WebP aqui antes de subir.
      let pronto;
      try { pronto = await prepararImagem(arquivo); } catch (e) { toast?.error?.(e.message); return null; }
      const fd = new FormData();
      fd.append('imagem', pronto);
      const r = await api.post('/aparencia/imagem', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      return r.data.imagemUrl;
    } catch (e) {
      toast?.error?.(e.response?.data?.erro || 'Não foi possível enviar a imagem.');
      return null;
    } finally {
      setSubindo('');
    }
  };
  // Capa de abertura (em pe) e banner da unidade (faixa larga): campos separados.
  const enviarCapa = async (arquivo) => {
    const url = await enviarImagem(arquivo, 'capa');
    if (url) set({ capa: url });
  };
  const enviarFaixa = async (arquivo) => {
    const url = await enviarImagem(arquivo, 'faixa');
    if (url) set({ banner: url });
  };
  const enviarBanner = async (cat, arquivo) => {
    const url = await enviarImagem(arquivo, 'banner:' + cat);
    if (url) setAp((a) => ({ ...a, banners: { ...(a.banners || {}), [cat]: url } }));
  };
  const tirarBanner = (cat) => setAp((a) => { const b = { ...(a.banners || {}) }; delete b[cat]; return { ...a, banners: b }; });
  const [categoriasServico, setCategoriasServico] = useState([]);
  useEffect(() => {
    if (!temAgenda || !slug) return;
    api.get(`/publico/agenda/${slug}`).then((r) => {
      setCategoriasServico([...new Set((r.data?.servicos || []).map((s) => s.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')));
    }).catch(() => {});
  }, [temAgenda, slug]);
  const categorias = [...new Set(produtos.map((p) => p.categoria))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const salvar = async () => {
    setSalvando(true);
    setCampos([]);
    try {
      const r = await api.put(`/aparencia/${tipo}`, { aparencia: ap });
      if (vitrineMudou) { await catalogoService.salvarConfig(vitrine); setVitrineOriginal(JSON.stringify(vitrine)); }
      setAp(r.data.aparencia);
      setOriginal(JSON.stringify(r.data.aparencia));
      toast?.success?.(tipo === 'loja' ? 'Visual da loja salvo.' : 'Visual da agenda salvo.');
    } catch (e) {
      setCampos(e.response?.data?.campos || []);
      toast?.error?.(e.response?.data?.erro || 'Não foi possível salvar.');
    } finally {
      setSalvando(false);
    }
  };

  // Uma linha da lista de banners (categoria de produto ou de servico).
  const linhaBanner = (cat) => {
    const b = ap.banners?.[cat];
    return (
      <div key={cat} className="flex items-center gap-3 p-2 rounded-xl border border-[var(--border-main)]">
        <div className="w-24 aspect-[16/5] rounded-lg overflow-hidden bg-[var(--bg-subtle)] shrink-0">{b && <img src={b} alt="" className="w-full h-full object-cover" />}</div>
        <span className="flex-1 min-w-0 truncate text-sm text-[var(--text-main)]">{cat}</span>
        <label className="inline-flex items-center gap-1.5 min-h-9 px-2.5 rounded-lg border border-[var(--border-strong)] text-xs font-semibold cursor-pointer">
          {subindo === 'banner:' + cat ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}{b ? 'Trocar' : 'Enviar'}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/heic,image/heif" className="sr-only" onChange={(e) => { enviarBanner(cat, e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {b && <button type="button" onClick={() => tirarBanner(cat)} aria-label={'Tirar banner de ' + cat} className="w-9 h-9 grid place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"><Trash2 size={15} /></button>}
      </div>
    );
  };

  const link = slug ? `${window.location.origin}/${tipo === 'loja' ? 'loja' : 'agendar'}/${slug}` : null;
  const alternarDestaque = (id) => set({ destaques: ap.destaques.includes(id) ? ap.destaques.filter((x) => x !== id) : [...ap.destaques, id].slice(0, 12) });

  return (
    <Painel
      titulo="Visual da loja e da agenda"
      subtitulo="Deixe cada link com a cara do seu negócio. A prévia muda na hora; o cliente só vê depois de salvar."
      acoes={link && <Button variant="secondary" size="sm" icon={ExternalLink} onClick={() => window.open(link, '_blank', 'noopener')}>Abrir {tipo === 'loja' ? 'loja' : 'agenda'}</Button>}
    >
      {temLoja && temAgenda && (
        <div role="tablist" aria-label="Qual link" className="flex gap-2 mb-5">
          {[{ v: 'loja', r: 'Loja online', i: Store }, { v: 'agenda', r: 'Agenda', i: CalendarDays }].map((t) => (
            <button key={t.v} type="button" role="tab" aria-selected={tipo === t.v} disabled={mudou && tipo !== t.v}
              title={mudou && tipo !== t.v ? 'Salve ou desfaça as mudanças antes de trocar' : undefined}
              onClick={() => { if (t.v === tipo) return; setAp(null); setCampos([]); setTipo(t.v); }}
              className={clsx('inline-flex items-center gap-2 min-h-11 px-4 rounded-full border text-sm font-semibold disabled:opacity-50',
                tipo === t.v ? 'bg-[var(--primary)] text-[var(--text-on-primary)] border-[var(--primary)]' : 'border-[var(--border-strong)] text-[var(--text-secondary)]')}>
              <t.i size={16} />{t.r}
            </button>
          ))}
        </div>
      )}

      {ap?.erroCarga ? (
        <p className="py-10 text-center text-sm text-[var(--text-muted)]">Não foi possível carregar o visual. Recarregue a página.</p>
      ) : !ap ? (
        <div className="py-16 grid place-items-center"><Loader2 className="animate-spin text-[var(--text-muted)]" aria-label="Carregando" /></div>
      ) : (
        <div className="flex flex-wrap gap-6">
          <fieldset disabled={!podeEditar} className="flex-1 min-w-[300px] space-y-7 border-0 p-0 m-0">
            <section className="space-y-5">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">Cores e tema</h3>
              <Campo titulo="Tema"><Opcoes rotulo="Tema" valor={ap.tema} onChange={(v) => set({ tema: v })} opcoes={[{ v: 'claro', r: 'Claro' }, { v: 'escuro', r: 'Escuro' }]} /></Campo>
              <Campo titulo="Cor principal" dica="Botões, categorias e destaques.">
                <SeletorCor rotulo="Cor principal" valor={ap.corPrincipal} onChange={(v) => set({ corPrincipal: v })} prontas={['', ...CORES_PRONTAS]} permitirPadrao />
                {erro('corPrincipal', true) && <p className="text-xs text-[var(--danger-text)]">Use uma cor no formato #000000.</p>}
              </Campo>
              <Campo titulo="Cor do fundo">
                <SeletorCor rotulo="Cor do fundo" valor={ap.corFundo} onChange={(v) => set({ corFundo: v })} prontas={FUNDOS_PRONTOS} permitirPadrao />
                {erro('corFundo', true) && <p className="text-xs text-[var(--danger-text)]">Use uma cor no formato #000000.</p>}
              </Campo>
              <Campo titulo="Fonte">
                <Opcoes rotulo="Fonte" valor={ap.fonte} onChange={(v) => set({ fonte: v })} opcoes={Object.entries(FONTES).map(([v, f]) => ({ v, r: f.rotulo }))} />
              </Campo>
              <Campo titulo="Cantos"><Opcoes rotulo="Cantos" valor={ap.cantos} onChange={(v) => set({ cantos: v })} opcoes={[{ v: 'retos', r: 'Retos' }, { v: 'suaves', r: 'Suaves' }, { v: 'redondos', r: 'Bem redondos' }]} /></Campo>
            </section>

            <section className="space-y-5">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">Capa e apresentação</h3>
              <Campo titulo="Capa de abertura"
                dica={`Tela cheia que aparece ao abrir ${tipo === 'loja' ? 'a loja' : 'a agenda'}, com o logo, o nome e o botão de entrar. Use uma foto em pé (ex.: 1080×1920).`}>
                {ap.capa && <img src={ap.capa} alt="Capa de abertura atual" className="w-28 aspect-[9/16] object-cover rounded-xl border border-[var(--border-main)]" />}
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-2 min-h-10 px-3 rounded-lg border border-[var(--border-strong)] text-sm font-semibold cursor-pointer">
                    {subindo === 'capa' ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}{ap.capa ? 'Trocar capa' : 'Enviar capa'}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/heic,image/heif" className="sr-only" onChange={(e) => { enviarCapa(e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  {ap.capa && <Button variant="ghost" size="sm" icon={Trash2} onClick={() => set({ capa: null })}>Tirar capa</Button>}
                </div>
                {ap.capa && <Input label="Texto do botão da capa" maxLength={24} placeholder={tipo === 'loja' ? 'Entrar na loja' : 'Agendar horário'} value={ap.textoEntrar || ''} onChange={(e) => set({ textoEntrar: e.target.value })} />}
                {erro('capa', true) && <p className="text-xs text-[var(--danger-text)]">Imagem inválida ou grande demais.</p>}
              </Campo>
              <Campo titulo="Banner da unidade" dica={`Faixa no topo ${tipo === 'loja' ? 'da loja' : 'da agenda'}: foto da fachada, da equipe ou uma promoção. Use uma imagem larga (ex.: 1400×500).`}>
                {ap.banner && <img src={ap.banner} alt="Banner atual" className="w-full h-28 object-cover rounded-xl border border-[var(--border-main)]" />}
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-2 min-h-10 px-3 rounded-lg border border-[var(--border-strong)] text-sm font-semibold cursor-pointer">
                    {subindo === 'faixa' ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}{ap.banner ? 'Trocar banner' : 'Enviar banner'}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/heic,image/heif" className="sr-only" onChange={(e) => { enviarFaixa(e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  {ap.banner && <Button variant="ghost" size="sm" icon={Trash2} onClick={() => set({ banner: null })}>Tirar banner</Button>}
                </div>
                {ap.banner && <Opcoes rotulo="Altura do banner" valor={ap.alturaCapa} onChange={(v) => set({ alturaCapa: v })} opcoes={[{ v: 'baixa', r: 'Baixa' }, { v: 'media', r: 'Média' }, { v: 'alta', r: 'Alta' }]} />}
                {erro('banner', true) && <p className="text-xs text-[var(--danger-text)]">Imagem inválida ou grande demais.</p>}
              </Campo>
              {tipo === 'loja' && (
                <Campo titulo="Fonte do nome da loja" dica="Usada no topo da loja e na capa.">
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(FONTES).map(([v, f]) => (
                      <button key={v} type="button" aria-pressed={ap.fonteNome === v} onClick={() => set({ fonteNome: v })}
                        className={clsx('min-h-11 px-3 rounded-lg border text-base', ap.fonteNome === v ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-[var(--border-main)] text-[var(--text-secondary)]')}
                        style={f.familia ? { fontFamily: f.familia } : undefined}>
                        {(ap.titulo || nome || 'Sua loja').slice(0, 18)}
                      </button>
                    ))}
                  </div>
                </Campo>
              )}
              <Input label="Nome no topo (opcional)" placeholder={nome || 'Nome do negócio'} maxLength={60} value={ap.titulo} onChange={(e) => set({ titulo: e.target.value })} hint="Vazio usa o nome da marca." />
              <Textarea label="Texto de boas-vindas" rows={3} maxLength={280} placeholder={tipo === 'loja' ? 'Ex.: Moda feminina com entrega em todo o Brasil.' : 'Ex.: Atendimento com hora marcada, sem fila.'} value={ap.apresentacao} onChange={(e) => set({ apresentacao: e.target.value })} />
              <div className="grid sm:grid-cols-2 gap-3">
                <Input label="Link do Instagram" placeholder="https://instagram.com/seunegocio" value={ap.instagram && !/[/:]/.test(ap.instagram) ? `https://instagram.com/${ap.instagram}` : ap.instagram} onChange={(e) => set({ instagram: e.target.value })} error={erro('instagram', 'Cole o link do perfil, ex.: https://instagram.com/seunegocio')} />
                <Input label="Nome que aparece no link" placeholder={ap.instagram ? 'Ex.: Fashion Oficial' : 'Cole o link acima primeiro'} maxLength={40} value={ap.instagramNome || ''} onChange={(e) => set({ instagramNome: e.target.value })} disabled={!ap.instagram} hint="Aparece com o ícone do Instagram no fim da loja. Vazio, mostra o @." />
                <Input label="Endereço" placeholder="Rua, bairro, cidade" maxLength={120} value={ap.endereco} onChange={(e) => set({ endereco: e.target.value })} />
              </div>
            </section>

            {tipo === 'loja' && (
              <section className="space-y-5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">Produtos</h3>
                <Campo titulo="Banners das categorias" dica="Uma faixa larga em cima de cada categoria (ex.: 1600×500). Sem banner, aparece só o nome.">
                  {categorias.length === 0 ? <p className="text-xs text-[var(--text-muted)]">Cadastre produtos com categoria para pôr banners.</p> : (
                    <div className="space-y-2">
                      {[...(ap.destaques?.length ? ['Destaques'] : []), ...categorias].map(linhaBanner)}
                    </div>
                  )}
                </Campo>
                <Campo titulo="Formato das fotos"><Opcoes rotulo="Fotos" valor={ap.fotos} onChange={(v) => set({ fotos: v })} opcoes={[{ v: 'retrato', r: 'Em pé (roupas)' }, { v: 'quadrada', r: 'Quadrada' }, { v: 'paisagem', r: 'Deitada' }]} /></Campo>
                <Select label="Ordem" value={ap.ordem} onChange={(e) => set({ ordem: e.target.value })}
                  options={[{ value: 'nome', label: 'Nome (A a Z)' }, { value: 'menorPreco', label: 'Menor preço primeiro' }, { value: 'maiorPreco', label: 'Maior preço primeiro' }, { value: 'recentes', label: 'Mais novos primeiro' }]} />
                {vitrine && [
                  ['mostrarFoto', 'Mostrar a foto', 'A imagem cadastrada do produto.'],
                  ['mostrarDescricao', 'Mostrar a descrição', 'O texto do produto, quando existir.'],
                  ['ocultarSemEstoque', 'Esconder o que está sem estoque', 'Desligado, aparece como "Esgotado".'],
                ].map(([k, t, d]) => (
                  <div key={k} className="flex items-center justify-between gap-3">
                    <div><p className="text-sm font-semibold text-[var(--text-main)]">{t}</p><p className="text-xs text-[var(--text-muted)]">{d}</p></div>
                    <Switch checked={vitrine[k]} onChange={(v) => setVitrine((x) => ({ ...x, [k]: v }))} ariaLabel={t} />
                  </div>
                ))}
                <Campo titulo="Quando pedir a conta do cliente" dica={ap.exigirConta ? 'Ele entra ou cria a conta antes de ver a loja, e já passa a receber as campanhas no WhatsApp.' : 'Ele vê a loja à vontade e entra ou cria a conta só ao fechar o pedido.'}>
                  <Opcoes rotulo="Quando pedir a conta" valor={ap.exigirConta ? 'entrada' : 'compra'} onChange={(v) => set({ exigirConta: v === 'entrada' })} opcoes={[{ v: 'entrada', r: 'Ao entrar na loja' }, { v: 'compra', r: 'Na hora de comprar' }]} />
                </Campo>
                <div className="flex items-center justify-between gap-3">
                  <div><p className="text-sm font-semibold text-[var(--text-main)]">Mostrar a categoria no produto</p><p className="text-xs text-[var(--text-muted)]">O nome da categoria acima do nome do produto.</p></div>
                  <Switch checked={ap.mostrarCategoria !== false} onChange={(v) => set({ mostrarCategoria: v })} ariaLabel="Mostrar categoria" />
                </div>
                <Campo titulo="Destaques" dica="Aparecem numa faixa no topo da loja (até 12).">
                  {produtos.length === 0 ? <p className="text-xs text-[var(--text-muted)]">Nenhum produto cadastrado ainda.</p> : (
                    <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto">
                      {produtos.map((p) => {
                        const on = ap.destaques.includes(p.id);
                        return (
                          <button key={p.id} type="button" aria-pressed={on} onClick={() => alternarDestaque(p.id)}
                            className={clsx('min-h-9 px-3 rounded-full border text-xs font-semibold', on ? 'bg-[var(--primary)] text-[var(--text-on-primary)] border-[var(--primary)]' : 'border-[var(--border-main)] text-[var(--text-secondary)]')}>
                            {on ? '★ ' : ''}{p.nome}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </Campo>
              </section>
            )}

            {tipo === 'agenda' && (
              <section className="space-y-5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">Serviços</h3>
                <div className="flex items-center justify-between gap-3">
                  <div><p className="text-sm font-semibold text-[var(--text-main)]">Mostrar a duração</p><p className="text-xs text-[var(--text-muted)]">Ex.: “45 min” embaixo do serviço.</p></div>
                  <Switch checked={ap.mostrarDuracao !== false} onChange={(v) => set({ mostrarDuracao: v })} ariaLabel="Mostrar duração" />
                </div>
                <Campo titulo="Banners das categorias" dica="Uma faixa larga em cima de cada categoria de serviço (ex.: 1600×500). Sem banner, aparece só o nome.">
                  {categoriasServico.length === 0
                    ? <p className="text-xs text-[var(--text-muted)]">Cadastre serviços com categoria para pôr banners.</p>
                    : <div className="space-y-2">{categoriasServico.map(linhaBanner)}</div>}
                </Campo>
                <Campo titulo="Quando pedir a conta do cliente" dica={ap.exigirConta ? 'Ele entra ou cria a conta antes de ver os horários, e já passa a receber as campanhas no WhatsApp.' : 'Ele vê os serviços e os horários à vontade e entra ou cria a conta só ao confirmar.'}>
                  <Opcoes rotulo="Quando pedir a conta" valor={ap.exigirConta ? 'entrada' : 'compra'} onChange={(v) => set({ exigirConta: v === 'entrada' })} opcoes={[{ v: 'entrada', r: 'Ao entrar na agenda' }, { v: 'compra', r: 'Na hora de agendar' }]} />
                </Campo>
              </section>
            )}

            <section className="space-y-5">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">Avisos e textos</h3>
              <Input label="Faixa de aviso (opcional)" maxLength={140} placeholder={tipo === 'loja' ? 'Ex.: Frete grátis acima de R$ 200 até domingo!' : 'Ex.: Fechado no feriado de 25/12.'} value={ap.aviso} onChange={(e) => set({ aviso: e.target.value })} />
              {ap.aviso && <Opcoes rotulo="Cor do aviso" valor={ap.corAviso} onChange={(v) => set({ corAviso: v })} opcoes={[{ v: 'destaque', r: 'Cor principal' }, { v: 'alerta', r: 'Amarelo' }, { v: 'neutro', r: 'Discreto' }]} />}
              <Input label="Texto do botão final" maxLength={30} placeholder={tipo === 'loja' ? 'Enviar pedido' : 'Confirmar'} value={ap.textoBotao} onChange={(e) => set({ textoBotao: e.target.value })} />
              <Textarea label={tipo === 'loja' ? 'Mensagem depois do pedido' : 'Mensagem depois de agendar'} rows={3} maxLength={280}
                placeholder={tipo === 'loja' ? 'Ex.: Obrigada pela compra! Seu pedido sai em até 2 dias úteis.' : 'Ex.: Chegue 10 minutos antes. Até lá!'} value={ap.mensagemFinal} onChange={(e) => set({ mensagemFinal: e.target.value })} />
            </section>

            {podeEditar && (
              <div className="sticky bottom-0 py-3 bg-[var(--bg-card)] flex flex-wrap gap-2 border-t border-[var(--border-subtle)]">
                <Button icon={Save} loading={salvando} disabled={!mudou} onClick={salvar}>Salvar visual</Button>
                {mudou && <Button variant="ghost" onClick={() => { setAp(JSON.parse(original)); if (vitrineOriginal) setVitrine(JSON.parse(vitrineOriginal)); }}>Desfazer</Button>}
              </div>
            )}
          </fieldset>

          <div className="flex-1 min-w-[280px] max-w-[420px] lg:sticky lg:top-4 self-start">
            <p className="text-xs font-semibold text-[var(--text-muted)] mb-2">Prévia</p>
            <Previa tipo={tipo} ap={ap} nome={nome} logo={logo} produtos={vitrine && !vitrine.mostrarFoto ? produtos.map((p) => ({ ...p, imagemUrl: null })) : produtos} />
          </div>
        </div>
      )}
    </Painel>
  );
}
