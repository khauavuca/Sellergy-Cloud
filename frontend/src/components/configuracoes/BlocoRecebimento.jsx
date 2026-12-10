import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Lock, CheckCircle2, ExternalLink, Pencil, ArrowRight } from 'lucide-react';
import pagamentosService from '../../services/pagamentosService';
import api from '../../services/api';
import { Button, Input, Badge, Switch, Painel } from '../ui';

// Pix automático dos pedidos da loja online (mesma opção de Pedidos › Loja
// online). Some quando o negócio não tem o módulo de vendas.
function PixDaLoja() {
  const [loja, setLoja] = useState(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    api.get('/pedidos/loja').then((r) => setLoja(r.data)).catch(() => setLoja(false));
  }, []);
  if (!loja) return null;
  const alternar = async (v) => {
    setSalvando(true);
    try {
      const r = await api.put('/pedidos/loja', { pixAutomatico: v });
      setLoja((l) => ({ ...l, ...(r.data || {}), pixAutomatico: r.data?.pixAutomatico ?? v }));
    } catch {
      // erro: volta como estava
    } finally {
      setSalvando(false);
    }
  };
  return (
    <div className="flex items-center justify-between gap-3 p-4 rounded-[12px] border border-[var(--border-main)]">
      <div className="min-w-0">
        <p className="m-0 text-sm font-semibold text-[var(--text-main)]">Mandar o Pix sozinho nos pedidos da loja</p>
        <p className="m-0 mt-0.5 text-xs text-[var(--text-muted)]">
          {loja.pixAutomatico
            ? 'Ligado. O pedido da loja online já chega com o Pix enviado ao cliente.'
            : 'Desligado. O Pix só sai quando você aceita o pedido em Pedidos.'}
        </p>
      </div>
      <Switch checked={!!loja.pixAutomatico} onChange={alternar} disabled={salvando} aria-label="Mandar o Pix sozinho nos pedidos da loja" />
    </div>
  );
}

// Recebimento (Configurações › Integrações): o dono escolhe o provedor em que
// JÁ tem conta e cola a chave de acesso. O Pix cai na conta dele.
const PROVEDORES_PAGAMENTO = [
  {
    id: 'MERCADO_PAGO',
    nome: 'Mercado Pago',
    resumo: 'Pix e link de pagamento',
    rotulo: 'Access Token',
    exemplo: 'APP_USR-...',
    passos: [
      'Entre em mercadopago.com.br/developers e abra "Suas integrações".',
      'Abra a sua aplicação (ou crie uma) e vá em "Credenciais de produção".',
      'Copie o "Access Token" (começa com APP_USR-). Não use a Public Key.',
    ],
    link: 'https://www.mercadopago.com.br/developers/panel/app',
  },
  {
    id: 'ASAAS',
    nome: 'Asaas',
    resumo: 'Pix, boleto e cartão',
    rotulo: 'Chave de API',
    exemplo: '$aact_...',
    passos: [
      'Entre no Asaas e abra "Integrações".',
      'Em "Chave de API", gere uma chave e copie (começa com $aact_).',
    ],
    link: 'https://www.asaas.com/customerApiAccessToken/index',
  },
  {
    id: 'PAGARME',
    nome: 'Pagar.me',
    resumo: 'Pix e cartão',
    rotulo: 'Chave secreta',
    exemplo: 'sk_...',
    passos: [
      'Entre na Dashboard do Pagar.me e abra "Desenvolvimento" › "Chaves".',
      'Copie a "Chave secreta" (começa com sk_).',
    ],
    link: 'https://dash.pagar.me',
  },
];

const NOME_PROVEDOR = Object.fromEntries(PROVEDORES_PAGAMENTO.map((p) => [p.id, p.nome]));

