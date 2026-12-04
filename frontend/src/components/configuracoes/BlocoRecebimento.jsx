import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Lock, CheckCircle2, ExternalLink, Pencil } from 'lucide-react';
import pagamentosService from '../../services/pagamentosService';
import { Button, Input, Badge, Switch, Painel } from '../ui';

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

  useEffect(() => {
    pagamentosService.obterConfig()
      .then((cfg) => {
        setSalvo({ provedor: cfg?.provedor || '', ativo: !!cfg?.ativo });
        setComChave(cfg?.provedoresComChave || []);
        setMascaras(cfg?.chavesMascaradas || {});
        setProvedor(cfg?.provedor || '');
        setAtivo(cfg?.provedor ? !!cfg.ativo : true);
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
      const r = await pagamentosService.salvarConfig({ provedor, ativo, chave });
      setSalvo({ provedor: r.provedor, ativo: !!r.ativo });
      if (r.chaveConfigurada) setComChave((l) => (l.includes(provedor) ? l : [...l, provedor]));
      if (r.chaveMascarada) setMascaras((m) => ({ ...m, [provedor]: r.chaveMascarada }));
      setChave('');
      setEditando(false);
      toast.success(r.contaProvedor ? `Chave conferida (conta ${r.contaProvedor}). Recebimento salvo.` : 'Recebimento salvo.');
    } catch (e) {
      const msg = e.response?.data?.erro || 'Não deu pra salvar. Tente de novo.';
      if (e.response?.data?.campos?.includes('chave')) setErroChave(msg);
      toast.error(msg);
    } finally {
      setSalvando(false);
    }
  };

  const ligado = salvo.provedor && salvo.ativo;

  return (
    <Painel
      titulo="Pagamento (Pix)"
      subtitulo="Conecte a conta onde você já recebe. O Pix das cobranças cai direto nela."
      acoes={ligado
        ? <Badge variant="success" size="sm">{NOME_PROVEDOR[salvo.provedor]} ativo</Badge>
        : <Badge variant="neutral" size="sm">Desligado</Badge>}
    >
      {carregando ? (
        <p className="m-0 text-sm text-[var(--text-muted)]">Carregando…</p>
      ) : (
        <div className="flex flex-col gap-5">
          <div>
            <p className="m-0 mb-2 text-[13px] font-semibold text-[var(--text-main)]">1. Onde você tem conta</p>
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
              <p className="m-0 mb-2 text-[13px] font-semibold text-[var(--text-main)]">2. {info.rotulo}</p>
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 h-11 px-3 flex items-center gap-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)]">
                  <Lock size={13} className="text-[var(--text-muted)] flex-shrink-0" aria-hidden="true" />
                  <span className="font-mono text-[13px] text-[var(--text-main)] truncate" aria-label="Chave salva">{mascara}</span>
                </div>
                <Button variant="secondary" icon={Pencil} onClick={() => setEditando(true)} className="h-11">Editar</Button>
              </div>
              <p className="m-0 mt-2 text-xs text-[var(--text-muted)]">Chave salva e cifrada. Só o começo e o fim aparecem aqui.</p>
            </div>
          )}

          {info && !travada && (
            <div>
              <p className="m-0 mb-2 text-[13px] font-semibold text-[var(--text-main)]">2. {temChaveSalva ? `Trocar o ${info.rotulo}` : `Cole o ${info.rotulo}`}</p>
              <ol className="m-0 mb-3 pl-5 text-[13px] text-[var(--text-secondary)] flex flex-col gap-1">
                {info.passos.map((t) => <li key={t}>{t}</li>)}
              </ol>
              <a href={info.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)] mb-3">
                Abrir o {info.nome} <ExternalLink size={12} aria-hidden="true" />
              </a>
              {temChaveSalva && (
                <p className="m-0 mb-2 text-xs text-[var(--text-muted)]">
                  Chave atual: <span className="font-mono text-[var(--text-main)]">{mascara}</span>
                </p>
              )}
              <Input
                label={temChaveSalva ? `Novo ${info.rotulo}` : info.rotulo}
                type="password"
                autoComplete="off"
                value={chave}
                onChange={(e) => setChave(e.target.value)}
                placeholder={temChaveSalva ? mascara : info.exemplo}
                error={erroChave || undefined}
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="m-0 text-xs text-[var(--text-muted)] inline-flex items-center gap-1.5">
                  <Lock size={11} aria-hidden="true" /> A chave fica cifrada e não aparece inteira de novo.
                </p>
                {temChaveSalva && (
                  <Button variant="ghost" size="sm" onClick={() => { setEditando(false); setChave(''); setErroChave(null); }}>Cancelar</Button>
                )}
              </div>
            </div>
          )}

          {info && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-subtle)]">
              <label className="inline-flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
                <Switch checked={ativo} onChange={setAtivo} aria-label="Cobranças ativas" />
                3. Cobranças ativas
              </label>
              <Button variant="primary" onClick={salvar} loading={salvando}>{chave.trim() ? 'Salvar e conferir' : 'Salvar'}</Button>
            </div>
          )}

          {ligado && (
            <p className="m-0 text-xs text-[var(--text-muted)]">
              Pronto pra cobrar. As cobranças ficam em <Link to="/app/pagamentos" className="font-semibold underline">Pagamentos</Link>.
            </p>
          )}
        </div>
      )}
    </Painel>
  );
}
