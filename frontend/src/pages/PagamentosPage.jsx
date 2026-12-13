import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Plus, RefreshCw, QrCode, Link as LinkIcon, Copy, ExternalLink, ChevronRight, Undo2 } from 'lucide-react';
import {
  Button, Badge, EmptyState, Input, Select, useToast, BotaoExportar,
  Pagina, FaixaNumeros, Numero, ColunasPagina, Painel, LinhaInfo, BarraFerramentas, AbasPilula,
} from '../components/ui';
import Modal, { RodapeModal } from '../components/Modal';
import { useAcaoTopo } from '../hooks/useAcaoTopo';
import { copiarTexto } from '../components/pedidos/util';
import pagamentosService from '../services/pagamentosService';
import { formatarCpfCnpj, erroCpfCnpj, limparCpfCnpj } from '../utils/cpfCnpj';
import { novaChave } from '../utils/chaveRepeticao';

// Provedores suportados + o tipo de credencial que cada um exige (espelha
// backend/src/adapters/pagamento/index.js).
const PROVEDORES = [
  { id: 'MERCADO_PAGO', nome: 'Mercado Pago', tipoCredencial: 'MERCADO_PAGO_KEY' },
  { id: 'ASAAS', nome: 'Asaas', tipoCredencial: 'ASAAS_KEY' },
  { id: 'PAGARME', nome: 'Pagar.me', tipoCredencial: 'PAGARME_KEY' },
];
const NOME_PROVEDOR = Object.fromEntries(PROVEDORES.map((p) => [p.id, p.nome]));

// Situação: rótulo, cor do Badge e grupo da aba (espelha o mockup).
const STATUS = {
  PENDENTE: { rotulo: 'Aguardando', variant: 'warning', grupo: 'pend' },
  PAGO: { rotulo: 'Pago', variant: 'success', grupo: 'pago' },
  EXPIRADO: { rotulo: 'Vencida', variant: 'danger', grupo: 'venc' },
  CANCELADO: { rotulo: 'Cancelada', variant: 'neutral', grupo: 'venc' },
  ESTORNADO: { rotulo: 'Estornada', variant: 'neutral', grupo: 'venc' },
};

const OBS_STATUS = {
  PENDENTE: 'Quando o provedor confirmar o pagamento, a situação muda aqui. Use "Atualizar situação" para consultar agora.',
  PAGO: 'Pagamento confirmado pelo provedor.',
  EXPIRADO: 'Venceu sem pagamento. Para cobrar de novo, gere uma nova cobrança com o mesmo valor.',
  CANCELADO: 'Cobrança cancelada não pode ser paga. Gere uma nova se precisar.',
  ESTORNADO: 'Valor devolvido ao cliente. Nada mais a fazer aqui.',
};

const ORIGENS = {
  AGENDAMENTO: 'Sinal de agendamento',
  PEDIDO: 'Pedido',
  VENDA: 'Venda',
  PACOTE: 'Pacote',
  AVULSA: 'Avulsa',
};

const METODOS = { PIX: 'Pix', LINK: 'Link', CARTAO: 'Cartão', RECORRENCIA: 'Recorrência' };

// Limite que a API devolve por listagem (backend: take 100).
const LIMITE_API = 100;

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const hhmm = (d) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const mesmoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "hoje 14:32", "ontem 18:20" ou "22/11 09:30". */
function fmtQuando(valor) {
  if (!valor) return '—';
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return '—';
  const hoje = new Date();
  const ontem = new Date(hoje);
  ontem.setDate(hoje.getDate() - 1);
  if (mesmoDia(d, hoje)) return `hoje ${hhmm(d)}`;
  if (mesmoDia(d, ontem)) return `ontem ${hhmm(d)}`;
  const dia = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  return `${dia} ${hhmm(d)}`;
}

const noMesAtual = (valor, agora) => {
  if (!valor) return false;
  const d = new Date(valor);
  return d.getFullYear() === agora.getFullYear() && d.getMonth() === agora.getMonth();
};

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// O detalhe fica fixo na coluna da direita só quando ela cabe ao lado da
// lista; abaixo disso a coluna desce para o fim da página, então o detalhe
// abre em modal (senão o "Ver" parece não fazer nada).
function useTelaLarga() {
  const consulta = '(min-width: 1280px)';
  const [larga, setLarga] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(consulta).matches : true));
  useEffect(() => {
    const mq = window.matchMedia(consulta);
    const aoMudar = () => setLarga(mq.matches);
    mq.addEventListener('change', aoMudar);
    return () => mq.removeEventListener('change', aoMudar);
  }, []);
  return larga;
}

const subtituloCobranca = (c) =>
  `${METODOS[c.metodo] || c.metodo} · ${ORIGENS[c.origem] || c.origem}${c.refId ? ` · ref. ${String(c.refId).slice(0, 8)}` : ''}`;

