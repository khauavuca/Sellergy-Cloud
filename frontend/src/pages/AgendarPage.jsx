import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Calendar, Clock, User, UserRound, CheckCircle2, AlertCircle, Loader2, Bell, Copy, X, ChevronRight, ChevronLeft } from 'lucide-react';
import clsx from 'clsx';
import api from '../services/api';
import { Button, Input } from '../components/ui';
import VisualPublico, { Apresentacao } from '../components/visual/VisualPublico';
import { SeloPresente, CampoPresente } from '../components/visual/PresenteCampanha';
import { usePresente, descontoDoPresente } from '../components/visual/usePresente';
import TelaPagamento from '../components/pagamento/TelaPagamento';
import EntrarCliente from '../components/conta/EntrarCliente';
import PortaoConta from '../components/loja/PortaoConta';
import CompraPacote, { EscolhaPacote } from '../components/agenda/CompraPacote';
import { Abertura } from '../components/loja/Vitrine';
import { cabecalhoCliente, useContaCliente, sair as sairDaConta } from '../services/contaCliente';

// Pagina PUBLICA (sem login): o cliente final escolhe servico, profissional,
// dia e horario, e agenda com nome + WhatsApp. Endereco: /agendar/<slug>.

const DIAS_VISIVEIS = 14;
const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const isoDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const diaPorExtenso = (iso) => { const t = new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' }); return t.charAt(0).toUpperCase() + t.slice(1); };

function proximosDias() {
  const hoje = new Date();
  return Array.from({ length: DIAS_VISIVEIS }, (_, i) => {
    const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + i);
    return {
      iso: isoDia(d),
      semana: i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''),
      dia: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
    };
  });
}

// Situacao de cada dia na faixa (vem de /publico/agenda/:slug/dias).
const COR_DIA = { livre: '#1E9E5A', poucos: '#E0A11B', lotado: '#C2410C' };
const NOME_DIA = { livre: 'livre', poucos: 'poucos horários', lotado: 'lotado', fechado: 'fechado' };
const QUALQUER = 'qualquer';

/** Servicos por categoria, na ordem do nome; sem categoria vai por ultimo. */
function gruposServico(servicos) {
  const mapa = new Map();
  for (const s of servicos) {
    const k = s.categoria || '';
    if (!mapa.has(k)) mapa.set(k, []);
    mapa.get(k).push(s);
  }
  const grupos = [...mapa.entries()].map(([nome, lista]) => ({ nome, categoria: nome, servicos: lista }));
  grupos.sort((a, b) => (!a.nome) - (!b.nome) || a.nome.localeCompare(b.nome, 'pt-BR'));
  // Uma categoria so: sem titulo, fica como antes.
  // (o banner da categoria, se houver, aparece mesmo assim)
  return grupos.length === 1 ? [{ nome: '', categoria: grupos[0].categoria, servicos: grupos[0].servicos }] : grupos;
}

/** Janela do servico: foto, descricao completa, duracao, preco e "Escolher". */
function DetalheServico({ s, v, mostrarDuracao, onFechar, onEscolher }) {
  const fechar = useRef(null);
  useEffect(() => {
    fechar.current?.focus();
    const esc = (e) => e.key === 'Escape' && onFechar();
    document.addEventListener('keydown', esc);
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = antes; };
  }, [onFechar]);
  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={s.nome}>
      <button type="button" aria-label="Fechar" onClick={onFechar} className="absolute inset-0 bg-black/45" tabIndex={-1} />
      <div className="relative w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto overscroll-none rounded-t-3xl sm:rounded-3xl bg-[var(--bg-card)] shadow-2xl">
        <button ref={fechar} type="button" onClick={onFechar} aria-label="Fechar" className="absolute right-3 top-3 z-10 w-10 h-10 rounded-full grid place-items-center bg-white/90 text-neutral-900 shadow">
          <X size={18} />
        </button>
        {s.imagemUrl && <img src={s.imagemUrl} alt={s.nome} className="w-full aspect-[4/3] object-cover bg-[var(--bg-subtle)]" />}
        <div className="p-5 space-y-4">
          <div className={clsx(!s.imagemUrl && 'pr-10')}>
            {s.categoria && <p className="text-xs text-[var(--text-muted)]">{s.categoria}</p>}
            <h2 className="text-xl font-semibold text-[var(--text-main)] leading-snug">{s.nome}{s.variacoes.length > 1 ? ` · ${v.nome}` : ''}</h2>
            <p className="mt-1 flex items-center gap-3 text-sm text-[var(--text-secondary)]">
              <span className="text-lg font-semibold text-[var(--text-main)] tabular-nums">{fmtBRL(v.preco)}</span>
              {mostrarDuracao && <span className="inline-flex items-center gap-1"><Clock size={14} />{v.duracaoMin} min</span>}
            </p>
          </div>
          {s.descricao && <p className="text-sm leading-relaxed text-[var(--text-secondary)] whitespace-pre-line">{s.descricao}</p>}
          <Button fullWidth size="lg" onClick={onEscolher}>Escolher este serviço</Button>
        </div>
      </div>
    </div>
  );
}