export default function BlocoRecebimento({ toast }) {
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [salvo, setSalvo] = useState({ provedor: '', ativo: false });
  const [comChave, setComChave] = useState([]);
  const [provedor, setProvedor] = useState('');
  const [chave, setChave] = useState('');
  const [ativo, setAtivo] = useState(true);
  const [erroChave, setErroChave] = useState(null);
  const [mascaras, setMascaras] = useState({});
  const [editando, setEditando] = useState(false);
  // Chave publica (MP/Pagar.me): libera o cartao dentro da pagina de pagamento.
  const [chavePublica, setChavePublica] = useState('');
  const [cartaoNaPagina, setCartaoNaPagina] = useState(false);
  const [erroPublica, setErroPublica] = useState(null);

  useEffect(() => {
    pagamentosService.obterConfig()
      .then((cfg) => {
        setSalvo({ provedor: cfg?.provedor || '', ativo: !!cfg?.ativo });
        setComChave(cfg?.provedoresComChave || []);
        setMascaras(cfg?.chavesMascaradas || {});
        setProvedor(cfg?.provedor || '');
        setAtivo(cfg?.provedor ? !!cfg.ativo : true);
        setCartaoNaPagina(!!cfg?.cartaoNaPagina);
      })
      .catch(() => {})
      .finally(() => setCarregando(false));
  }, []);

  const info = PROVEDORES_PAGAMENTO.find((p) => p.id === provedor);
  const temChaveSalva = !!provedor && comChave.includes(provedor);
  const travada = temChaveSalva && !editando;
  const mascara = mascaras[provedor] || '••••••';

  const escolher = (id) => {
    setProvedor(id);
    setChave('');
    setErroChave(null);
    setEditando(false);
  };

  const salvar = async () => {
    if (!provedor) return toast.error('Escolha o provedor.');
    if (ativo && !temChaveSalva && !chave.trim()) {
      setErroChave(`Cole o ${info.rotulo}.`);
      return toast.error(`Cole o ${info.rotulo}.`);
    }
    setErroChave(null);
    setSalvando(true);
    try {
      setErroPublica(null);
      const r = await pagamentosService.salvarConfig({ provedor, ativo, chave, chavePublica });
      if (chavePublica.trim()) { setCartaoNaPagina(true); setChavePublica(''); }
      setSalvo({ provedor: r.provedor, ativo: !!r.ativo });
      if (r.chaveConfigurada) setComChave((l) => (l.includes(provedor) ? l : [...l, provedor]));
      if (r.chaveMascarada) setMascaras((m) => ({ ...m, [provedor]: r.chaveMascarada }));
      setChave('');
      setEditando(false);
      toast.success(r.contaProvedor ? `Chave conferida (conta ${r.contaProvedor}). Recebimento salvo.` : 'Recebimento salvo.');
    } catch (e) {
      const msg = e.response?.data?.erro || 'Não deu pra salvar. Tente de novo.';
      if (e.response?.data?.campos?.includes('chave')) setErroChave(msg);
      if (e.response?.data?.campos?.includes('chavePublica')) setErroPublica(msg);
      toast.error(msg);
    } finally {
      setSalvando(false);
    }
  };

  const ligado = salvo.provedor && salvo.ativo;
  // Já tem conta conectada: mostra só o resumo. Os passos aparecem ao trocar.
  const conectado = !!salvo.provedor && comChave.includes(salvo.provedor) && provedor === salvo.provedor && !editando;

  const alternarCobranca = async (v) => {
    setAtivo(v);
    setSalvando(true);
    try {
      const r = await pagamentosService.salvarConfig({ provedor: salvo.provedor, ativo: v, chave: '' });
      setSalvo({ provedor: r.provedor, ativo: !!r.ativo });
      toast.success(v ? 'Cobranças ligadas.' : 'Cobranças pausadas.');
    } catch (e) {
      setAtivo(!v);
      toast.error(e.response?.data?.erro || 'Não deu pra salvar. Tente de novo.');
    } finally {
      setSalvando(false);
    }
  };

  const cancelarTroca = () => {
    setEditando(false);
    setChave('');
    setErroChave(null);
    setProvedor(salvo.provedor);
    setAtivo(salvo.ativo);
  };

  const titulo = (n, texto) => (
    <p className="m-0 mb-2 flex items-center gap-2 text-[13px] font-semibold text-[var(--text-main)]">
      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[var(--bg-subtle)] text-[11px] text-[var(--text-muted)]">{n}</span>
      {texto}
    </p>
  );

  return (
    <Painel
      titulo="Pagamento (Pix)"
      subtitulo="O Pix das cobranças cai direto na sua conta."
      acoes={ligado
        ? <Badge variant="success" size="sm">Ativo</Badge>
        : <Badge variant="neutral" size="sm">{salvo.provedor ? 'Pausado' : 'Desligado'}</Badge>}
    >
      {carregando ? (
        <p className="m-0 text-sm text-[var(--text-muted)]">Carregando…</p>
      ) : conectado ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3 p-4 rounded-[12px] border border-[var(--border-main)]">
            <CheckCircle2 size={20} className="text-[var(--success-text)] flex-shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <p className="m-0 text-sm font-semibold text-[var(--text-main)]">{NOME_PROVEDOR[salvo.provedor]} conectado</p>
              <p className="m-0 mt-0.5 flex items-center gap-1.5 font-mono text-xs text-[var(--text-muted)]">
                <Lock size={11} aria-hidden="true" /> <span className="truncate">{mascara}</span>
              </p>
            </div>
            <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setEditando(true)}>Trocar</Button>
          </div>

          <div className="flex items-center justify-between gap-3 p-4 rounded-[12px] border border-[var(--border-main)]">
            <div className="min-w-0">
              <p className="m-0 text-sm font-semibold text-[var(--text-main)]">Cobrar por Pix</p>
              <p className="m-0 mt-0.5 text-xs text-[var(--text-muted)]">
                {ativo ? 'Ligado. Dá pra pausar sem perder a chave.' : 'Pausado. Nenhuma cobrança nova é gerada.'}
              </p>
            </div>
            <Switch checked={ativo} onChange={alternarCobranca} disabled={salvando} aria-label="Cobrar por Pix" />
          </div>

          {ativo && <PixDaLoja />}

          <Link to="/app/pagamentos" className="self-start mt-1 inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--primary)]">
            Ver cobranças <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div>
            {titulo(1, 'Onde você tem conta')}
            <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
              {PROVEDORES_PAGAMENTO.map((p) => {
                const ativa = p.id === provedor;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => escolher(p.id)}
                    aria-pressed={ativa}
                    className={clsx(
                      'text-left p-3 rounded-[10px] border transition-colors min-h-[44px]',
                      ativa
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                        : 'border-[var(--border-main)] hover:border-[var(--primary)]'
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--text-main)]">{p.nome}</span>
                      {comChave.includes(p.id) && <CheckCircle2 size={14} className="text-[var(--success-text)]" aria-label="chave salva" />}
                    </span>
                    <span className="block text-xs text-[var(--text-muted)] mt-0.5">{p.resumo}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {info && travada && (
            <div>
              {titulo(2, info.rotulo)}
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 h-11 px-3 flex items-center gap-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)]">
                  <Lock size={13} className="text-[var(--text-muted)] flex-shrink-0" aria-hidden="true" />
                  <span className="font-mono text-[13px] text-[var(--text-main)] truncate" aria-label="Chave salva">{mascara}</span>
                </div>
                <Button variant="secondary" icon={Pencil} onClick={() => setEditando(true)} className="h-11">Trocar</Button>
              </div>
            </div>
          )}

          {info && !travada && (
            <div>
              {titulo(2, temChaveSalva ? `Novo ${info.rotulo}` : `Cole o ${info.rotulo}`)}
              <details className="mb-3 rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-[13px] text-[var(--text-secondary)]">
                <summary className="cursor-pointer font-semibold text-[var(--text-main)]">Onde acho a chave?</summary>
                <ol className="m-0 mt-2 pl-5 flex flex-col gap-1">
                  {info.passos.map((t) => <li key={t}>{t}</li>)}
                </ol>
                <a href={info.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 mt-2 text-xs font-semibold text-[var(--primary)]">
                  Abrir o {info.nome} <ExternalLink size={12} aria-hidden="true" />
                </a>
              </details>
              <Input
                label={info.rotulo}
                type="password"
                autoComplete="off"
                value={chave}
                onChange={(e) => setChave(e.target.value)}
                placeholder={temChaveSalva ? mascara : info.exemplo}
                error={erroChave || undefined}
              />
              <p className="m-0 mt-2 text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                <Lock size={11} aria-hidden="true" /> Fica cifrada. Depois só o começo e o fim aparecem.
              </p>
            </div>
          )}

          {info && (info.id === 'MERCADO_PAGO' || info.id === 'PAGARME') && (temChaveSalva || chave.trim()) && (
            <div>
              {titulo(3, 'Cartão na sua página (opcional)')}
              <p className="m-0 mb-2 text-[13px] text-[var(--text-secondary)]">
                {cartaoNaPagina
                  ? 'Ligado: o cliente paga com cartão sem sair da sua loja ou agenda.'
                  : `Cole a ${info.id === 'PAGARME' ? 'chave pública (começa com pk_)' : 'Public Key (começa com APP_USR-)'} pro cliente pagar com cartão sem sair da sua página. Sem ela, o cartão abre a página do ${info.nome}.`}
              </p>
              <Input
                label={info.id === 'PAGARME' ? 'Chave pública' : 'Public Key'}
                autoComplete="off"
                value={chavePublica}
                onChange={(e) => setChavePublica(e.target.value)}
                placeholder={cartaoNaPagina ? 'Salva. Cole outra pra trocar.' : info.id === 'PAGARME' ? 'pk_...' : 'APP_USR-...'}
                error={erroPublica || undefined}
              />
            </div>
          )}

          {info && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border-subtle)]">
              <label className="inline-flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
                <Switch checked={ativo} onChange={setAtivo} aria-label="Cobrar por Pix" />
                Cobrar por Pix
              </label>
              <div className="flex items-center gap-2">
                {salvo.provedor && comChave.includes(salvo.provedor) && (
                  <Button variant="ghost" onClick={cancelarTroca}>Cancelar</Button>
                )}
                <Button variant="primary" onClick={salvar} loading={salvando}>{chave.trim() ? 'Salvar e conferir' : 'Salvar'}</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Painel>
  );
}