export default function PagamentosPage() {
  const toast = useToast();
  const [cobrancas, setCobrancas] = useState([]);
  // Somas feitas no servidor: a lista traz só as 100 mais recentes.
  const [resumoServidor, setResumoServidor] = useState(null);
  useEffect(() => {
    let vivo = true;
    pagamentosService.resumoCobrancas().then((r) => { if (vivo) setResumoServidor(r); }).catch(() => {});
    return () => { vivo = false; };
  }, [cobrancas]);
  const [carregando, setCarregando] = useState(true);
  const [drawerAberto, setDrawerAberto] = useState(false);
  const [configAtiva, setConfigAtiva] = useState(false);
  const [provedorSalvo, setProvedorSalvo] = useState('');
  const [aba, setAba] = useState('todas');
  const [origem, setOrigem] = useState('');
  const [selId, setSelId] = useState(null);
  const [detalheAberto, setDetalheAberto] = useState(false);
  const [sincronizandoId, setSincronizandoId] = useState(null);
  const [estornoId, setEstornoId] = useState(null);
  const telaLarga = useTelaLarga();

  const ver = (id) => {
    setSelId(id);
    setDetalheAberto(true);
  };

  const carregar = async () => {
    setCarregando(true);
    try {
      const [cfg, cobs] = await Promise.all([
        pagamentosService.obterConfig().catch(() => null),
        pagamentosService.listarCobrancas().catch(() => []),
      ]);
      setCobrancas(cobs);
      setConfigAtiva(!!(cfg?.provedor && cfg?.ativo));
      setProvedorSalvo(cfg?.provedor || '');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    carregar();
  }, []);

  useAcaoTopo(
    <Button
      size="sm"
      icon={Plus}
      onClick={() => setDrawerAberto(true)}
      disabled={!configAtiva}
      title={!configAtiva ? 'Conecte sua conta em Configurações › Integrações antes de cobrar' : undefined}
    >
      Nova cobrança
    </Button>,
    [configAtiva]
  );

  const aoEstornar = (atualizada, valor) => {
    if (atualizada) setCobrancas((lista) => lista.map((c) => (c.id === atualizada.id ? { ...c, ...atualizada } : c)));
    pagamentosService.resumoCobrancas().then(setResumoServidor).catch(() => {});
    setEstornoId(null);
    toast.success(`Estorno feito: ${fmtBRL(valor)} devolvidos.`);
  };

  const sincronizar = async (id) => {
    setSincronizandoId(id);
    try {
      const atualizada = await pagamentosService.sincronizar(id);
      setCobrancas((lista) => lista.map((c) => (c.id === id ? { ...c, ...atualizada } : c)));
      toast.success('Situação atualizada.');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Falha ao sincronizar.');
    } finally {
      setSincronizandoId(null);
    }
  };

  const aoCriarCobranca = (nova) => {
    setCobrancas((lista) => [nova, ...lista]);
    setAba('todas');
    setOrigem('');
    setDrawerAberto(false);
    // Já mostra o Pix ou o link da cobrança que acabou de nascer.
    ver(nova.id);
  };

  // --- Números do topo (calculados das cobranças carregadas) ---
  const numeros = useMemo(() => {
    const agora = new Date();
    const semanaAtras = agora.getTime() - 7 * 24 * 60 * 60 * 1000;
    const soma = (lista) => lista.reduce((s, c) => s + Number(c.valor || 0), 0);

    const pagasMes = cobrancas.filter((c) => c.status === 'PAGO' && noMesAtual(c.pagoEm || c.atualizadoEm, agora));
    const pendentes = cobrancas.filter((c) => c.status === 'PENDENTE');
    const vencidas = cobrancas.filter((c) => c.status === 'EXPIRADO');
    const vencidasSemana = vencidas.filter((c) => {
      const t = new Date(c.vencimento || c.atualizadoEm).getTime();
      return Number.isFinite(t) && t >= semanaAtras;
    });
    const estornadasMes = cobrancas.filter((c) => c.status === 'ESTORNADO' && noMesAtual(c.atualizadoEm, agora));
    const pagasComHora = cobrancas.filter((c) => c.status === 'PAGO' && c.pagoEm && c.criadoEm);
    const rapidas = pagasComHora.filter((c) => new Date(c.pagoEm) - new Date(c.criadoEm) <= 10 * 60 * 1000);

    return {
      ...(resumoServidor || {}),
      mes: agora.toLocaleDateString('pt-BR', { month: 'long' }),
      ...(resumoServidor ? {} : {
      recebido: soma(pagasMes), qtdPagasMes: pagasMes.length,
      aguardando: soma(pendentes), qtdPendentes: pendentes.length,
      vencido: soma(vencidas), qtdVencidasSemana: vencidasSemana.length,
      estornado: soma(estornadasMes), qtdEstornadas: estornadasMes.length,
      pctRapido: pagasComHora.length ? Math.round((rapidas.length / pagasComHora.length) * 100) : null,
      qtdPagasComHora: pagasComHora.length,
      }),
    };
  }, [cobrancas, resumoServidor]);

  // --- Filtros da tabela ---
  const daOrigem = useMemo(
    () => (origem ? cobrancas.filter((c) => c.origem === origem) : cobrancas),
    [cobrancas, origem]
  );
  const contagem = useMemo(() => {
    // Sem filtro de origem, a contagem é a do servidor (todas as cobranças).
    if (!origem && resumoServidor?.porStatus) {
      const s = resumoServidor.porStatus;
      return {
        todas: resumoServidor.total || 0, pend: s.PENDENTE || 0, pago: s.PAGO || 0,
        venc: (s.EXPIRADO || 0) + (s.CANCELADO || 0) + (s.ESTORNADO || 0),
      };
    }
    const qtd = { todas: daOrigem.length, pend: 0, pago: 0, venc: 0 };
    daOrigem.forEach((c) => {
      const g = STATUS[c.status]?.grupo;
      if (g) qtd[g] += 1;
    });
    return qtd;
  }, [daOrigem, origem, resumoServidor]);
  const visiveis = useMemo(
    () => (aba === 'todas' ? daOrigem : daOrigem.filter((c) => STATUS[c.status]?.grupo === aba)),
    [daOrigem, aba]
  );

  const selecionada = visiveis.find((c) => c.id === selId) || visiveis[0] || null;
  // No modal vale a cobrança tocada, mesmo que um filtro a tire da lista.
  const noModal = !telaLarga && detalheAberto ? cobrancas.find((c) => c.id === selId) || null : null;

  const abas = [
    { valor: 'todas', rotulo: 'Todas', qtd: contagem.todas },
    { valor: 'pend', rotulo: 'Aguardando', qtd: contagem.pend },
    { valor: 'pago', rotulo: 'Pagas', qtd: contagem.pago },
    { valor: 'venc', rotulo: 'Vencidas, canceladas e estornadas', curto: 'Vencidas e outras', qtd: contagem.venc },
  ];
  // No celular o nome comprido da última aba ocupava uma linha inteira.
  const abasNaTela = abas.map((a) => (a.curto
    ? { ...a, rotulo: <><span className="sm:hidden">{a.curto}</span><span className="max-sm:hidden">{a.rotulo}</span></> }
    : a));

  const montarDados = () => ({
    nome: 'cobrancas',
    titulo: 'Cobranças',
    periodo: '',
    filtrosAtivos: [
      aba !== 'todas' && `Situação: ${abas.find((a) => a.valor === aba)?.rotulo}`,
      origem && `Origem: ${ORIGENS[origem]}`,
    ].filter(Boolean),
    secoes: [{
      titulo: 'Cobranças',
      colunas: [
        { chave: 'criada', label: 'Criada' },
        { chave: 'origem', label: 'Origem' },
        { chave: 'metodo', label: 'Método' },
        { chave: 'valor', label: 'Valor' },
        { chave: 'situacao', label: 'Situação' },
        { chave: 'vence', label: 'Vence' },
        { chave: 'pago', label: 'Pago em' },
      ],
      linhas: visiveis.map((c) => ({
        criada: fmtQuando(c.criadoEm),
        origem: `${ORIGENS[c.origem] || c.origem}${c.refId ? ` (${c.refId})` : ''}`,
        metodo: METODOS[c.metodo] || c.metodo,
        valor: Number(c.valor || 0),
        situacao: STATUS[c.status]?.rotulo || c.status,
        vence: c.vencimento ? fmtQuando(c.vencimento) : '',
        pago: c.pagoEm ? fmtQuando(c.pagoEm) : '',
      })),
    }],
  });

  const nomeProvedor = provedorSalvo ? NOME_PROVEDOR[provedorSalvo] || provedorSalvo : null;

  return (
    <Pagina>
      <FaixaNumeros>
        <Numero
          rotulo={`Recebido em ${numeros.mes}`}
          valor={fmtBRL(numeros.recebido)}
          detalhe={plural(numeros.qtdPagasMes, 'cobrança paga', 'cobranças pagas')}
          tomDetalhe={numeros.qtdPagasMes ? 'sucesso' : 'neutro'}
          carregando={carregando}
        />
        <Numero
          rotulo="Aguardando pagamento"
          valor={fmtBRL(numeros.aguardando)}
          tom={numeros.qtdPendentes ? 'alerta' : 'neutro'}
          detalhe={plural(numeros.qtdPendentes, 'cobrança em aberto', 'cobranças em aberto')}
          carregando={carregando}
          onClick={() => setAba('pend')}
        />
        <Numero
          rotulo="Vencidas sem pagar"
          valor={fmtBRL(numeros.vencido)}
          tom={numeros.vencido ? 'perigo' : 'neutro'}
          detalhe={`${numeros.qtdVencidas != null ? `${plural(numeros.qtdVencidas, 'cobrança', 'cobranças')} · ` : ''}${plural(numeros.qtdVencidasSemana, 'expirou', 'expiraram')} esta semana`}
          tomDetalhe={numeros.qtdVencidasSemana ? 'perigo' : 'neutro'}
          carregando={carregando}
          onClick={() => setAba('venc')}
        />
        <Numero
          rotulo="Pago em até 10 min"
          valor={numeros.pctRapido == null ? '—' : `${numeros.pctRapido}%`}
          detalhe={numeros.qtdPagasComHora
            ? `de ${plural(numeros.qtdPagasComHora, 'cobrança paga', 'cobranças pagas')}`
            : 'Nenhuma cobrança paga ainda'}
          carregando={carregando}
        />
        <Numero
          rotulo="Estornado no mês"
          valor={fmtBRL(numeros.estornado)}
          detalhe={plural(numeros.qtdEstornadas, 'cobrança', 'cobranças')}
          carregando={carregando}
        />
      </FaixaNumeros>

      <ColunasPagina
        lateral={
          <>
            {telaLarga && (
              <>
                <DetalheCobranca
                  cobranca={selecionada}
                  carregando={carregando}
                  onSincronizar={sincronizar}
                  sincronizando={sincronizandoId === selecionada?.id}
                  onEstornar={setEstornoId}
                />
                <LinhaDoTempo cobranca={selecionada} />
              </>
            )}
            <ResumoRecebimento provedor={provedorSalvo} ativo={configAtiva} carregando={carregando} />
          </>
        }
      >
        <Painel semPadding>
          <BarraFerramentas>
            <AbasPilula abas={abasNaTela} valor={aba} onChange={setAba} rotulo="Situação da cobrança" />
            <div className="ml-auto flex items-center gap-2 max-sm:w-full">
              <label htmlFor="filtro-origem" className="text-xs font-medium text-[var(--text-muted)]">Origem</label>
              <div className="w-48 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0">
                <Select
                  id="filtro-origem"
                  size="sm"
                  value={origem}
                  onChange={(e) => setOrigem(e.target.value)}
                  placeholder="Todas"
                  options={Object.entries(ORIGENS).map(([value, label]) => ({ value, label }))}
                />
              </div>
              <BotaoExportar montarDados={montarDados} desabilitado={!visiveis.length} />
            </div>
          </BarraFerramentas>

          {carregando ? (
            <div className="text-[13px] text-[var(--text-muted)] py-10 text-center">Carregando cobranças...</div>
          ) : cobrancas.length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="Nenhuma cobrança ainda"
              description={configAtiva
                ? 'Gere a primeira cobrança Pix ou link de pagamento para o seu cliente.'
                : 'Conecte sua conta de recebimento para gerar a primeira cobrança.'}
            />
          ) : visiveis.length === 0 ? (
            <div className="text-[13px] text-[var(--text-muted)] py-10 text-center">Nenhuma cobrança com esse filtro.</div>
          ) : (
            <>
            <ListaCelular cobrancas={visiveis} onVer={ver} />
            <div className="overflow-x-auto max-md:hidden">
              <table className="w-full text-[13px]">
                <thead>
                  <tr>
                    {['Criada', 'Origem', 'Método', 'Valor', 'Situação', 'Vence'].map((t) => (
                      <th
                        key={t}
                        className={`${t === 'Valor' ? 'text-right' : 'text-left'} ${t === 'Vence' ? 'max-2xl:hidden' : ''} text-xs font-semibold text-[var(--text-muted)] px-3 py-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border-main)] whitespace-nowrap`}
                      >
                        {t}
                      </th>
                    ))}
                    <th className="text-right text-xs font-semibold text-[var(--text-muted)] px-3 py-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border-main)] whitespace-nowrap">
                      Detalhe
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((c) => {
                    const ativa = telaLarga && selecionada?.id === c.id;
                    const st = STATUS[c.status];
                    const td = `px-3 py-2.5 border-b border-[var(--border-subtle)] whitespace-nowrap ${ativa ? 'bg-[var(--primary-soft)]' : ''}`;
                    return (
                      <tr
                        key={c.id}
                        onClick={() => ver(c.id)}
                        className="cursor-pointer hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                      >
                        <td className={td}>{fmtQuando(c.criadoEm)}</td>
                        <td className={td}>
                          <span className="text-[var(--text-main)] font-medium">{ORIGENS[c.origem] || c.origem}</span>
                          {c.refId && <span className="text-xs text-[var(--text-muted)] ml-1.5">#{String(c.refId).slice(0, 8)}</span>}
                        </td>
                        <td className={td}>{METODOS[c.metodo] || c.metodo}</td>
                        <td className={`${td} text-right font-semibold text-[var(--text-main)] tabular-nums`}>{fmtBRL(c.valor)}</td>
                        <td className={td}>
                          <Badge variant={st?.variant || 'neutral'} size="sm">{st?.rotulo || c.status}</Badge>
                        </td>
                        {/* Em tela média o vencimento fica só no detalhe, para o "Ver" caber sem rolar. */}
                        <td className={`${td} max-2xl:hidden`}>{c.vencimento ? fmtQuando(c.vencimento) : '—'}</td>
                        <td className={`${td} text-right`}>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); ver(c.id); }}
                            aria-label={`Ver cobrança de ${fmtBRL(c.valor)} criada ${fmtQuando(c.criadoEm)}`}
                            aria-pressed={telaLarga ? ativa : undefined}
                            className="font-semibold text-[var(--primary)] underline hover:no-underline"
                          >
                            Ver
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}

          {!carregando && cobrancas.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-xs text-[var(--text-muted)]">
              <span>
                {visiveis.length} de {plural(cobrancas.length, 'cobrança', 'cobranças')}
                {cobrancas.length >= LIMITE_API ? ' (as mais recentes)' : ''}
              </span>
              <span>
                {nomeProvedor
                  ? `Provedor: ${nomeProvedor}${configAtiva ? '' : ' (inativo)'}`
                  : 'Provedor não configurado'}
              </span>
            </div>
          )}
        </Painel>
      </ColunasPagina>

      <NovaCobrancaModal
        aberto={drawerAberto}
        onClose={() => setDrawerAberto(false)}
        onCriada={aoCriarCobranca}
        exigeCpf={provedorSalvo === 'ASAAS'}
      />

      <DetalheCobrancaModal
        cobranca={noModal}
        onClose={() => setDetalheAberto(false)}
        onSincronizar={sincronizar}
        sincronizando={sincronizandoId === noModal?.id}
        onEstornar={setEstornoId}
      />

      <EstornarCobranca
        cobranca={estornoId ? cobrancas.find((c) => c.id === estornoId) || null : null}
        onFechar={() => setEstornoId(null)}
        onEstornada={aoEstornar}
      />
    </Pagina>
  );
}