function Escolha({ ativo, onClick, children, className, disabled = false, ariaLabel }) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      aria-label={ariaLabel}
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'rounded-xl border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:opacity-60',
        ativo ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)] bg-[var(--bg-card)] hover:bg-[var(--bg-subtle)]',
        className,
      )}
    >
      {children}
    </button>
  );
}

// "Me avise se vagar": entra na fila de encaixe do negocio.
function AviseSeVagar({ slug, variacaoId, especialistaId, dia }) {
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [soEsseDia, setSoEsseDia] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState(null);
  const [erro, setErro] = useState(null);

  if (feito) {
    return <p role="status" className="text-sm text-[var(--success-text)] bg-[var(--success-soft)] rounded-xl px-3 py-2.5">{feito}</p>;
  }
  if (!aberto) {
    return (
      <Button variant="secondary" fullWidth className="min-h-[44px]" icon={Bell} onClick={() => setAberto(true)}>
        Me avise se vagar um horário
      </Button>
    );
  }
  const enviar = async (e) => {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post(`/publico/agenda/${slug}/fila`, { variacaoId, especialistaId, dia, soEsseDia, nome, telefone }, { headers: cabecalhoCliente() });
      setFeito(r.data.mensagem);
    } catch (err) {
      setErro(err.response?.data?.erro || 'Não foi possível entrar na fila. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  };
  return (
    <form onSubmit={enviar} className="space-y-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
      <p className="text-sm text-[var(--text-secondary)]">Se alguém desmarcar, você recebe o horário no WhatsApp. Quem responder primeiro fica com ele.</p>
      {erro && <p role="alert" className="text-sm text-[var(--danger-text)]">{erro}</p>}
      <Input label="Nome" value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" required />
      <Input label="WhatsApp" type="tel" placeholder="(11) 98888-7777" value={telefone} onChange={(e) => setTelefone(e.target.value)} autoComplete="tel" required />
      <label className="flex items-center gap-3 min-h-[44px] text-sm text-[var(--text-main)] cursor-pointer">
        <input type="checkbox" className="w-5 h-5" checked={soEsseDia} onChange={(e) => setSoEsseDia(e.target.checked)} />
        Só neste dia (senão, qualquer dia nas próximas 2 semanas)
      </label>
      <Button type="submit" variant="primary" fullWidth size="lg" loading={enviando}>Entrar na fila</Button>
    </form>
  );
}

// Depois de agendar com sinal: QR do Pix e acompanhamento do pagamento.
function TelaSinal({ slug, confirmado }) {
  const [sinal, setSinal] = useState(confirmado.sinal);
  const [agora, setAgora] = useState(() => Date.now());
  const ag = confirmado.agendamento;

  useEffect(() => {
    if (sinal.status !== 'PENDENTE') return undefined;
    const t = setInterval(() => {
      setAgora(Date.now());
      api.get(`/publico/agenda/${slug}/sinal/${sinal.token}`)
        .then((r) => setSinal((s) => ({ ...s, ...r.data, qrImagem: r.data.qrImagem || s.qrImagem, token: s.token })))
        .catch(() => {});
    }, 8000);
    return () => clearInterval(t);
  }, [slug, sinal.status, sinal.token]);

  const restanteMs = new Date(sinal.expiraEm).getTime() - agora;
  const restante = restanteMs > 0 ? `${Math.floor(restanteMs / 3600000)} h ${Math.floor((restanteMs % 3600000) / 60000)} min` : null;
  const quando = `${new Date(ag.data).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })} às ${hora(ag.data)}`;

  if (sinal.status === 'PAGO') {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--bg-app)] px-4">
        <div className="text-center max-w-sm space-y-2">
          <CheckCircle2 size={40} className="mx-auto text-[var(--success)]" />
          <h1 className="text-xl font-semibold text-[var(--text-main)]">Pagamento confirmado · horário garantido</h1>
          <p className="text-sm text-[var(--text-secondary)]">Recebemos {fmtBRL(sinal.valor)}. {ag.servico}, {quando}.</p>
          {sinal.restante > 0 && <p className="text-sm text-[var(--text-secondary)]">No atendimento você paga {fmtBRL(sinal.restante)}.</p>}
        </div>
      </div>
    );
  }
  if (sinal.status !== 'PENDENTE') {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--bg-app)] px-4">
        <div className="text-center max-w-sm space-y-2">
          <AlertCircle size={36} className="mx-auto text-[var(--text-muted)]" />
          <h1 className="text-xl font-semibold text-[var(--text-main)]">O prazo do sinal acabou</h1>
          <p className="text-sm text-[var(--text-secondary)]">O horário voltou pra agenda. Se ainda quiser, é só marcar de novo.</p>
          <Button variant="primary" className="min-h-[44px]" onClick={() => window.location.reload()}>Marcar de novo</Button>
        </div>
      </div>
    );
  }
  const atualizar = () => api.get(`/publico/agenda/${slug}/sinal/${sinal.token}`)
    .then((r) => setSinal((x) => ({ ...x, ...r.data, qrImagem: r.data.qrImagem || x.qrImagem, token: x.token })))
    .catch(() => {});
  return (
    <div className="min-h-screen bg-[var(--bg-app)] px-4 py-8">
      <div className="max-w-sm mx-auto space-y-4">
        <TelaPagamento
          valor={sinal.valor}
          rotulo={`Sinal · ${ag.servico}`}
          detalhe={`${quando}. Desconta do total de ${fmtBRL(ag.preco)}.`}
          pix={{ copiaECola: sinal.qrCode, qrImagem: sinal.qrImagem, expiraEm: sinal.expiraEm }}
          cartao={sinal.cartao}
          rotaCartao={`/publico/agenda/${slug}/sinal/${sinal.token}`}
          onPago={atualizar}
        />
        {restante ? null : <p className="text-xs text-center text-[var(--text-muted)]">O prazo está acabando.</p>}
      </div>
    </div>
  );
}

