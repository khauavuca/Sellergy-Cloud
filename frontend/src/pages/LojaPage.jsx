// /loja/:slug — catalogo online publico (sem login). Frente B da fase 2.
// O cliente monta a sacola e manda o pedido; o preco que vale e o do
// servidor (o navegador so manda produto + quantidade).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ShoppingBag, Plus, Minus, Store, Bike, AlertCircle, Loader2, ArrowLeft, MapPinPlus, MapPin, Check, QrCode, CreditCard } from 'lucide-react';
import clsx from 'clsx';
import api from '../services/api';
import { Button, Input, Textarea } from '../components/ui';
import EnderecoEntrega from '../components/loja/EnderecoEntrega';
import VisualPublico, { Apresentacao, RodapeLoja } from '../components/visual/VisualPublico';
import Vitrine, { Abertura, BarraLoja, DetalheProduto } from '../components/loja/Vitrine';
import { SeloPresente, CampoPresente } from '../components/visual/PresenteCampanha';
import { usePresente, descontoDoPresente } from '../components/visual/usePresente';
import EntrarCliente from '../components/conta/EntrarCliente';
import PortaoConta from '../components/loja/PortaoConta';
import { cabecalhoCliente, useContaCliente, sair as sairDaConta, contaApi, atualizarConta, salvarSessao } from '../services/contaCliente';
const menorPreco = (p) => Math.min(...p.variacoes.map((v) => v.preco));

const ENDERECO_VAZIO = {
  cep: '', rua: '', numero: '', semNumero: false, quadra: '', lote: '',
  complemento: '', bairro: '', cidade: '', uf: '', referencia: '',
};
import { fmtBRL, mascaraCpf, erroDaApi } from '../components/pedidos/util';
import { textoPrazo } from '../utils/freteRegioes';
import LogoTransportadora from '../components/pedidos/LogoTransportadora';

const chaveSacola = (slug) => `loja:${slug}:sacola`;