// --- Celular: uma linha por cobrança; tocar abre o detalhe em modal ---
function ListaCelular({ cobrancas, onVer }) {
  return (
    <ul className="m-0 p-0 list-none md:hidden">
      {cobrancas.map((c) => {
        const st = STATUS[c.status];
        return (
          <li key={c.id} className="border-b border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => onVer(c.id)}
              aria-label={`Ver cobrança de ${fmtBRL(c.valor)} criada ${fmtQuando(c.criadoEm)}`}
              className="w-full min-h-[64px] flex items-center gap-3 px-4 py-3 text-left active:bg-[var(--bg-subtle)]"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-[var(--text-main)] truncate">
                  {ORIGENS[c.origem] || c.origem}
                  {c.refId && <span className="text-xs font-normal text-[var(--text-muted)] ml-1.5">#{String(c.refId).slice(0, 8)}</span>}
                </span>
                <span className="block mt-0.5 text-xs text-[var(--text-muted)] truncate">
                  {METODOS[c.metodo] || c.metodo} · {fmtQuando(c.criadoEm)}
                  {c.status === 'PENDENTE' && c.vencimento ? ` · vence ${fmtQuando(c.vencimento)}` : ''}
                </span>
              </span>
              <span className="flex-shrink-0 flex flex-col items-end gap-1">
                <span className="text-sm font-bold text-[var(--text-main)] tabular-nums">{fmtBRL(c.valor)}</span>
                <Badge variant={st?.variant || 'neutral'} size="sm">{st?.rotulo || c.status}</Badge>
              </span>
              <ChevronRight size={16} className="flex-shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// --- Pix, link e datas da cobrança (painel da direita e modal) ---
function CorpoCobranca({ cobranca: c, emModal = false }) {
  const toast = useToast();
  const Icone = c.metodo === 'PIX' ? QrCode : LinkIcon;
  // No modal (celular) campos e botões têm 44px de altura para o toque.
  const alt = emModal ? 'h-11' : 'h-9';
  const sufixo = emModal ? '-modal' : '';

  const copiar = async (texto, oque) => {
    if (await copiarTexto(texto)) toast.success(`${oque} copiado.`);
    else toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.');
  };

  return (
    <>
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-[10px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center flex-shrink-0" aria-hidden="true">
          <Icone size={18} />
        </div>
        <div className="min-w-0 flex-1 text-xs text-[var(--text-muted)] space-y-0.5">
          <div>Criada {fmtQuando(c.criadoEm)}{c.vencimento ? ` · vence ${fmtQuando(c.vencimento)}` : ''}</div>
          {c.pagoEm && <div className="text-[var(--success-text)] font-semibold">Pago {fmtQuando(c.pagoEm)}</div>}
          <div>Provedor: {NOME_PROVEDOR[c.provedor] || c.provedor}</div>
        </div>
        {emModal && <Badge variant={STATUS[c.status]?.variant || 'neutral'} size="sm">{STATUS[c.status]?.rotulo || c.status}</Badge>}
      </div>

      {c.qrCode && (
        <CampoCopia id={`pix-copia-cola${sufixo}`} rotulo="Pix copia e cola" valor={c.qrCode} emModal={emModal} mono className="mt-4">
          <Button variant="secondary" size="sm" icon={Copy} className={alt} onClick={() => copiar(c.qrCode, 'Pix copia e cola')}>
            Copiar
          </Button>
        </CampoCopia>
      )}

      {c.linkUrl && (
        <CampoCopia id={`link-pagamento${sufixo}`} rotulo="Link de pagamento" valor={c.linkUrl} emModal={emModal} className="mt-3">
          <Button variant="secondary" size="sm" icon={Copy} className={alt} onClick={() => copiar(c.linkUrl, 'Link')}>
            Copiar
          </Button>
          <a
            href={c.linkUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Abrir link de pagamento em nova aba"
            className={`${alt} ${emModal ? 'w-11' : 'w-9'} inline-flex items-center justify-center rounded-lg border border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] flex-shrink-0`}
          >
            <ExternalLink size={14} />
          </a>
        </CampoCopia>
      )}

      {!c.qrCode && !c.linkUrl && (
        <p className="m-0 mt-4 text-xs text-[var(--text-muted)]">O provedor não devolveu Pix nem link para esta cobrança.</p>
      )}
    </>
  );
}

// Texto para copiar (Pix ou link) com os botões ao lado. No modal é um bloco
// de texto, não um campo: assim abrir o modal no celular não joga o foco nele
// nem chama o teclado.
function CampoCopia({ id, rotulo, valor, emModal, mono = false, className, children }) {
  const caixa = `flex-1 min-w-0 px-2.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] text-xs text-[var(--text-main)] ${mono ? 'font-mono' : ''}`;
  return (
    <div className={className}>
      {emModal
        ? <div id={`${id}-rotulo`} className="text-xs font-medium text-[var(--text-muted)] mb-1">{rotulo}</div>
        : <label htmlFor={id} className="block text-xs font-medium text-[var(--text-muted)] mb-1">{rotulo}</label>}
      <div className="flex gap-2">
        {emModal ? (
          <div id={id} aria-labelledby={`${id}-rotulo`} className={`${caixa} h-11 flex items-center select-all`}>
            <span className="truncate">{valor}</span>
          </div>
        ) : (
          <input id={id} readOnly value={valor} onFocus={(e) => e.target.select()} className={`${caixa} h-9`} />
        )}
        {children}
      </div>
    </div>
  );
}

const cobrancaTravada = (c) => c.status === 'PAGO' || c.status === 'ESTORNADO';

// --- Coluna direita: detalhe da cobrança selecionada ---
function DetalheCobranca({ cobranca: c, carregando, onSincronizar, sincronizando, onEstornar }) {
  if (carregando) {
    return (
      <Painel titulo="Detalhe da cobrança">
        <div className="h-20 rounded-lg bg-[var(--bg-subtle)] animate-pulse" />
      </Painel>
    );
  }
  if (!c) {
    return (
      <Painel titulo="Detalhe da cobrança">
        <p className="m-0 text-[13px] text-[var(--text-muted)]">Escolha uma cobrança na tabela para ver o Pix, o link e a situação.</p>
      </Painel>
    );
  }

  const st = STATUS[c.status];

  return (
    <Painel
      titulo={fmtBRL(c.valor)}
      subtitulo={subtituloCobranca(c)}
      acoes={<Badge variant={st?.variant || 'neutral'} size="sm">{st?.rotulo || c.status}</Badge>}
    >
      <CorpoCobranca cobranca={c} />
      <div className="mt-4 flex flex-col gap-2">
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => onSincronizar(c.id)} loading={sincronizando} disabled={cobrancaTravada(c)} className="h-9">
          Atualizar situação
        </Button>
        {c.status === 'PAGO' && onEstornar && (
          <Button variant="secondary" size="sm" icon={Undo2} onClick={() => onEstornar(c.id)} className="h-9">
            Estornar pagamento
          </Button>
        )}
        <p className="m-0 text-xs text-[var(--text-muted)]">{OBS_STATUS[c.status]}</p>
      </div>
    </Painel>
  );
}

// --- Celular e telas estreitas: o mesmo detalhe, em modal ---
function DetalheCobrancaModal({ cobranca: c, onClose, onSincronizar, sincronizando, onEstornar }) {
  if (!c) return null;
  return (
    <Modal isOpen onClose={onClose} title={fmtBRL(c.valor)} description={subtituloCobranca(c)} size="md" fecharAoClicarFora>
      <CorpoCobranca cobranca={c} emModal />
      <p className="m-0 mt-4 text-xs text-[var(--text-muted)]">{OBS_STATUS[c.status]}</p>

      <h4 className="m-0 mt-5 mb-1 text-xs font-bold text-[var(--text-main)]">Linha do tempo</h4>
      <div className="rounded-lg border border-[var(--border-subtle)]">
        <EventosCobranca cobranca={c} />
      </div>

      <RodapeModal>
        <Button variant="secondary" onClick={onClose} className={`max-sm:h-11 ${cobrancaTravada(c) ? '' : 'max-sm:flex-none!'}`}>Fechar</Button>
        {!cobrancaTravada(c) && (
          <Button icon={RefreshCw} onClick={() => onSincronizar(c.id)} loading={sincronizando} className="max-sm:h-11 whitespace-nowrap">
            Atualizar situação
          </Button>
        )}
        {c.status === 'PAGO' && onEstornar && (
          <Button variant="secondary" icon={Undo2} onClick={() => onEstornar(c.id)} className="max-sm:h-11 whitespace-nowrap">
            Estornar
          </Button>
        )}
      </RodapeModal>
    </Modal>
  );
}

// --- Estorno: consulta se pode, mostra o motivo quando não pode, e confirma ---
function EstornarCobranca({ cobranca: c, onFechar, onEstornada }) {
  const toast = useToast();
  const id = c?.id || null;
  const [consulta, setConsulta] = useState({ id: null, dados: null, erro: null });
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!id) return undefined;
    let vivo = true;
    pagamentosService.consultarEstorno(id)
      .then((dados) => { if (vivo) setConsulta({ id, dados, erro: null }); })
      .catch((e) => { if (vivo) setConsulta({ id, dados: null, erro: e.response?.data?.erro || 'Não foi possível consultar o estorno. Tente de novo.' }); });
    return () => { vivo = false; };
  }, [id]);

  if (!c) return null;
  const pronta = consulta.id === id;
  const dados = pronta ? consulta.dados : null;
  const bloqueio = pronta ? (consulta.erro || (dados && !dados.pode ? dados.motivo : null)) : null;
  const pode = !!dados?.pode;

  const confirmar = async () => {
    setEnviando(true);
    try {
      const r = await pagamentosService.estornar(id);
      onEstornada(r.cobranca, r.valor);
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível estornar agora.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal isOpen onClose={enviando ? () => {} : onFechar} title="Estornar pagamento" description={subtituloCobranca(c)} size="sm">
      <div className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-[var(--text-secondary)]">Valor que volta para o cliente</span>
          <strong className="text-xl text-[var(--text-primary)] tabular-nums">{fmtBRL(c.valor)}</strong>
        </div>
        {!pronta && <div className="h-16 rounded-lg bg-[var(--bg-subtle)] animate-pulse" aria-label="Consultando" />}
        {bloqueio && (
          <p role="alert" className="m-0 rounded-lg bg-[var(--warning-soft)] px-3 py-2.5 text-[13px] leading-relaxed text-[var(--warning-text)]">
            {bloqueio}
          </p>
        )}
        {pode && (
          <ul className="m-0 pl-4 space-y-1.5 text-[13px] text-[var(--text-secondary)] leading-relaxed">
            {dados.emDobro && <li>Há outro pagamento desta mesma compra: este é devolvido e a compra continua valendo.</li>}
            <li>O dinheiro volta pelo mesmo meio em que foi pago.</li>
            <li>No Pix costuma cair na hora; no cartão pode aparecer só na próxima fatura.</li>
            <li>Não dá para desfazer depois.</li>
          </ul>
        )}
      </div>
      <RodapeModal>
        <Button variant="secondary" onClick={onFechar} disabled={enviando}>{pode ? 'Voltar' : 'Fechar'}</Button>
        {pode && (
          <Button variant="primary" icon={Undo2} loading={enviando} onClick={confirmar}>Estornar</Button>
        )}
      </RodapeModal>
    </Modal>
  );
}

// --- Coluna direita: linha do tempo (só com as datas que a cobrança tem) ---
function LinhaDoTempo({ cobranca: c }) {
  if (!c) return null;
  return (
    <Painel titulo="Linha do tempo" semPadding>
      <EventosCobranca cobranca={c} />
    </Painel>
  );
}

function EventosCobranca({ cobranca: c }) {
  const eventos = [{ texto: 'Cobrança criada', quando: c.criadoEm, cor: 'var(--text-muted)' }];
  if (c.pagoEm) eventos.push({ texto: 'Pago e confirmado pelo provedor', quando: c.pagoEm, cor: 'var(--success-text)' });
  if (c.status === 'PENDENTE' && c.vencimento) eventos.push({ texto: 'Vence', quando: c.vencimento, cor: 'var(--warning-text)' });
  if (c.status === 'EXPIRADO') eventos.push({ texto: 'Venceu sem pagamento', quando: c.vencimento || c.atualizadoEm, cor: 'var(--danger-text)' });
  if (c.status === 'CANCELADO') eventos.push({ texto: 'Cancelada', quando: c.atualizadoEm, cor: 'var(--text-secondary)' });
  if (c.status === 'ESTORNADO') eventos.push({ texto: 'Estornada', quando: c.atualizadoEm, cor: 'var(--danger-text)' });

  return (
      <ol className="m-0 p-0 list-none">
        {eventos.map((e) => (
          <li key={e.texto}>
            <LinhaInfo
              rotulo={
                <span className="inline-flex items-center gap-2.5">
                  <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: e.cor }} aria-hidden="true" />
                  <span className="text-[var(--text-main)]">{e.texto}</span>
                </span>
              }
            >
              <span className="text-xs text-[var(--text-muted)]">{fmtQuando(e.quando)}</span>
            </LinhaInfo>
          </li>
        ))}
      </ol>
  );
}

// --- Coluna direita: resumo do recebimento (a chave fica em Configurações) ---
function ResumoRecebimento({ provedor, ativo, carregando }) {
  if (carregando) return null;
  return (
    <Painel titulo="Recebimento" subtitulo={provedor && ativo ? 'Cobranças liberadas' : 'Conecte sua conta para cobrar'}>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[13px] text-[var(--text-secondary)]">
          {provedor
            ? `Conta conectada: ${NOME_PROVEDOR[provedor] || provedor}${ativo ? '' : ' (desligada)'}.`
            : 'Nenhuma conta conectada ainda. Use a conta que você já tem no Mercado Pago, Asaas ou Pagar.me.'}
        </p>
        <Link
          to="/app/configuracoes?secao=recebimento"
          className="inline-flex items-center justify-center h-9 px-3 rounded-lg border border-[var(--border-main)] text-[13px] font-semibold text-[var(--text-main)] hover:border-[var(--primary)]"
        >
          {provedor ? 'Trocar conta ou chave' : 'Conectar conta'}
        </Link>
      </div>
    </Painel>
  );
}

// --- Modal "Nova cobrança" ---
const FORM_VAZIO = { valor: '', metodo: 'PIX', descricao: '', origem: 'AVULSA', refId: '', cpfCnpj: '' };

function NovaCobrancaModal({ aberto, onClose, onCriada, exigeCpf = false }) {
  const toast = useToast();
  const [form, setForm] = useState(FORM_VAZIO);
  const [erroCpf, setErroCpf] = useState(null);
  const [enviando, setEnviando] = useState(false);
  // Chave da tentativa: repetir o envio dos mesmos dados devolve a mesma
  // cobranca. Qualquer mudanca no formulario vira uma tentativa nova.
  const chave = useRef(novaChave());
  const travado = useRef(false);
  useEffect(() => { chave.current = novaChave(); }, [form]);

  const limpar = () => {
    chave.current = novaChave();
    setForm(FORM_VAZIO);
    setErroCpf(null);
  };

  const fechar = () => {
    limpar();
    onClose();
  };

  const criar = async (e) => {
    e.preventDefault();
    if (enviando) return;
    const valorNum = Number(String(form.valor).replace(',', '.'));
    if (!Number.isFinite(valorNum) || valorNum <= 0) return toast.error('Informe um valor válido.');
    // Asaas exige CPF/CNPJ de quem paga; nos outros provedores e opcional.
    const erroDoc = erroCpfCnpj(form.cpfCnpj, exigeCpf);
    setErroCpf(erroDoc);
    if (erroDoc) return toast.error(erroDoc);
    const cpfCnpj = limparCpfCnpj(form.cpfCnpj);
    if (travado.current) return undefined; // segundo toque antes de a tela travar o botao
    travado.current = true;
    setEnviando(true);
    try {
      const nova = await pagamentosService.criarCobranca({
        valor: valorNum,
        metodo: form.metodo,
        descricao: form.descricao || undefined,
        origem: form.origem,
        refId: form.refId || undefined,
        pagador: cpfCnpj ? { cpfCnpj } : undefined,
      }, chave.current);
      limpar();
      // A página fecha este modal e abre o detalhe com o Pix ou o link.
      onCriada(nova);
      toast.success('Cobrança criada.');
    } catch (erro) {
      if (erro.response?.data?.campos?.includes('cpfCnpj')) setErroCpf(erro.response.data.erro);
      toast.error(erro.response?.data?.erro || 'Falha ao criar cobrança.');
    } finally {
      travado.current = false;
      setEnviando(false);
    }
    return undefined;
  };

  return (
    <Modal isOpen={aberto} onClose={fechar} title="Nova cobrança" description="Gera um Pix ou link de pagamento." size="sm">
      <form id="form-nova-cobranca" onSubmit={criar} className="space-y-4" noValidate>
        <Input
          label="Valor (R$)"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={form.valor}
          onChange={(e) => setForm({ ...form, valor: e.target.value })}
          placeholder="0,00"
        />
        <Select
          label="Método"
          aria-label="Método"
          value={form.metodo}
          onChange={(e) => setForm({ ...form, metodo: e.target.value })}
          placeholder={null}
          options={[{ value: 'PIX', label: 'Pix (QR + copia e cola)' }, { value: 'LINK', label: 'Link de pagamento' }]}
        />
        <Input
          label="Descrição"
          value={form.descricao}
          onChange={(e) => setForm({ ...form, descricao: e.target.value })}
          placeholder="Ex.: Consulta, Pedido #123"
        />
        {exigeCpf && (
          <Input
            label="CPF ou CNPJ de quem paga"
            inputMode="numeric"
            value={form.cpfCnpj}
            onChange={(e) => { setForm({ ...form, cpfCnpj: formatarCpfCnpj(e.target.value) }); setErroCpf(null); }}
            placeholder="000.000.000-00"
            error={erroCpf}
            hint="O Asaas pede esse dado para gerar a cobrança."
          />
        )}
      </form>
      <RodapeModal>
        <Button variant="secondary" onClick={fechar} className="max-sm:h-11">Cancelar</Button>
        <Button type="submit" form="form-nova-cobranca" loading={enviando} className="max-sm:h-11">
          Gerar cobrança
        </Button>
      </RodapeModal>
    </Modal>
  );
}