// Janela (folha de baixo no celular) com profissional, dia, horario e dados
// do servico escolhido. A lista de servicos fica limpa atras dela.
function JanelaAgendar({ s, v, mostrarDuracao, onFechar, onVoltar, passo, children, rodape }) {
  const fechar = useRef(null);
  useEffect(() => {
    fechar.current?.focus();
    const esc = (e) => e.key === 'Escape' && onFechar();
    document.addEventListener('keydown', esc);
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = antes; };
  }, [onFechar]);
  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={`Agendar ${s.nome}`}>
      <button type="button" aria-label="Fechar" onClick={onFechar} className="absolute inset-0 bg-black/45" tabIndex={-1} />
      <div className="relative w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[var(--bg-card)] shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-5 pt-5 pb-4 border-b border-[var(--border-main)]">
          {onVoltar && (
            <button type="button" onClick={onVoltar} aria-label="Voltar para dia e horário" className="w-10 h-10 -ml-2 shrink-0 rounded-full grid place-items-center text-[var(--text-main)]">
              <ChevronLeft size={22} />
            </button>
          )}
          {s.imagemUrl && <img src={s.imagemUrl} alt="" className="w-12 h-12 rounded-xl object-cover shrink-0" />}
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold text-[var(--text-main)] leading-snug">{s.nome}{s.variacoes.length > 1 ? ` · ${v.nome}` : ''}</h2>
            <p className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-main)] tabular-nums">{fmtBRL(v.preco)}</span>
              {mostrarDuracao && <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]"><Clock size={12} />{v.duracaoMin} min</span>}
            </p>
            {passo && <p className="text-xs text-[var(--text-muted)] mt-0.5">{passo}</p>}
          </div>
          <button ref={fechar} type="button" onClick={onFechar} aria-label="Fechar" className="w-10 h-10 shrink-0 rounded-full grid place-items-center bg-[var(--bg-subtle)] text-[var(--text-main)]">
            <X size={18} />
          </button>
        </div>
        <div key={passo} className="flex-1 min-h-0 overflow-y-auto overscroll-none px-5 py-5 space-y-7">{children}</div>
        {rodape && <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[var(--border-main)] bg-[var(--bg-card)]">{rodape}</div>}
      </div>
    </div>
  );
}

function Etapa({ numero, titulo, children }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-[var(--text-main)]">
        <span className="text-[var(--text-muted)] mr-1.5">{numero}.</span>{titulo}
      </h2>
      {children}
    </section>
  );
}

