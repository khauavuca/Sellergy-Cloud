// Cobrança dos planos (Asaas da plataforma), em /admin/integracoes.
// O admin cola a chave, testa, vê de qual conta ela é e em qual modo está
// (teste ou produção) e cadastra o aviso de pagamento. A chave nunca volta
// do servidor: a tela só mostra o começo e os 4 últimos caracteres.
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Lock, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { Painel, Badge, Button, Input, AbasPilula, useToast } from '../ui';

const AMBIENTES = [{ valor: 'sandbox', rotulo: 'Teste' }, { valor: 'producao', rotulo: 'Produção' }];
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function documento(d) {
  const n = String(d || '').replace(/\D/g, '');
  if (n.length === 14) return n.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (n.length === 11) return n.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return n;
}

function haQuanto(data) {
  if (!data) return null;
  const min = Math.max(0, Math.round((Date.now() - new Date(data).getTime()) / 60000));
  if (min < 1) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  if (min < 60 * 24) return `há ${Math.round(min / 60)} h`;
  return `em ${new Date(data).toLocaleDateString('pt-BR')}`;
}

function Dado({ rotulo, children }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3 text-[13px] py-1">
      <dt className="text-[var(--text-muted)]">{rotulo}</dt>
      <dd className="m-0 font-medium text-[var(--text-main)] min-w-0 break-words">{children}</dd>
    </div>
  );
}