function lerSacola(slug) {
  try {
    const bruto = sessionStorage.getItem(chaveSacola(slug));
    const obj = bruto ? JSON.parse(bruto) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function Qtd({ valor, onMenos, onMais, max, nome }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={onMenos} aria-label={`Tirar um ${nome}`} className="w-11 h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] grid place-items-center text-[var(--text-main)]">
        <Minus size={16} />
      </button>
      <span className="w-8 text-center text-sm font-semibold tabular-nums text-[var(--text-main)]" aria-live="polite">{valor}</span>
      <button type="button" onClick={onMais} disabled={valor >= max} aria-label={`Mais um ${nome}`} className="w-11 h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] grid place-items-center text-[var(--text-main)] disabled:opacity-40">
        <Plus size={16} />
      </button>
    </div>
  );
}

// Etapas do topo da compra. Cliente ja logado nao ve a etapa "Conta".
function EtapasCompra({ atual, logado }) {
  const etapas = logado ? ['Sacola', 'Entrega', 'Pagamento'] : ['Sacola', 'Conta', 'Entrega', 'Pagamento'];
  const ativa = Math.max(0, etapas.indexOf(atual));
  return (
    <ol className="flex items-center gap-2 text-xs font-semibold" aria-label="Etapas da compra">
      {etapas.map((t, i) => (
        <li key={t} className={clsx('flex items-center gap-1.5', i <= ativa ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]')} aria-current={i === ativa ? 'step' : undefined}>
          <span className={clsx('w-5 h-5 rounded-full grid place-items-center text-[10px]', i < ativa ? 'bg-[var(--primary)] text-[var(--text-on-primary)]' : i === ativa ? 'border-2 border-[var(--primary)]' : 'border border-[var(--border-main)]')}>{i < ativa ? <Check size={11} /> : i + 1}</span>
          {t}{i < etapas.length - 1 && <span className="w-3 h-px bg-[var(--border-main)]" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}

export default function LojaPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [carregando, setCarregando] = useState(true);
  const [indisponivel, setIndisponivel] = useState(false);
  const [erroCarga, setErroCarga] = useState(false);
  const [loja, setLoja] = useState(null);
  const [sacola, setSacola] = useState(() => lerSacola(slug));
  const [tela, setTela] = useState('loja');
  const [aberto, setAberto] = useState(null);
  const [cotacao, setCotacao] = useState({ estado: 'nada' });
  const [abertura, setAbertura] = useState(() => { try { return !sessionStorage.getItem(`loja:${slug}:entrou`); } catch { return true; } });
  const [entrega, setEntrega] = useState('RETIRADA');
  // Forma de envio escolhida entre as opcoes cotadas ('PROPRIA' ou 'ME:<servico>').
  const [envioSel, setEnvioSel] = useState(null);
  const [verTodasEnvio, setVerTodasEnvio] = useState(false);
  const [forma, setForma] = useState('PIX');
  const [form, setForm] = useState({ nome: '', telefone: '', cpf: '', endereco: '', observacao: '' });
  const [endereco, setEndereco] = useState(ENDERECO_VAZIO);
  const [campos, setCampos] = useState([]);
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const presenteHook = usePresente(`/publico/loja/${slug}`);
  // Endereco escolhido na etapa "Como quer receber": id de um salvo ou 'novo'.
  const [enderecoSel, setEnderecoSel] = useState(null);
  const [salvandoEnd, setSalvandoEnd] = useState(false);
  const sessaoCliente = useContaCliente();
  // Quem ja tem conta: cada visita renova a sessao (nao expira pra quem volta)
  // e capta o cliente nesta loja, pras campanhas dela chegarem no WhatsApp.
  const temSessao = Boolean(sessaoCliente?.token);
  useEffect(() => {
    if (!temSessao) return;
    contaApi.renovar(slug)
      .then((r) => salvarSessao(r.data.token, r.data.conta))
      .catch((e) => { if (e.response?.status === 401) sairDaConta(); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
  // Brinde de servico se resgata na agenda, nao aqui.
  const presente = presenteHook.presente?.brinde?.tipoProduto === 'SERVICO' ? null : presenteHook.presente;

  useEffect(() => {
    api.get(`/publico/loja/${slug}`)
      .then((r) => {
        setLoja(r.data);
        setEntrega(r.data.entrega.aceitaRetirada ? 'RETIRADA' : 'ENTREGA');
      })
      .catch((e) => (e.response?.status === 404 ? setIndisponivel(true) : setErroCarga(true)))
      .finally(() => setCarregando(false));
  }, [slug]);

  useEffect(() => {
    try { sessionStorage.setItem(chaveSacola(slug), JSON.stringify(sacola)); } catch { /* sem storage: segue sem lembrar */ }
  }, [slug, sacola]);

  // Mapa variacaoId -> { variacao, produto } so com o que ainda esta na vitrine.
  const indice = useMemo(() => {
    const m = new Map();
    for (const p of loja?.produtos || []) for (const v of p.variacoes) m.set(v.id, { v, p });
    return m;
  }, [loja]);

  const linhas = Object.entries(sacola)
    .map(([id, q]) => ({ id, q, item: indice.get(id) }))
    .filter((l) => l.item && l.q > 0);
  const qtdItens = linhas.reduce((t, l) => t + l.q, 0);
  const subtotal = linhas.reduce((t, l) => t + l.q * l.item.v.preco, 0);
  const porDistancia = loja?.entrega.freteModo === 'DISTANCIA';
  // Frete pelo endereco (km ou estado): so fecha depois de cotar.
  // Com transportadora ligada, toda entrega e cotada pelo CEP (com a sacola).
  const comTransp = loja?.entrega.transportadoras === true;
  const cotaPeloEnd = (loja?.entrega.cotaPeloEndereco ?? porDistancia) || comTransp;
  const gratisAcima = loja?.entrega.freteGratisAcima || 0;
  const freteGratis = gratisAcima > 0 && subtotal >= gratisAcima;
  const opcoes = cotacao.estado === 'ok' && Array.isArray(cotacao.opcoes) ? cotacao.opcoes : [];
  const opcaoSel = opcoes.find((o) => o.id === envioSel) || null;
  const porTransportadora = opcaoSel?.tipo === 'TRANSPORTADORA';
  // Lista de escolha: so quando ha mais de um jeito ou quando e transportadora.
  const mostraOpcoes = opcoes.length > 1 || opcoes[0]?.tipo === 'TRANSPORTADORA';
  const freteBase = entrega !== 'ENTREGA' ? 0 : cotaPeloEnd ? Number((opcaoSel ? opcaoSel.valor : cotacao.valor) || 0) : Number(loja?.entrega.freteEntrega || 0);
  // Na transportadora o frete gratis ja vem aplicado pelo servidor (so na opcao mais barata).
  const frete = freteGratis && !porTransportadora ? 0 : freteBase;
  const pedeCpf = Boolean(loja?.pedeCpf) || porTransportadora;
  const menorFaixa = porDistancia && loja?.entrega.freteFaixas?.length ? Math.min(...loja.entrega.freteFaixas.map((x) => x.valor)) : null;
  const descontoPresente = descontoDoPresente(presente, subtotal);
  const total = Math.max(0, subtotal - descontoPresente) + frete;
  // Aluguel com entrada: paga agora so a entrada; o restante e na retirada.
  // (Previa: o valor cobrado e sempre calculado pelo servidor.)
  const restanteAluguel = (() => {
    const bruto = linhas.reduce((t, l) => {
      const pct = l.item.p.aluguel?.entradaPct;
      return pct ? t + l.q * l.item.v.preco * (1 - pct / 100) : t;
    }, 0);
    const fator = subtotal > 0 ? Math.max(0, subtotal - descontoPresente) / subtotal : 1;
    const r = Math.round(bruto * fator * 100) / 100;
    return r >= 1 ? r : 0;
  })();
  const pagaAgora = Math.round((total - restanteAluguel) * 100) / 100;
  const minimo = loja?.entrega.pedidoMinimo || 0;
  const faltaMinimo = minimo > 0 && subtotal < minimo ? minimo - subtotal : 0;

  const definirQtd = (id, q, max) => {
    setSacola((s) => {
      const nova = { ...s };
      const limitado = Math.max(0, Math.min(q, max ?? 99));
      if (limitado <= 0) delete nova[id];
      else nova[id] = limitado;
      return nova;
    });
  };

  const ap = loja?.aparencia || {};
  const ordem = ap.ordem;
  const ordenar = useCallback((lista) => {
    const l = [...lista];
    if (ordem === 'menorPreco') l.sort((a, b) => menorPreco(a) - menorPreco(b));
    else if (ordem === 'maiorPreco') l.sort((a, b) => menorPreco(b) - menorPreco(a));
    else if (ordem === 'recentes') l.sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
    return l;
  }, [ordem]);
  const entrar = () => { try { sessionStorage.setItem(`loja:${slug}:entrou`, '1'); } catch { /* ok */ } setAbertura(false); };
  const irPara = (cat) => document.getElementById(`cat-${encodeURIComponent(cat)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Frete pelo endereco: cota quando o endereco esta completo (com pausa pra digitar).
  const enderecoCompleto = endereco.cep.replace(/\D/g, '').length === 8 && endereco.rua.trim() && endereco.cidade.trim()
    && (endereco.semNumero ? endereco.quadra.trim() && endereco.lote.trim() : endereco.numero.trim());
  const chaveCotacao = cotaPeloEnd && entrega === 'ENTREGA' && enderecoCompleto
    ? JSON.stringify([endereco.cep, endereco.rua, endereco.numero, endereco.bairro, endereco.cidade, endereco.uf, comTransp ? linhas.map((l) => [l.id, l.q]) : null]) : '';
  useEffect(() => {
    if (!chaveCotacao) return undefined;
    let vivo = true;
    const t = setTimeout(() => {
      setCotacao({ estado: 'calculando' });
      api.post(`/publico/loja/${slug}/frete`, { enderecoDados: endereco, itens: comTransp ? linhas.map((l) => ({ variacaoId: l.id, quantidade: l.q })) : undefined })
        .then((r) => {
          if (!vivo) return;
          const lista = Array.isArray(r.data.opcoes) ? r.data.opcoes : [];
          setCotacao({ estado: 'ok', km: r.data.km, valor: r.data.valor, prazo: textoPrazo(r.data.prazoDe, r.data.prazoAte), uf: r.data.km ? null : endereco.uf, opcoes: lista, estimado: r.data.estimado === true, chave: chaveCotacao });
          // Mantem a escolha se ainda existe; senao, a mais barata.
          setEnvioSel((atual) => (lista.some((o) => o.id === atual) ? atual : ([...lista].sort((a, b) => a.valor - b.valor)[0]?.id || null)));
        })
        .catch((e) => vivo && setCotacao({ estado: 'erro', erro: e.response?.data?.erro || 'Não deu pra calcular o frete agora.', chave: chaveCotacao }));
    }, 700);
    return () => { vivo = false; clearTimeout(t); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveCotacao, slug]);
  const freteOk = !cotaPeloEnd || entrega !== 'ENTREGA' || (cotacao.estado === 'ok' && cotacao.chave === chaveCotacao && (!mostraOpcoes || Boolean(opcaoSel)));

  const enviar = async (e, contaPronta) => {
    e?.preventDefault();
    // Pedir exige a conta: o codigo do WhatsApp confirma o numero (e a loja capta o cliente).
    if (!cabecalhoCliente().Authorization) { setTela('entrar'); return; }
    setErro(null);
    setCampos([]);
    setEnviando(true);
    try {
      const r = await api.post(`/publico/loja/${slug}/pedidos`, {
        itens: linhas.map((l) => ({ variacaoId: l.id, quantidade: l.q })),
        entrega,
        enderecoDados: entrega === 'ENTREGA' ? endereco : undefined,
        envio: entrega === 'ENTREGA' && porTransportadora ? opcaoSel.id : undefined,
        nome: contaPronta?.nome || sessaoCliente?.conta?.nome || form.nome.trim(),
        telefone: contaPronta?.telefone || sessaoCliente?.conta?.telefone || form.telefone,
        cpf: pedeCpf ? form.cpf : undefined,
        observacao: form.observacao || undefined,
        presente: presente?.codigo || undefined,
        forma: loja.pagamentoNaHora ? forma : undefined,
      }, { headers: cabecalhoCliente() });
      try { sessionStorage.removeItem(chaveSacola(slug)); } catch { /* ok */ }
      navigate(`/pedido/${r.data.token}`);
    } catch (err) {
      if (err.response?.data?.codigo === 'SEM_SESSAO') { sairDaConta(); setTela('entrar'); return; }
      setErro(erroDaApi(err, 'Não foi possível enviar o pedido. Tente de novo.'));
      setCampos(err.response?.data?.campos || []);
      // Estoque mudou: ajusta a sacola pro que ainda tem.
      for (const s of err.response?.data?.semEstoque || []) definirQtd(s.variacaoId, s.disponivel, s.disponivel);
    } finally {
      setEnviando(false);
    }
  };

  const contaAtual = sessaoCliente?.conta || null;
  const salvos = contaAtual?.enderecos || [];
  const usarEndereco = (e) => {
    setEnderecoSel(e.id);
    const { id: _id, apelido: _apelido, ...campos } = e;
    setEndereco({ ...ENDERECO_VAZIO, ...campos });
  };
  // Sacola -> (entrar) -> como quer receber. Ja escolhe o endereco principal.
  const irParaReceber = (conta) => {
    const lista = conta?.enderecos || [];
    if (!enderecoSel && lista.length) usarEndereco(lista[0]);
    else if (!enderecoSel) setEnderecoSel('novo');
    setTela('receber');
    window.scrollTo(0, 0);
  };
  const continuarCompra = () => {
    if (contaAtual) irParaReceber(contaAtual);
    else { setTela('entrar'); window.scrollTo(0, 0); }
  };
  const salvarEnderecoNovo = async () => {
    setErro(null);
    setSalvandoEnd(true);
    try {
      const novo = { ...endereco, id: `e${Date.now()}` };
      const r = await contaApi.salvarEnderecos([novo, ...salvos].slice(0, 5));
      atualizarConta(r.data);
      usarEndereco(r.data.enderecos[0]);
    } catch (err) {
      setErro(err.response?.data?.erro || 'Não deu pra salvar o endereço.');
    } finally {
      setSalvandoEnd(false);
    }
  };
  const telaAtual = tela === 'entrar' && contaAtual ? 'receber' : tela;

  if (carregando) {
    return <div className="min-h-screen grid place-items-center bg-[var(--bg-app)]"><Loader2 className="animate-spin text-[var(--text-muted)]" aria-label="Carregando" /></div>;
  }

  if (indisponivel || erroCarga || !loja) {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--bg-app)] px-4">
        <div className="text-center max-w-sm">
          <Store className="mx-auto text-[var(--text-muted)]" />
          <h1 className="text-lg font-semibold text-[var(--text-main)] mt-3">{erroCarga ? 'Não conseguimos abrir a loja' : 'Loja indisponível'}</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            {erroCarga ? 'Confira sua internet e tente de novo.' : 'Esta loja não está recebendo pedidos online agora. Fale com o estabelecimento pelo WhatsApp.'}
          </p>
          {erroCarga && <Button className="mt-4 min-h-11" onClick={() => window.location.reload()}>Tentar de novo</Button>}
        </div>
      </div>
    );
  }

  const { negocio } = loja;
  const textoEntrega = [
    loja.entrega.aceitaRetirada ? 'Retire no local' : null,
    loja.entrega.aceitaEntrega ? `receba em casa${loja.entrega.cidadeLoja || comTransp ? ' (frete pelo CEP)' : porDistancia ? (menorFaixa !== null ? ` (frete a partir de ${fmtBRL(menorFaixa)})` : '') : loja.entrega.freteEntrega ? ` (${fmtBRL(loja.entrega.freteEntrega)})` : ''}` : null,
    gratisAcima > 0 ? `frete grátis acima de ${fmtBRL(gratisAcima)}` : null,
  ].filter(Boolean).join(' ou ').replace(/ ou (frete grátis)/, ' · $1');

  // Loja com "Pedir conta ao entrar": depois da capa (ou direto, sem capa),
  // quem nao entrou ainda faz login ou cadastro antes da vitrine.
  if (ap.exigirConta && !contaAtual && !(abertura && ap.capa)) {
    return (
      <VisualPublico aparencia={{ ...ap, banner: null }}>
        <PortaoConta slug={slug} negocio={negocio} />
      </VisualPublico>
    );
  }

  return (
    // Banner da unidade so na vitrine; na sacola e no pagamento ele so atrapalha.
    <VisualPublico aparencia={telaAtual === 'loja' ? ap : { ...ap, banner: null }} className={telaAtual === 'loja' ? undefined : 'pb-24'}>
      {abertura && ap.capa && <Abertura negocio={negocio} ap={ap} onEntrar={entrar} />}
      <BarraLoja
        onConta={() => navigate(`/conta?de=${slug}`)}
        negocio={negocio}
        ap={ap}
        qtdItens={qtdItens}
        onSacola={() => { setTela('sacola'); window.scrollTo(0, 0); }}
        onInicio={() => { setTela('loja'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
        categorias={loja.categorias}
        onCategoria={irPara}
        mostrarCategorias={tela === 'loja'}
      />
      {tela === 'loja' && (
        <>
          {!ap.capa && ap.apresentacao && (
            <div className="max-w-3xl mx-auto px-4">
              <Apresentacao aparencia={ap} semContato />
            </div>
          )}
          {presente && <div className="max-w-3xl mx-auto px-4 pt-4"><SeloPresente presente={presente} onResgatar={() => { setTela('sacola'); window.scrollTo(0, 0); }} /></div>}
          <Vitrine slug={slug} loja={loja} ap={ap} sacola={sacola} ordenar={ordenar} onAbrir={setAberto} onAdicionar={(v) => definirQtd(v.id, (sacola[v.id] || 0) + 1, v.maximo)} />
          {/* Como recebe, endereco e Instagram ficam no fim da pagina. */}
          <RodapeLoja aparencia={ap} textoEntrega={textoEntrega} folgaBarra={qtdItens > 0 && !aberto} />
        </>
      )}
      {aberto && <DetalheProduto p={aberto} sacola={sacola} onFechar={() => setAberto(null)} onDefinir={definirQtd} />}
      <div className="max-w-3xl mx-auto px-4">
        {telaAtual === 'sacola' && (
          <div className="mt-5 space-y-5">
            <button type="button" onClick={() => setTela('loja')} className="inline-flex items-center gap-1 min-h-11 text-sm font-semibold text-[var(--text-secondary)]">
              <ArrowLeft size={16} /> Continuar comprando
            </button>
            <EtapasCompra atual="Sacola" logado={Boolean(contaAtual)} />
            <section className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)]">
              <h2 className="px-4 pt-4 text-base font-semibold text-[var(--text-main)]">Sua sacola</h2>
              {linhas.length === 0 ? (
                <p className="p-4 text-sm text-[var(--text-muted)]">A sacola está vazia.</p>
              ) : (
                <ul>
                  {linhas.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 px-4 py-3 border-t border-[var(--border-subtle)] first:border-t-0">
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold text-[var(--text-main)]">{l.item.v.nome}</span>
                        <span className="block text-xs text-[var(--text-muted)] tabular-nums">{fmtBRL(l.item.v.preco * l.q)}</span>
                      </span>
                      <Qtd valor={l.q} max={l.item.v.maximo} nome={l.item.v.nome} onMenos={() => definirQtd(l.id, l.q - 1, l.item.v.maximo)} onMais={() => definirQtd(l.id, l.q + 1, l.item.v.maximo)} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {presente ? <SeloPresente presente={presente} resgatado onRemover={presenteHook.remover} /> : <CampoPresente hook={presenteHook} />}

            <section className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 space-y-1.5 text-sm">
              <div className="flex justify-between text-[var(--text-secondary)]"><span>Produtos</span><span className="tabular-nums">{fmtBRL(subtotal)}</span></div>
              {presente?.tipo === 'BRINDE' && <div className="flex justify-between text-[var(--success-text)]"><span>{presente.brinde?.nome} (presente)</span><span>Grátis</span></div>}
              {descontoPresente > 0 && <div className="flex justify-between text-[var(--success-text)]"><span>Desconto do presente</span><span className="tabular-nums">− {fmtBRL(descontoPresente)}</span></div>}
              <div className="flex justify-between font-semibold text-[var(--text-main)] text-base pt-1"><span>Subtotal</span><span className="tabular-nums">{fmtBRL(Math.max(0, subtotal - descontoPresente))}</span></div>
              <p className="text-xs text-[var(--text-muted)]">A entrega é calculada na próxima etapa.</p>
              {faltaMinimo > 0 && <p className="text-xs text-[var(--warning-text)]">O pedido mínimo é {fmtBRL(minimo)}. Faltam {fmtBRL(faltaMinimo)}.</p>}
            </section>

            <Button type="button" size="lg" fullWidth onClick={continuarCompra} disabled={linhas.length === 0 || faltaMinimo > 0}>
              Concluir compra · {fmtBRL(Math.max(0, subtotal - descontoPresente))}
            </Button>
          </div>
        )}

        {telaAtual === 'entrar' && (
          <div className="mt-5 space-y-5">
            <button type="button" onClick={() => setTela('sacola')} className="inline-flex items-center gap-1 min-h-11 text-sm font-semibold text-[var(--text-secondary)]">
              <ArrowLeft size={16} /> Voltar pra sacola
            </button>
            <EtapasCompra atual="Conta" logado={Boolean(contaAtual)} />
            <EntrarCliente inline slug={slug} motivo={presente ? 'Pra usar seu presente e concluir a compra.' : 'Pra concluir a compra.'} onPronto={irParaReceber} />
          </div>
        )}

        {telaAtual === 'receber' && (
          <form onSubmit={enviar} className="mt-5 space-y-5" noValidate>
            <button type="button" onClick={() => setTela('sacola')} className="inline-flex items-center gap-1 min-h-11 text-sm font-semibold text-[var(--text-secondary)]">
              <ArrowLeft size={16} /> Voltar pra sacola
            </button>
            <EtapasCompra atual="Entrega" logado={Boolean(contaAtual)} />

            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm">
              <span className="min-w-0 truncate text-[var(--text-secondary)]">Comprando como <strong className="text-[var(--text-main)]">{contaAtual?.nome || contaAtual?.telefone}</strong> · {contaAtual?.telefone}</span>
              <button type="button" onClick={() => { sairDaConta(); setEnderecoSel(null); setTela('entrar'); }} className="min-h-11 shrink-0 font-semibold text-[var(--text-main)]">Trocar</button>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-[var(--text-main)] mb-2">Como quer receber?</legend>
              {loja.entrega.aceitaRetirada && (
                <label className={clsx('flex items-center gap-3 p-3 min-h-11 rounded-xl border cursor-pointer', entrega === 'RETIRADA' ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)] bg-[var(--bg-card)]')}>
                  <input type="radio" name="entrega" value="RETIRADA" checked={entrega === 'RETIRADA'} onChange={() => setEntrega('RETIRADA')} />
                  <Store size={16} className="text-[var(--text-muted)]" />
                  <span className="text-sm text-[var(--text-main)]">Retirar no local · grátis</span>
                </label>
              )}
              {loja.entrega.aceitaEntrega && (
                <label className={clsx('flex items-center gap-3 p-3 min-h-11 rounded-xl border cursor-pointer', entrega === 'ENTREGA' ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)] bg-[var(--bg-card)]')}>
                  <input type="radio" name="entrega" value="ENTREGA" checked={entrega === 'ENTREGA'} onChange={() => setEntrega('ENTREGA')} />
                  <Bike size={16} className="text-[var(--text-muted)]" />
                  <span className="text-sm text-[var(--text-main)]">Entrega · {comTransp ? 'frete pelo CEP' : freteGratis ? 'frete grátis' : loja.entrega.cidadeLoja ? 'frete pelo CEP' : porDistancia ? 'frete pela distância' : loja.entrega.freteEntrega ? fmtBRL(loja.entrega.freteEntrega) : 'grátis'}</span>
                </label>
              )}
            </fieldset>

            {entrega === 'ENTREGA' && (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-[var(--text-main)]">Endereço de entrega</h2>
                {salvos.map((e) => (
                  <label key={e.id} className={clsx('flex items-start gap-3 p-3 min-h-11 rounded-xl border cursor-pointer', enderecoSel === e.id ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)] bg-[var(--bg-card)]')}>
                    <input type="radio" name="endereco" className="mt-1" checked={enderecoSel === e.id} onChange={() => usarEndereco(e)} />
                    <MapPin size={16} className="mt-0.5 text-[var(--text-muted)] shrink-0" />
                    <span className="text-sm text-[var(--text-main)]">
                      {e.rua}, {e.semNumero ? `Qd. ${e.quadra} Lt. ${e.lote}` : e.numero}{e.complemento ? ` · ${e.complemento}` : ''}
                      <span className="block text-xs text-[var(--text-muted)]">{[e.bairro, e.cidade, e.uf].filter(Boolean).join(' · ')} · {e.cep}</span>
                    </span>
                  </label>
                ))}
                {enderecoSel !== 'novo' ? (
                  <button type="button" onClick={() => { setEnderecoSel('novo'); setEndereco(ENDERECO_VAZIO); }}
                    className="w-full flex items-center gap-3 p-3 min-h-12 rounded-xl border border-dashed border-[var(--border-strong,var(--border-main))] text-sm font-semibold text-[var(--text-main)]">
                    <MapPinPlus size={18} className="text-[var(--primary)]" /> Cadastrar endereço
                  </button>
                ) : (
                  <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 space-y-3">
                    <p className="flex items-center gap-2 text-sm font-semibold text-[var(--text-main)]"><MapPinPlus size={18} className="text-[var(--primary)]" /> Novo endereço</p>
                    <EnderecoEntrega valor={endereco} onChange={setEndereco} campos={campos} />
                    <div className="flex gap-2">
                      <Button type="button" variant="secondary" fullWidth loading={salvandoEnd} disabled={!enderecoCompleto} onClick={salvarEnderecoNovo}>Salvar endereço</Button>
                      {salvos.length > 0 && <Button type="button" variant="ghost" onClick={() => usarEndereco(salvos[0])}>Cancelar</Button>}
                    </div>
                  </div>
                )}
                {entrega === 'ENTREGA' && cotaPeloEnd && mostraOpcoes && cotacao.chave === chaveCotacao && (
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-semibold text-[var(--text-main)] mb-2">Escolha a forma de envio</legend>
                    {(() => {
                      // Lista enxuta: a mais barata, a mais rapida e a escolhida; o resto fica em "ver todas".
                      const LIMITE = 3;
                      const valorDe = (o) => (o.valor > 0 ? o.valor : 0);
                      const barata = opcoes.reduce((m, o) => (!m || valorDe(o) < valorDe(m) ? o : m), null);
                      const comPrazo = opcoes.filter((o) => o.tipo === 'TRANSPORTADORA' && o.prazoDias > 0);
                      const rapida = comPrazo.reduce((m, o) => (!m || o.prazoDias < m.prazoDias || (o.prazoDias === m.prazoDias && valorDe(o) < valorDe(m)) ? o : m), null);
                      const selo = (o) => (opcoes.length < 2 ? null : o.id === barata?.id ? 'Mais barato' : o.id === rapida?.id ? 'Mais rápido' : null);
                      let visiveis = opcoes;
                      if (!verTodasEnvio && opcoes.length > LIMITE) {
                        const ids = new Set([barata?.id, rapida?.id, envioSel].filter(Boolean));
                        for (const o of opcoes) { if (ids.size >= LIMITE) break; ids.add(o.id); }
                        visiveis = opcoes.filter((o) => ids.has(o.id));
                      }
                      const escondidas = opcoes.length - visiveis.length;
                      return (
                        <>
                    {visiveis.map((o) => {
                      const gratis = !(o.valor > 0) || (o.tipo === 'PROPRIA' && freteGratis);
                      const prazo = o.tipo === 'TRANSPORTADORA'
                        ? (o.prazoDias ? `chega em até ${o.prazoDias} ${o.prazoDias === 1 ? 'dia útil' : 'dias úteis'}` : null)
                        : (o.km ? `${String(o.km).replace('.', ',')} km` : textoPrazo(o.prazoDe, o.prazoAte));
                      return (
                        <label key={o.id} className={clsx('flex items-center gap-3 p-3 min-h-14 rounded-xl border cursor-pointer', envioSel === o.id ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)] bg-[var(--bg-card)]')}>
                          <input type="radio" name="forma-envio" value={o.id} checked={envioSel === o.id} onChange={() => setEnvioSel(o.id)} />
                          {o.tipo === 'TRANSPORTADORA'
                            ? <LogoTransportadora logo={o.logo} nome={o.transportadora} />
                            : <span className="grid place-items-center w-14 h-9 shrink-0 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"><Bike size={18} className="text-[var(--text-muted)]" aria-hidden="true" /></span>}
                          <span className="flex-1 min-w-0">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-[var(--text-main)]">
                              {o.tipo === 'TRANSPORTADORA' ? `${o.transportadora} · ${o.nome}` : o.nome}
                              {selo(o) && <span className="px-2 py-0.5 rounded-full bg-[var(--success-soft)] text-[var(--success-text)] text-[11px] font-semibold">{selo(o)}</span>}
                            </span>
                            {prazo && <span className="block text-xs text-[var(--text-muted)]">{prazo}</span>}
                          </span>
                          <span className={clsx('text-sm font-semibold tabular-nums whitespace-nowrap', gratis ? 'text-[var(--success-text)]' : 'text-[var(--text-main)]')}>{gratis ? 'Grátis' : fmtBRL(o.valor)}</span>
                        </label>
                      );
                    })}
                    {(escondidas > 0 || (verTodasEnvio && opcoes.length > LIMITE)) && (
                      <button type="button" aria-expanded={verTodasEnvio} onClick={() => setVerTodasEnvio((v) => !v)} className="w-full min-h-11 rounded-xl text-sm font-semibold text-[var(--primary)] hover:bg-[var(--bg-subtle)]">
                        {verTodasEnvio ? 'Ver menos opções' : `Ver mais ${escondidas} ${escondidas === 1 ? 'opção' : 'opções'}`}
                      </button>
                    )}
                        </>
                      );
                    })()}
                  </fieldset>
                )}
                {entrega === 'ENTREGA' && cotaPeloEnd && !(mostraOpcoes && cotacao.chave === chaveCotacao) && (
                  <p role="status" className={clsx('text-sm px-3 py-2.5 rounded-xl', cotacao.estado === 'erro' && cotacao.chave === chaveCotacao ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]')}>
                    {!chaveCotacao ? 'Escolha ou cadastre o endereço pra calcular o frete.'
                      : cotacao.estado === 'calculando' || cotacao.chave !== chaveCotacao ? 'Calculando o frete…'
                        : cotacao.estado === 'erro' ? cotacao.erro
                          : [cotacao.km ? `Entrega a ${String(cotacao.km).replace('.', ',')} km` : `Entrega pra ${cotacao.uf || 'seu endereço'}`, freteGratis || !(cotacao.valor > 0) ? 'frete grátis' : fmtBRL(cotacao.valor), cotacao.prazo].filter(Boolean).join(' · ')}
                  </p>
                )}
              </section>
            )}

            <section className="space-y-3">
              {!contaAtual?.nome && <Input label="Nome" aria-label="Nome" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} autoComplete="name" error={campos.includes('nome') ? 'Digite seu nome.' : undefined} required />}
              {pedeCpf && (
                <Input label="CPF" aria-label="CPF" inputMode="numeric" placeholder="000.000.000-00" value={form.cpf} onChange={(e) => setForm({ ...form, cpf: mascaraCpf(e.target.value) })} hint={porTransportadora && !loja.pedeCpf ? 'A transportadora exige o CPF de quem recebe.' : 'Pedido pelo banco para gerar o Pix no seu nome.'} error={campos.includes('cpf') ? 'CPF inválido.' : undefined} required />
              )}
              <Textarea label="Observação (opcional)" aria-label="Observação" rows={2} maxLength={300} value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
            </section>

            <section className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 space-y-1.5 text-sm">
              <div className="flex justify-between text-[var(--text-secondary)]"><span>Produtos</span><span className="tabular-nums">{fmtBRL(subtotal)}</span></div>
              {presente?.tipo === 'BRINDE' && <div className="flex justify-between text-[var(--success-text)]"><span>{presente.brinde?.nome} (presente)</span><span>Grátis</span></div>}
              {descontoPresente > 0 && <div className="flex justify-between text-[var(--success-text)]"><span>Desconto do presente</span><span className="tabular-nums">− {fmtBRL(descontoPresente)}</span></div>}
              {entrega === 'ENTREGA' && <div className="flex justify-between text-[var(--text-secondary)]"><span>Entrega{porTransportadora ? ` (${opcaoSel.transportadora} ${opcaoSel.nome})` : porDistancia && cotacao.km ? ` (${String(cotacao.km).replace('.', ',')} km)` : ''}</span><span className="tabular-nums">{cotaPeloEnd && !freteOk ? '—' : !(frete > 0) ? 'Grátis' : fmtBRL(frete)}</span></div>}
              {entrega === 'ENTREGA' && gratisAcima > 0 && !freteGratis && <p className="text-xs text-[var(--text-muted)]">Faltam {fmtBRL(gratisAcima - subtotal)} pro frete grátis.</p>}
              <div className="flex justify-between font-semibold text-[var(--text-main)] text-base pt-1"><span>Total</span><span className="tabular-nums">{fmtBRL(total)}</span></div>
              {restanteAluguel > 0 && (
                <div className="mt-1 rounded-xl bg-[var(--bg-subtle)] p-3 space-y-1">
                  <div className="flex justify-between font-semibold text-[var(--text-main)]"><span>Você paga agora</span><span className="tabular-nums">{fmtBRL(pagaAgora)}</span></div>
                  <div className="flex justify-between text-[var(--text-secondary)]"><span>Na retirada</span><span className="tabular-nums">{fmtBRL(restanteAluguel)}</span></div>
                  <p className="text-xs text-[var(--text-muted)]">O aluguel é reservado com a entrada. O restante você acerta direto com a loja.</p>
                </div>
              )}
              {faltaMinimo > 0 && <p className="text-xs text-[var(--warning-text)]">O pedido mínimo é {fmtBRL(minimo)}. Faltam {fmtBRL(faltaMinimo)}.</p>}
            </section>

            {erro && (
              <div role="alert" className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[var(--danger-soft)]">
                <AlertCircle size={16} className="text-[var(--danger)] mt-0.5 shrink-0" />
                <p className="text-sm text-[var(--danger-text)]">{erro}</p>
              </div>
            )}
            {loja.pagamentoNaHora ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold text-[var(--text-main)] mb-2">Como você quer pagar</legend>
                <div className="grid grid-cols-2 gap-2">
                  {[['PIX', 'Pix', 'Aprovado na hora', QrCode], ['CARTAO', 'Cartão', 'Crédito', CreditCard]].map(([id, nome, dica, Icone]) => (
                    <label key={id} className={clsx('flex items-center gap-3 min-h-14 px-3 rounded-xl border cursor-pointer', forma === id ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)] bg-[var(--bg-card)]')}>
                      <input type="radio" name="forma-pagamento" value={id} checked={forma === id} onChange={() => setForma(id)} className="sr-only" />
                      <Icone size={20} aria-hidden="true" className={forma === id ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'} />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-[var(--text-main)]">{nome}</span>
                        <span className="block text-xs text-[var(--text-muted)]">{dica}</span>
                      </span>
                      {forma === id && <Check size={16} aria-hidden="true" className="ml-auto text-[var(--primary)]" />}
                    </label>
                  ))}
                </div>
                <p className="text-xs text-[var(--text-muted)]">Você paga na próxima tela, aqui mesmo.</p>
              </fieldset>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">{negocio.nome} confere o pedido e manda o pagamento no seu WhatsApp.</p>
            )}
            <Button type="submit" size="lg" fullWidth loading={enviando} disabled={linhas.length === 0 || faltaMinimo > 0 || !freteOk || (entrega === 'ENTREGA' && enderecoSel === 'novo')}>
              {loja.pagamentoNaHora ? `Pagar com ${forma === 'CARTAO' ? 'cartão' : 'Pix'}` : 'Enviar pedido'} · {fmtBRL(pagaAgora)}
            </Button>
          </form>
        )}
      </div>

      {tela === 'loja' && qtdItens > 0 && !aberto && (
        <div className="fixed bottom-0 inset-x-0 z-20 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => { setTela('sacola'); window.scrollTo(0, 0); }}
            className="max-w-md mx-auto w-full flex items-center justify-between gap-3 min-h-12 px-5 rounded-full bg-[var(--primary)] text-[var(--text-on-primary)] shadow-lg text-sm font-semibold">
            <span className="inline-flex items-center gap-2"><ShoppingBag size={18} /> Ver sacola · {qtdItens} {qtdItens === 1 ? 'item' : 'itens'}</span>
            <span className="tabular-nums">{fmtBRL(subtotal)}</span>
          </button>
        </div>
      )}
    </VisualPublico>
  );
}