export default function AgendarPage() {
  const { slug } = useParams();
  const dias = useMemo(() => proximosDias(), []);
  const [carregando, setCarregando] = useState(true);
  const [indisponivel, setIndisponivel] = useState(false);
  const [dados, setDados] = useState(null);
  const [variacaoId, setVariacaoId] = useState(null);
  const [especialistaId, setEspecialistaId] = useState(null);
  const [dia, setDia] = useState(dias[0].iso);
  const [horarios, setHorarios] = useState([]);
  const [carregandoHorarios, setCarregandoHorarios] = useState(false);
  const [inicio, setInicio] = useState(null);
  const [nome, setNome] = useState('');
  const [telefone] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);
  const [confirmado, setConfirmado] = useState(null);
  const presenteHook = usePresente(`/publico/agenda/${slug}`);
  const sessaoCliente = useContaCliente();
  // Capa de abertura (como a da loja): aparece uma vez por visita, até tocar em Agendar.
  const [abertura, setAbertura] = useState(() => { try { return !sessionStorage.getItem(`agenda:${slug}:entrou`); } catch { return true; } });
  const entrarNaAgenda = () => { try { sessionStorage.setItem(`agenda:${slug}:entrou`, '1'); } catch { /* sem storage: segue */ } setAbertura(false); };
  // Brinde de produto se resgata na loja, nao aqui.
  const presente = presenteHook.presente?.brinde && presenteHook.presente.brinde.tipoProduto !== 'SERVICO' ? null : presenteHook.presente;
  // Pacote comprado direto (vem da loja, ?pacote=id): abre a tela de compra por cima.
  const [pacoteCompra, setPacoteCompra] = useState(null);
  // Pacote escolhido na confirmacao do horario (null = so esta sessao).
  const [pacoteModeloId, setPacoteModeloId] = useState(null);
  // Parametro do negocio "os dois": a cliente escolhe pagar agora ou na loja.
  const [pacoteNaLoja, setPacoteNaLoja] = useState(false);
  const [statusDias, setStatusDias] = useState({}); // { 'AAAA-MM-DD': 'livre'|'poucos'|'lotado'|'fechado' }

  useEffect(() => {
    api.get(`/publico/agenda/${slug}`)
      .then((r) => {
        setDados(r.data);
        // Voltou de "Meus pacotes" pra pagar uma compra pendente (?compra=id).
        const compraId = new URLSearchParams(window.location.search).get('compra');
        if (compraId && /^[0-9a-f-]{36}$/i.test(compraId)) {
          api.get(`/publico/agenda/${slug}/pacote-compra/${compraId}`)
            .then((c) => { if (['PENDENTE', 'PAGO'].includes(c.data.status)) setConfirmado({ compraPacote: c.data }); })
            .catch(() => {});
        }
        const pedido = new URLSearchParams(window.location.search).get('pacote');
        const achado = pedido && r.data.pacotePagamento !== 'LOJA' && (r.data.pacotes || []).find((p) => p.id === pedido);
        if (achado) setPacoteCompra(achado);
      })
      .catch(() => setIndisponivel(true))
      .finally(() => setCarregando(false));
  }, [slug]);

  const servicoDaVariacao = dados?.servicos.find((s) => s.variacoes.some((v) => v.id === variacaoId)) || null;
  const variacao = servicoDaVariacao?.variacoes.find((v) => v.id === variacaoId) || null;

  // Mudou servico/profissional/dia: zera o horario escolhido e mostra o
  // carregando (nos handlers, pra nao fazer setState sincrono no efeito).
  const recomecarHorario = () => { setInicio(null); setHorarios([]); setCarregandoHorarios(true); };

  // Situacao dos 14 dias pro servico + profissional escolhidos. Se o dia
  // escolhido estiver fechado, pula pro primeiro dia com horario.
  useEffect(() => {
    if (!variacaoId || !especialistaId) return;
    let vivo = true;
    api.get(`/publico/agenda/${slug}/dias`, { params: { variacaoId, especialistaId } })
      .then((r) => {
        if (!vivo) return;
        const mapa = Object.fromEntries((r.data.dias || []).map((d) => [d.dia, d.status]));
        setStatusDias(mapa);
        if (['fechado', 'lotado'].includes(mapa[dia])) {
          const melhor = (r.data.dias || []).find((d) => d.status === 'livre' || d.status === 'poucos');
          if (melhor && melhor.dia !== dia) { setInicio(null); setHorarios([]); setCarregandoHorarios(true); setDia(melhor.dia); }
        }
      })
      .catch(() => { if (vivo) setStatusDias({}); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- so ao trocar servico/profissional
  }, [slug, variacaoId, especialistaId]);

  useEffect(() => {
    if (!variacaoId || !especialistaId || !dia) return;
    api.get(`/publico/agenda/${slug}/horarios`, { params: { variacaoId, especialistaId, data: dia } })
      .then((r) => setHorarios(r.data.horarios || []))
      .catch(() => setHorarios([]))
      .finally(() => setCarregandoHorarios(false));
  }, [slug, variacaoId, especialistaId, dia]);

  // Servico aberto na janela de detalhes (foto + descricao).
  const [detalhe, setDetalhe] = useState(null);
  const escolherVariacao = (servico, v) => {
    recomecarHorario();
    setPasso('horario');
    setPacoteModeloId(null);
    setVariacaoId(v.id);
    setEspecialistaId(servico.profissionais.length === 1 ? servico.profissionais[0].id : null);
  };

  // "Resgatar" o brinde: abre o servico do presente direto na escolha do horario.
  const resgatarPresente = () => {
    const b = presente?.brinde;
    const s = b && dados?.servicos.find((x) => x.id === b.produtoId || x.variacoes.some((v) => v.id === b.variacaoId));
    if (!s) return;
    escolherVariacao(s, s.variacoes.find((v) => v.id === b.variacaoId) || s.variacoes[0]);
  };

  // A janela tem 2 passos: 'horario' (profissional, dia e horario) e 'dados'.
  const [passo, setPasso] = useState('horario');
  const [pedeCpf, setPedeCpf] = useState(false);
  const [cpf, setCpf] = useState('');
  const fecharAgendamento = useCallback(() => {
    setVariacaoId(null); setEspecialistaId(null); setInicio(null); setHorarios([]); setErro(null); setPasso('horario'); setPacoteModeloId(null);
  }, []);

  // O brinde vale so pro servico dele; o desconto vale pra qualquer um.
  const presenteValeAqui = !!presente && (presente.tipo === 'DESCONTO' || presente.brinde?.produtoId === servicoDaVariacao?.id);
  const precoComPresente = variacao ? (presenteValeAqui ? (presente.tipo === 'BRINDE' ? 0 : Math.max(0, variacao.preco - descontoDoPresente(presente, variacao.preco))) : variacao.preco) : null;

  const agendar = async (e, contaPronta) => {
    e?.preventDefault();
    // Agendar exige a conta: o codigo do WhatsApp confirma o numero (e o negocio capta o cliente).
    if (!cabecalhoCliente().Authorization) { setPasso('dados'); return; }
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post(`/publico/agenda/${slug}/agendamentos`, { variacaoId, especialistaId, inicio, nome: nome.trim() || contaPronta?.nome || sessaoCliente?.conta?.nome || '', telefone: contaPronta?.telefone || sessaoCliente?.conta?.telefone || telefone, presente: presenteValeAqui ? presente.codigo : undefined, pacoteModeloId: !presenteValeAqui && pacoteModeloId ? pacoteModeloId : undefined, pacoteNaLoja: pacoteNaLoja || undefined, cpfCnpj: pedeCpf && cpf.trim() ? cpf.trim() : undefined }, { headers: cabecalhoCliente() });
      setConfirmado(r.data);
    } catch (err) {
      if (err.response?.data?.codigo === 'SEM_SESSAO') { sairDaConta(); return; }
      setErro(err.response?.data?.erro || 'Não foi possível agendar. Tente de novo.');
      // O Pix do sinal precisa do CPF de quem paga: abre o campo e tenta de novo.
      if (err.response?.data?.codigo === 'PEDE_CPF') setPedeCpf(true);
      if (err.response?.data?.codigo === 'HORARIO_OCUPADO') {
        setHorarios((hs) => hs.filter((h) => h.inicio !== inicio));
        setInicio(null);
        setPasso('horario');
      }
    } finally {
      setEnviando(false);
    }
  };

  if (carregando) {
    return <div className="min-h-screen grid place-items-center bg-[var(--bg-app)]"><Loader2 className="animate-spin text-[var(--text-muted)]" /></div>;
  }

  if (indisponivel || !dados) {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--bg-app)] px-4">
        <div className="text-center max-w-sm">
          <Calendar className="mx-auto text-[var(--text-muted)]" />
          <h1 className="text-lg font-semibold text-[var(--text-main)] mt-3">Agenda online indisponível</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">Fale com o estabelecimento pelo WhatsApp para marcar seu horário.</p>
        </div>
      </div>
    );
  }

  const ap = dados.aparencia || {};
  // Escolheu o horario sem estar logado: antes de confirmar vem a conta.
  const passoAtual = passo === 'dados' && !sessaoCliente?.conta ? 'conta' : passo;
  const Envoltorio = passoAtual === 'conta' ? 'div' : 'form';
  const apSemCapa = { ...ap, capa: null, banner: null, aviso: '' };

  if (confirmado) {
    if (confirmado.compraPacote) {
      return (
        <VisualPublico aparencia={apSemCapa}>
          <CompraPacote slug={slug} sessao={sessaoCliente} compraInicial={confirmado.compraPacote} onFechar={() => { fecharAgendamento(); setConfirmado(null); window.scrollTo(0, 0); }} />
        </VisualPublico>
      );
    }
    if (confirmado.sinal) return <VisualPublico aparencia={apSemCapa}><TelaSinal slug={slug} confirmado={confirmado} /></VisualPublico>;
    return (
      <VisualPublico aparencia={apSemCapa}>
      <div className="min-h-screen grid place-items-center bg-[var(--bg-app)] px-4">
        <div className="text-center max-w-sm">
          <CheckCircle2 size={40} className="mx-auto text-[var(--success)]" />
          <h1 className="text-xl font-semibold text-[var(--text-main)] mt-3">Horário reservado</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-2">
            {confirmado.agendamento.servico} · {new Date(confirmado.agendamento.data).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })} às {hora(confirmado.agendamento.data)}
          </p>
          {confirmado.pacote && (
            <p className="text-sm text-[var(--text-secondary)] mt-2">
              Usando seu pacote {confirmado.pacote.nome}. {confirmado.pacote.restantes > 0 ? `Depois deste, sobram ${confirmado.pacote.restantes} sessão(ões).` : 'Esta é a última sessão do pacote.'}
            </p>
          )}
          <p className="text-sm text-[var(--text-muted)] mt-3">{confirmado.mensagem}</p>
          {ap.mensagemFinal && <p className="text-sm text-[var(--text-secondary)] mt-3 whitespace-pre-line">{ap.mensagemFinal}</p>}
          <Button variant="secondary" fullWidth className="mt-6 min-h-[44px]" onClick={() => { fecharAgendamento(); setConfirmado(null); window.scrollTo(0, 0); }}>
            Agendar outro serviço
          </Button>
        </div>
      </div>
      </VisualPublico>
    );
  }

  const servico = servicoDaVariacao;

  if (pacoteCompra) {
    return (
      <VisualPublico aparencia={apSemCapa}>
        <CompraPacote slug={slug} pacote={pacoteCompra} sessao={sessaoCliente} onFechar={() => { setPacoteCompra(null); window.scrollTo(0, 0); }} />
      </VisualPublico>
    );
  }

  // Agenda com "Pedir conta ao entrar": depois da capa (ou direto, sem capa),
  // quem nao entrou ainda faz login ou cadastro antes dos horarios.
  if (ap.exigirConta && !sessaoCliente?.conta && !(abertura && ap.capa)) {
    return (
      <VisualPublico aparencia={apSemCapa}>
        <PortaoConta tipo="agenda" slug={slug} negocio={{ ...dados.negocio, nome: ap.titulo || dados.negocio.nome }} />
      </VisualPublico>
    );
  }

  return (
    <VisualPublico aparencia={ap}>
      {abertura && ap.capa && (
        <Abertura negocio={{ ...dados.negocio, nome: ap.titulo || dados.negocio.nome }} ap={{ ...ap, textoEntrar: ap.textoEntrar || 'Agendar horário' }} onEntrar={entrarNaAgenda} />
      )}
      <div className="max-w-xl mx-auto px-4 py-8 space-y-8">
        <div>
          <header className="flex items-center gap-3">
            {dados.negocio.logo && <img src={dados.negocio.logo} alt="" className="w-11 h-11 rounded-xl object-cover" />}
            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-[var(--text-main)]">{ap.titulo || dados.negocio.nome}</h1>
              <p className="text-sm text-[var(--text-muted)]">Agende seu horário</p>
            </div>
            <a href={`/conta?de=${slug}`} aria-label="Minha conta" title={sessaoCliente?.conta?.nome || 'Minha conta'}
              className="flex-none w-11 h-11 grid place-items-center rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-main)]">
              <UserRound size={21} strokeWidth={1.8} />
            </a>
          </header>
          <div className="-mt-2"><Apresentacao aparencia={ap} /></div>
        </div>

        {dados.servicos.length === 0 && (
          <p className="text-sm text-[var(--text-muted)]">Nenhum serviço disponível para agendamento online no momento.</p>
        )}

        {presente && <div><SeloPresente presente={presente} resgatado={presenteValeAqui && presente.tipo === 'BRINDE'} onResgatar={presente.tipo === 'BRINDE' ? resgatarPresente : undefined} /></div>}
        {dados.servicos.length > 0 && (
          <Etapa numero={1} titulo="Escolha o serviço">
            <div className="space-y-4">
              {gruposServico(dados.servicos).map((g) => (
                <div key={g.nome || '_'} className="space-y-2">
                  {ap.banners?.[g.categoria] ? (
                    <div className="relative overflow-hidden rounded-2xl aspect-[16/5] max-h-36 w-full">
                      <img src={ap.banners[g.categoria]} alt="" className="absolute inset-0 w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-gradient-to-r from-black/45 via-black/10 to-transparent" />
                      <h3 className="absolute left-4 bottom-3 m-0 text-white text-lg font-semibold drop-shadow">{g.categoria}</h3>
                    </div>
                  ) : g.nome && <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">{g.nome}</p>}
                  <div className="grid gap-2">
                    {g.servicos.flatMap((s) => s.variacoes.map((v) => (
                      <div key={v.id} className={clsx('rounded-xl border transition-colors', variacaoId === v.id ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)] bg-[var(--bg-card)]')}>
                        <button type="button" aria-pressed={variacaoId === v.id} onClick={() => escolherVariacao(s, v)} className="w-full flex items-center gap-3 px-3 pt-2.5 pb-1.5 text-left">
                          {s.imagemUrl && <img src={s.imagemUrl} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />}
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-semibold text-[var(--text-main)]">{s.nome}{s.variacoes.length > 1 ? ` · ${v.nome}` : ''}</span>
                            {ap.mostrarDuracao !== false && <span className="flex items-center gap-1 text-xs text-[var(--text-muted)] mt-0.5"><Clock size={12} />{v.duracaoMin} min</span>}
                            {(dados.pacotes || []).some((p) => p.produtoId === s.id) && (
                              <span className="inline-block mt-1 rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--success-text)]">Pacote com desconto</span>
                            )}
                          </span>
                          <span className="text-sm font-semibold text-[var(--text-main)] tabular-nums">{fmtBRL(v.preco)}</span>
                        </button>
                        {s.descricao && (
                          <button type="button" onClick={() => setDetalhe({ s, v })} className="w-full flex items-center gap-1 px-3 pb-2.5 text-left text-xs text-[var(--text-muted)]">
                            <span className="flex-1 min-w-0 line-clamp-1">{s.descricao}</span>
                            <span className="shrink-0 inline-flex items-center font-semibold text-[var(--primary)]">Ver detalhes<ChevronRight size={14} /></span>
                          </button>
                        )}
                      </div>
                    )))}
                  </div>
                </div>
              ))}
            </div>
            {detalhe && (
              <DetalheServico
                s={detalhe.s} v={detalhe.v} mostrarDuracao={ap.mostrarDuracao !== false}
                onFechar={() => setDetalhe(null)}
                onEscolher={() => { escolherVariacao(detalhe.s, detalhe.v); setDetalhe(null); }}
              />
            )}
          </Etapa>
        )}

        {servico && variacao && (
          // Na etapa da conta o login tem os proprios formularios: nada de form dentro de form.
          <Envoltorio {...(passoAtual === 'conta' ? {} : { onSubmit: agendar })}>
            <JanelaAgendar
              s={servico} v={variacao} mostrarDuracao={ap.mostrarDuracao !== false}
              onFechar={fecharAgendamento}
              onVoltar={passo === 'dados' ? () => { setPasso('horario'); setErro(null); } : undefined}
              // Cliente ja logado nao passa pela etapa da conta: sao so 2 passos.
              passo={sessaoCliente?.conta
                ? (passoAtual === 'dados' ? 'Passo 2 de 2 · confirmar' : 'Passo 1 de 2 · dia e horário')
                : passoAtual === 'conta' ? 'Passo 2 de 3 · sua conta' : passoAtual === 'dados' ? 'Passo 3 de 3 · confirmar' : 'Passo 1 de 3 · dia e horário'}
              rodape={passoAtual === 'conta' ? (
                <p className="text-center text-sm text-[var(--text-muted)] py-2.5">Entre ou crie sua conta pra confirmar</p>
              ) : passo === 'dados' && inicio ? (
                <Button type="submit" variant="primary" size="lg" fullWidth loading={enviando}>
                  {pacoteModeloId && !presenteValeAqui && dados.pacotePagamento !== 'LOJA' && !(dados.pacotePagamento === 'AMBOS' && pacoteNaLoja) ? 'Reservar e pagar o pacote' : `${ap.textoBotao || 'Confirmar'} ${hora(inicio)}`}
                </Button>
              ) : inicio ? (
                <Button type="button" variant="primary" size="lg" fullWidth onClick={() => setPasso('dados')}>Continuar · {hora(inicio)}</Button>
              ) : (
                <p className="text-center text-sm text-[var(--text-muted)] py-2.5">{especialistaId ? 'Escolha um horário' : 'Escolha o profissional'}</p>
              )}
            >
            {passo === 'horario' && servico.profissionais.length > 1 && (
              <Etapa numero={1} titulo="Com quem?">
                <div className="flex flex-wrap gap-2">
                  <Escolha ativo={especialistaId === QUALQUER} onClick={() => { recomecarHorario(); setEspecialistaId(QUALQUER); }} className="flex items-center gap-2">
                    <User size={14} className="text-[var(--text-muted)]" />
                    <span className="text-sm font-medium text-[var(--text-main)]">Qualquer profissional</span>
                  </Escolha>
                  {servico.profissionais.map((p) => (
                    <Escolha key={p.id} ativo={especialistaId === p.id} onClick={() => { recomecarHorario(); setEspecialistaId(p.id); }} className="flex items-center gap-2">
                      <User size={14} className="text-[var(--text-muted)]" />
                      <span className="text-sm font-medium text-[var(--text-main)]">{p.nome}</span>
                    </Escolha>
                  ))}
                </div>
              </Etapa>
            )}

            {passo === 'horario' && especialistaId && (
              <Etapa numero={servico.profissionais.length > 1 ? 2 : 1} titulo="Dia e horário">
                <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
                  {dias.map((d) => {
                    const st = statusDias[d.iso];
                    return (
                      <Escolha
                        key={d.iso}
                        ativo={dia === d.iso}
                        disabled={st === 'fechado'}
                        ariaLabel={`${d.semana} ${d.dia}${st ? `: ${NOME_DIA[st]}` : ''}`}
                        onClick={() => { if (d.iso !== dia) { recomecarHorario(); setDia(d.iso); } }}
                        className="flex-shrink-0 w-16 text-center"
                      >
                        <span className="block text-xs text-[var(--text-muted)] capitalize">{d.semana}</span>
                        <span className={clsx('block text-sm font-semibold text-[var(--text-main)]', st === 'fechado' && 'line-through')}>{d.dia}</span>
                        <span className="block mx-auto mt-1 w-1.5 h-1.5 rounded-full" style={{ background: COR_DIA[st] || 'transparent' }} aria-hidden="true" />
                      </Escolha>
                    );
                  })}
                </div>
                {Object.keys(statusDias).length > 0 && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]" aria-hidden="true">
                    <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: COR_DIA.livre }} />Livre</span>
                    <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: COR_DIA.poucos }} />Poucos horários</span>
                    <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: COR_DIA.lotado }} />Lotado</span>
                    <span className="inline-flex items-center gap-1"><span className="line-through">12</span>Fechado</span>
                  </div>
                )}
                {carregandoHorarios ? (
                  <Loader2 size={18} className="animate-spin text-[var(--text-muted)]" />
                ) : horarios.length === 0 ? (
                  <div className="space-y-3">
                    <p className="text-sm text-[var(--text-muted)]">
                      {statusDias[dia] === 'fechado' ? 'Fechado neste dia. Escolha outro.' : 'Sem horários livres neste dia. Tente outro.'}
                    </p>
                    {statusDias[dia] !== 'fechado' && <AviseSeVagar slug={slug} variacaoId={variacaoId} especialistaId={especialistaId} dia={dia} />}
                  </div>
                ) : (
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                    {horarios.map((h) => (
                      <Escolha key={h.inicio} ativo={inicio === h.inicio} onClick={() => { setInicio(h.inicio); setPasso('dados'); setErro(null); }} className="text-center">
                        <span className="text-sm font-semibold text-[var(--text-main)] tabular-nums">{hora(h.inicio)}</span>
                      </Escolha>
                    ))}
                  </div>
                )}
              </Etapa>
            )}

            {passoAtual === 'conta' && inicio && (
              <div className="space-y-4">
                <div className="flex items-center gap-3 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                  <Calendar size={18} className="text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                  <p className="flex-1 min-w-0 text-sm font-semibold text-[var(--text-main)]">{diaPorExtenso(inicio)} às {hora(inicio)}</p>
                  <button type="button" onClick={() => { setPasso('horario'); setErro(null); }} className="min-h-11 px-1 text-sm font-semibold text-[var(--primary)]">Trocar</button>
                </div>
                <EntrarCliente inline slug={slug} motivo={presenteValeAqui ? 'Pra usar seu presente e confirmar o horário.' : 'Pra confirmar o horário.'} />
              </div>
            )}

            {passoAtual === 'dados' && inicio && (
              <div className="space-y-4">
                <div className="flex items-center gap-3 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                  <Calendar size={18} className="text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                  <div className="flex-1 min-w-0 text-sm">
                    <p className="font-semibold text-[var(--text-main)]">{diaPorExtenso(inicio)} às {hora(inicio)}</p>
                    {especialistaId !== QUALQUER && servico.profissionais.length > 1 && <p className="text-[var(--text-muted)]">com {servico.profissionais.find((x) => x.id === especialistaId)?.nome}</p>}
                  </div>
                  <button type="button" onClick={() => { setPasso('horario'); setErro(null); }} className="min-h-11 px-1 text-sm font-semibold text-[var(--primary)]">Trocar</button>
                </div>

                {erro && (
                  <div role="alert" className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[var(--danger-soft)]">
                    <AlertCircle size={16} className="text-[var(--danger)] mt-0.5" />
                    <p className="text-sm text-[var(--danger-text)]">{erro}</p>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-main)] px-3.5 py-2.5 text-sm">
                  <span className="min-w-0 truncate text-[var(--text-secondary)]">Agendando como <strong className="text-[var(--text-main)]">{sessaoCliente?.conta?.nome || sessaoCliente?.conta?.telefone}</strong> · {sessaoCliente?.conta?.telefone}</span>
                  <button type="button" onClick={sairDaConta} className="min-h-11 shrink-0 font-semibold text-[var(--text-main)]">Trocar</button>
                </div>
                {!sessaoCliente?.conta?.nome && <Input label="Nome" value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" required />}
                {!presenteValeAqui && (
                  <EscolhaPacote
                    pacotes={(dados.pacotes || []).filter((p) => p.produtoId === servico.id)}
                    precoSessao={variacao.preco} valor={pacoteModeloId} onChange={setPacoteModeloId}
                    modo={dados.pacotePagamento} naLoja={pacoteNaLoja} onNaLoja={setPacoteNaLoja}
                  />
                )}
                {presente ? (
                  presenteValeAqui ? (
                    <div className="space-y-1.5">
                      <SeloPresente presente={presente} resgatado />
                      <p className="m-0 text-sm text-[var(--text-secondary)]">{fmtBRL(variacao?.preco)} sai por <strong className="text-[var(--success-text)]">{precoComPresente > 0 ? fmtBRL(precoComPresente) : 'grátis'}</strong></p>
                    </div>
                  ) : <SeloPresente presente={presente} onResgatar={resgatarPresente} />
                ) : <CampoPresente hook={presenteHook} />}
                {pedeCpf && (
                  <Input label="CPF (para gerar o Pix do sinal)" inputMode="numeric" placeholder="000.000.000-00" value={cpf} onChange={(e) => setCpf(e.target.value)} autoComplete="off" required />
                )}
              </div>
            )}
            </JanelaAgendar>
          </Envoltorio>
        )}
      </div>
    </VisualPublico>
  );
}