export default function CobrancaAsaas() {
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [erro, setErro] = useState(null);
  const [trocando, setTrocando] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [ambiente, setAmbiente] = useState('producao');
  const [teste, setTeste] = useState(null);
  const [erroForm, setErroForm] = useState(null);
  const [ocupado, setOcupado] = useState(null);

  const carregar = useCallback(() => api.get('/admin/plataforma/asaas')
    .then((r) => { setInfo(r.data); setErro(null); })
    .catch((e) => setErro(e.response?.data?.erro || 'Não foi possível carregar a situação do Asaas.')), []);
  useEffect(() => { carregar(); }, [carregar]);

  const fecharForm = () => { setTrocando(false); setApiKey(''); setTeste(null); setErroForm(null); };

  const testar = async () => {
    setOcupado('testar'); setErroForm(null); setTeste(null);
    try {
      const r = await api.post('/admin/plataforma/asaas/testar', { apiKey, ambiente });
      setTeste(r.data);
    } catch (e) {
      setErroForm(e.response?.data?.erro || 'Não foi possível testar a chave.');
    } finally { setOcupado(null); }
  };

  const salvar = async (e) => {
    e.preventDefault();
    setOcupado('salvar'); setErroForm(null);
    try {
      const r = await api.put('/admin/plataforma/asaas', { apiKey, ambiente });
      setInfo(r.data);
      fecharForm();
      toast.success(ambiente === 'producao' ? 'Asaas ligado em produção.' : 'Chave de teste salva.');
    } catch (err) {
      setErroForm(err.response?.data?.erro || 'Não foi possível salvar a chave.');
    } finally { setOcupado(null); }
  };

  const desligar = async () => {
    if (!confirm('Tirar a chave do Asaas do CRM? A cobrança dos planos volta a usar a chave do servidor, se houver, ou fica manual.')) return;
    setOcupado('desligar');
    try {
      const r = await api.delete('/admin/plataforma/asaas');
      setInfo(r.data);
      toast.success('Chave removida do CRM.');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível remover.');
    } finally { setOcupado(null); }
  };

  const cadastrarAviso = async () => {
    setOcupado('aviso');
    try {
      const r = await api.post('/admin/plataforma/asaas/webhook');
      setInfo(r.data);
      toast.success('Aviso de pagamento cadastrado no Asaas.');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível cadastrar o aviso.');
    } finally { setOcupado(null); }
  };

  const copiar = async (texto) => {
    try { await navigator.clipboard.writeText(texto); toast.success('Endereço copiado.'); } catch { toast.error('Não deu pra copiar. Selecione e copie na mão.'); }
  };

  const emProducao = info?.ambiente === 'producao';
  const w = info?.webhook;
  const avisoOk = Boolean(w?.cadastrado && w?.ativo);
  const mostrarForm = info && (!info.configurada || trocando);

  return (
    <Painel
      id="cobranca-asaas"
      titulo="Cobrança dos planos (Asaas)"
      subtitulo="A conta do Asaas onde cai a mensalidade que os clientes pagam ao Sellergy: Pix, boleto e cartão."
      acoes={<Button variant="secondary" size="sm" icon={RefreshCw} onClick={carregar}>Atualizar</Button>}
    >
      {erro && <p role="alert" className="m-0 text-sm text-[var(--danger-text)]">{erro}</p>}
      {!info && !erro && <p className="m-0 text-sm text-[var(--text-muted)]">Carregando…</p>}

      {info && (
        <div className="flex flex-col gap-4">
          {!info.configurada && (
            <div className="flex gap-2.5 px-4 py-3 rounded-[10px] bg-[var(--warning-soft)] text-sm text-[var(--warning-text)]">
              <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
              <p className="m-0"><strong>Cobrança manual.</strong> Sem a chave do Asaas, o cliente escolhe o plano mas não recebe link de pagamento: você dá baixa nas faturas na mão.</p>
            </div>
          )}
          {info.configurada && !emProducao && (
            <div className="flex gap-2.5 px-4 py-3 rounded-[10px] bg-[var(--warning-soft)] text-sm text-[var(--warning-text)]">
              <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
              <p className="m-0"><strong>Modo de teste.</strong> A chave em uso é do ambiente de testes do Asaas: nenhuma cobrança daqui é dinheiro de verdade. Cole a chave de produção para começar a receber.</p>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
            <div className="rounded-xl border border-[var(--border-main)] p-4">
              <div className="flex items-center justify-between gap-3 mb-2">
                <h3 className="m-0 text-sm font-semibold text-[var(--text-main)]">Conta do Asaas</h3>
                {info.configurada
                  ? <Badge variant={emProducao ? 'success' : 'warning'} size="sm">{emProducao ? 'Produção · cobrando de verdade' : 'Teste'}</Badge>
                  : <Badge variant="neutral" size="sm">Não configurada</Badge>}
              </div>

              {info.configurada && (
                <dl className="m-0">
                  <Dado rotulo="Conta conectada">
                    {info.conta
                      ? <>{info.conta.nome || 'Sem nome'}{info.conta.cpfCnpj && <span className="font-normal text-[var(--text-muted)]"> · {documento(info.conta.cpfCnpj)}</span>}</>
                      : <span className="text-[var(--danger-text)]">{info.contaErro || 'Não deu pra consultar'}</span>}
                  </Dado>
                  <Dado rotulo="Chave">
                    <span className="font-mono text-xs">{info.chave}</span>
                    <span className="font-normal text-[var(--text-muted)]">
                      {info.origem === 'servidor' ? ' · vem da configuração do servidor' : info.salvoEm ? ` · salva em ${new Date(info.salvoEm).toLocaleDateString('pt-BR')}` : ''}
                    </span>
                  </Dado>
                  {info.aprovacao && (
                    <Dado rotulo="Situação da conta">
                      {info.aprovacao.aprovada
                        ? 'Aprovada pelo Asaas'
                        : <span className="text-[var(--warning-text)]">Aguardando aprovação do Asaas</span>}
                      {info.aprovacao.pendencias.length > 0 && (
                        <span className="font-normal text-[var(--text-muted)]"> · {info.aprovacao.pendencias.map((p) => `${p.item}: ${p.situacao}`).join(' · ')}</span>
                      )}
                    </Dado>
                  )}
                  {info.chavesPix !== null && info.chavesPix !== undefined && (
                    <Dado rotulo="Chave Pix">
                      {info.chavesPix > 0
                        ? `${info.chavesPix} ativa(s)`
                        : <span className="text-[var(--warning-text)]">Nenhuma cadastrada. Sem ela o cliente não consegue assinar por Pix.</span>}
                    </Dado>
                  )}
                  {info.saldo !== null && <Dado rotulo="Saldo no Asaas">{brl(info.saldo)}</Dado>}
                  {info.clientesVinculados > 0 && <Dado rotulo="Clientes cobrados">{info.clientesVinculados} com cadastro nesta conta</Dado>}
                </dl>
              )}

              {info.configurada && !trocando && (
                <div className="flex flex-wrap gap-2 mt-3">
                  <Button variant="secondary" size="sm" onClick={() => { setTrocando(true); setAmbiente('producao'); }}>Trocar a chave</Button>
                  {info.origem === 'crm' && <Button variant="danger-soft" size="sm" loading={ocupado === 'desligar'} onClick={desligar}>Tirar do CRM</Button>}
                </div>
              )}

              {mostrarForm && (
                <form onSubmit={salvar} className={`flex flex-col gap-3 ${info.configurada ? 'mt-4 pt-4 border-t border-[var(--border-subtle)]' : 'mt-1'}`}>
                  <div>
                    <p className="m-0 mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">Ambiente</p>
                    <AbasPilula rotulo="Ambiente do Asaas" abas={AMBIENTES} valor={ambiente} onChange={(v) => { setAmbiente(v); setTeste(null); setErroForm(null); }} />
                  </div>
                  <Input
                    type="password"
                    size="sm"
                    label="Chave de API do Asaas"
                    placeholder={ambiente === 'producao' ? 'Começa com $aact_prod_' : 'Começa com $aact_hmlg_'}
                    autoComplete="off"
                    value={apiKey}
                    onChange={(e) => { setApiKey(e.target.value); setTeste(null); setErroForm(null); }}
                    error={erroForm || undefined}
                    hint="No Asaas: Minha conta › Integrações › Chaves de API."
                  />
                  {teste && (
                    <p role="status" className="m-0 flex gap-2 px-3 py-2.5 rounded-[10px] bg-[var(--success-soft)] text-[13px] text-[var(--success-text)]">
                      <CheckCircle2 size={16} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
                      <span>A chave funciona. Conta: <strong>{teste.conta?.nome || 'sem nome'}</strong>{teste.conta?.cpfCnpj ? ` · ${documento(teste.conta.cpfCnpj)}` : ''}. Confira se é a sua antes de salvar.</span>
                    </p>
                  )}
                  <p className="m-0 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    <Lock size={12} aria-hidden="true" /> Guardada cifrada. A chave não aparece de novo.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" size="sm" disabled={!apiKey.trim()} loading={ocupado === 'testar'} onClick={testar}>Testar a conexão</Button>
                    <Button type="submit" variant="primary" size="sm" disabled={!apiKey.trim()} loading={ocupado === 'salvar'}>Salvar e ligar</Button>
                    {info.configurada && <Button type="button" variant="ghost" size="sm" onClick={fecharForm}>Cancelar</Button>}
                  </div>
                </form>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border-main)] p-4">
              <div className="flex items-center justify-between gap-3 mb-2">
                <h3 className="m-0 text-sm font-semibold text-[var(--text-main)]">Aviso de pagamento</h3>
                {info.configurada && w?.cadastrado !== null && (
                  <Badge variant={avisoOk ? 'success' : 'danger'} size="sm">{avisoOk ? 'Cadastrado no Asaas' : w?.cadastrado ? 'Parado no Asaas' : 'Não cadastrado'}</Badge>
                )}
              </div>
              <p className="m-0 mb-3 text-[13px] text-[var(--text-secondary)] leading-relaxed">
                É por aqui que o Asaas conta ao Sellergy que um cliente pagou. Sem isso a assinatura não ativa sozinha.
              </p>
              {avisoOk && w?.eventosFaltando?.length > 0 && (
                <p role="alert" className="m-0 mb-3 text-[13px] text-[var(--warning-text)] bg-[var(--warning-soft)] rounded-lg px-3 py-2">
                  O aviso cadastrado não manda {w.eventosFaltando.length === 1 ? '1 evento novo' : `${w.eventosFaltando.length} eventos novos`} (cartão recusado e contestação).
                  Clique em <strong>Cadastrar de novo</strong> para atualizar.
                </p>
              )}
              <dl className="m-0 mb-3">
                <Dado rotulo="Último aviso">{w?.ultimoEm ? haQuanto(w.ultimoEm) : 'Nunca recebido'}</Dado>
                <Dado rotulo="Hoje">{w?.hoje ?? 0} recebido(s)</Dado>
              </dl>
              {w?.url ? (
                <>
                  <p className="m-0 mb-1 text-xs font-semibold text-[var(--text-secondary)]">Endereço que o Asaas chama</p>
                  <div className="flex items-start gap-2">
                    <code className="flex-1 min-w-0 px-3 py-2 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] text-[var(--text-secondary)] break-all">{w.url}</code>
                    <Button variant="secondary" size="sm" icon={Copy} aria-label="Copiar endereço" onClick={() => copiar(w.url)} />
                  </div>
                </>
              ) : (
                <p className="m-0 text-xs text-[var(--danger-text)]">O endereço público da API não está configurado no servidor.</p>
              )}
              <Button className="mt-3 w-full" variant={avisoOk ? 'secondary' : 'primary'} size="sm" disabled={!info.configurada || !w?.url} loading={ocupado === 'aviso'} onClick={cadastrarAviso}>
                {avisoOk ? 'Cadastrar de novo' : 'Cadastrar o aviso no Asaas'}
              </Button>
              <p className="m-0 mt-2 text-[11px] text-[var(--text-muted)] leading-relaxed">
                Usa a chave salva para criar o aviso direto na sua conta do Asaas, já com o token e os eventos de cobrança.
              </p>
            </div>
          </div>
        </div>
      )}
    </Painel>
  );
}
