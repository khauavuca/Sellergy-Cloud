// Planos por Pix do Mercado Pago, em /admin/integracoes.
// Segundo caminho pra receber a mensalidade (o Asaas continua no lugar). O
// admin cola a chave da conta Mercado Pago da Sellergy, vê de quem ela é e
// liga ou desliga. A chave nunca volta do servidor.
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { Painel, Badge, Button, Input, useToast } from '../ui';

function Dado({ rotulo, children }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3 text-[13px] py-1">
      <dt className="text-[var(--text-muted)]">{rotulo}</dt>
      <dd className="m-0 font-medium text-[var(--text-main)] min-w-0 break-words">{children}</dd>
    </div>
  );
}

export default function CobrancaMercadoPago() {
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [erro, setErro] = useState(null);
  const [trocando, setTrocando] = useState(false);
  const [chave, setChave] = useState('');
  const [erroForm, setErroForm] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  // Public Key: abre os campos do cartão na tela do cliente (cartão todo mês).
  const [publica, setPublica] = useState('');
  const [erroPublica, setErroPublica] = useState(null);
  const [editandoPublica, setEditandoPublica] = useState(false);

  const carregar = useCallback(() => api.get('/admin/plataforma/mercado-pago-planos')
    .then((r) => { setInfo(r.data); setErro(null); })
    .catch((e) => setErro(e.response?.data?.erro || 'Não foi possível carregar a situação do Mercado Pago.')), []);
  useEffect(() => { carregar(); }, [carregar]);

  const fecharForm = () => { setTrocando(false); setChave(''); setErroForm(null); };

  const salvar = async (e) => {
    e.preventDefault();
    setOcupado('salvar'); setErroForm(null);
    try {
      const r = await api.put('/admin/plataforma/mercado-pago-planos', { accessToken: chave, ligado: true });
      setInfo(r.data);
      fecharForm();
      toast.success('Planos por Pix do Mercado Pago ligados.');
    } catch (err) {
      setErroForm(err.response?.data?.erro || 'Não foi possível salvar a chave.');
    } finally { setOcupado(null); }
  };

  const alternar = async (ligado) => {
    setOcupado('alternar');
    try {
      const r = await api.post('/admin/plataforma/mercado-pago-planos/ligado', { ligado });
      setInfo(r.data);
      toast.success(ligado ? 'Planos por Pix do Mercado Pago ligados.' : 'Desligado. Quem assinar agora volta ao outro caminho.');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível mudar.');
    } finally { setOcupado(null); }
  };

  const salvarPublica = async (e) => {
    e.preventDefault();
    setOcupado('publica'); setErroPublica(null);
    try {
      const r = await api.put('/admin/plataforma/mercado-pago-planos/chave-publica', { publicKey: publica.trim() });
      setInfo(r.data);
      setPublica(''); setEditandoPublica(false);
      toast.success('Cartão todo mês liberado para os clientes.');
    } catch (err) {
      setErroPublica(err.response?.data?.erro || 'Não foi possível salvar a Public Key.');
    } finally { setOcupado(null); }
  };

  const tirarPublica = async () => {
    if (!confirm('Tirar a Public Key? Ninguém mais consegue cadastrar ou trocar cartão. Quem já paga no cartão continua sendo cobrado normalmente.')) return;
    setOcupado('publica');
    try {
      const r = await api.put('/admin/plataforma/mercado-pago-planos/chave-publica', { publicKey: null });
      setInfo(r.data);
      toast.success('Public Key removida. Novas assinaturas ficam só no Pix.');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível remover.');
    } finally { setOcupado(null); }
  };

  const remover = async () => {
    if (!confirm('Tirar a chave do Mercado Pago do CRM? As faturas abertas com Pix do Mercado Pago deixam de ser conferidas sozinhas, e quem paga no cartão continua sendo cobrado lá sem a baixa cair aqui.')) return;
    setOcupado('remover');
    try {
      const r = await api.delete('/admin/plataforma/mercado-pago-planos');
      setInfo(r.data);
      toast.success('Chave removida do CRM.');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível remover.');
    } finally { setOcupado(null); }
  };

  const mostrarForm = info && (!info.configurado || trocando);

  return (
    <Painel
      id="cobranca-mercado-pago"
      titulo="Cobrança dos planos pelo Mercado Pago (Pix e cartão)"
      subtitulo="Segundo caminho para receber a mensalidade: Pix a cada fatura ou cartão de crédito cobrado todo mês, com baixa automática."
      acoes={<Button variant="secondary" size="sm" icon={RefreshCw} onClick={carregar}>Atualizar</Button>}
    >
      {erro && <p role="alert" className="m-0 text-sm text-[var(--danger-text)]">{erro}</p>}
      {!info && !erro && <p className="m-0 text-sm text-[var(--text-muted)]">Carregando…</p>}

      {info && (
        <div className="flex flex-col gap-4">
          {info.ligado && (
            <div className="flex gap-2.5 px-4 py-3 rounded-[10px] bg-[var(--success-soft)] text-sm text-[var(--success-text)]">
              <CheckCircle2 size={18} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
              <p className="m-0">
                <strong>Ligado.</strong> Quem assinar agora paga pelo Mercado Pago: Pix a cada fatura ou cartão todo mês.
                {info.asaasAtivo && ' O Asaas continua configurado, mas fica de lado enquanto isto estiver ligado.'}
              </p>
            </div>
          )}
          {info.configurado && !info.ligado && (
            <div className="flex gap-2.5 px-4 py-3 rounded-[10px] bg-[var(--warning-soft)] text-sm text-[var(--warning-text)]">
              <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
              <p className="m-0">
                <strong>Desligado.</strong> A chave está salva, mas os planos estão sendo cobrados {info.asaasAtivo ? 'pelo Asaas' : 'no modo manual'}.
              </p>
            </div>
          )}

          {info.configurado && !trocando && (
            <>
              <dl className="m-0">
                <Dado rotulo="Situação"><Badge variant={info.ligado ? 'success' : 'neutral'}>{info.ligado ? 'Cobrando os planos' : 'Desligado'}</Badge></Dado>
                <Dado rotulo="Conta">{info.conta?.nome || '—'}{info.conta?.id ? ` (nº ${info.conta.id})` : ''}</Dado>
                <Dado rotulo="Formas de pagamento">{info.cartao
                  ? 'Pix (um novo a cada fatura) ou cartão de crédito, cobrado sozinho todo mês. O cliente escolhe.'
                  : 'Só Pix, um novo a cada fatura. Para liberar o cartão todo mês, salve a Public Key abaixo.'}</Dado>
                <Dado rotulo="Cartão todo mês">
                  {info.cartao
                    ? <Badge variant="success">Liberado (Public Key final {info.chavePublicaFinal})</Badge>
                    : <Badge variant="neutral">Falta a Public Key</Badge>}
                </Dado>
                {info.urlAviso && (
                  <Dado rotulo="Aviso do cartão">
                    <span className="block">Para a baixa do cartão cair na hora, cadastre este endereço no painel do Mercado Pago (Suas integrações, Webhooks), com o evento Planos e assinaturas:</span>
                    <code className="block mt-1 break-all text-xs">{info.urlAviso}</code>
                    <span className="block mt-1 text-[var(--text-muted)]">Sem isso funciona do mesmo jeito, só que a baixa cai na conferência diária (9h) ou quando o cliente abre o sistema.</span>
                  </Dado>
                )}
                {info.salvoEm && <Dado rotulo="Chave salva em">{new Date(info.salvoEm).toLocaleString('pt-BR')}</Dado>}
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button variant={info.ligado ? 'secondary' : 'primary'} className="min-h-11" loading={ocupado === 'alternar'} onClick={() => alternar(!info.ligado)}>
                  {info.ligado ? 'Desligar' : 'Ligar'}
                </Button>
                <Button variant="secondary" className="min-h-11" onClick={() => setTrocando(true)}>Trocar a chave</Button>
                <Button variant="ghost" className="min-h-11" loading={ocupado === 'remover'} onClick={remover}>Remover a chave</Button>
              </div>

              {(!info.cartao || editandoPublica) ? (
                <form onSubmit={salvarPublica} className="flex flex-col gap-3 max-w-xl pt-3 border-t border-[var(--border-subtle)]">
                  <Input
                    label="Public Key do Mercado Pago (para o cartão todo mês)"
                    autoComplete="off"
                    spellCheck={false}
                    value={publica}
                    onChange={(e) => { setPublica(e.target.value); setErroPublica(null); }}
                    placeholder="APP_USR-…"
                    error={erroPublica || undefined}
                  />
                  <p className="m-0 flex gap-2 text-xs text-[var(--text-muted)]">
                    <Lock size={14} className="flex-shrink-0 mt-px" aria-hidden="true" />
                    <span>Fica na mesma tela de Credenciais de produção, logo acima do Access Token. Ela é pública por natureza: só serve para abrir os campos do cartão na tela do cliente. Não cole o Access Token aqui.</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" className="min-h-11" loading={ocupado === 'publica'} disabled={!publica.trim()}>Salvar e liberar o cartão</Button>
                    {editandoPublica && <Button type="button" variant="secondary" className="min-h-11" onClick={() => { setEditandoPublica(false); setPublica(''); setErroPublica(null); }}>Cancelar</Button>}
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap gap-2 pt-3 border-t border-[var(--border-subtle)]">
                  <Button variant="secondary" className="min-h-11" onClick={() => setEditandoPublica(true)}>Trocar a Public Key</Button>
                  <Button variant="ghost" className="min-h-11" loading={ocupado === 'publica'} onClick={tirarPublica}>Tirar a Public Key</Button>
                </div>
              )}
            </>
          )}

          {mostrarForm && (
            <form onSubmit={salvar} className="flex flex-col gap-3 max-w-xl">
              <Input
                label="Chave do Mercado Pago (Access Token de produção)"
                type="password"
                autoComplete="off"
                value={chave}
                onChange={(e) => setChave(e.target.value)}
                placeholder="APP_USR-…"
                error={erroForm || undefined}
              />
              <p className="m-0 flex gap-2 text-xs text-[var(--text-muted)]">
                <Lock size={14} className="flex-shrink-0 mt-px" aria-hidden="true" />
                <span>Pegue em Mercado Pago → Seu negócio → Configurações → Credenciais de produção. A chave fica cifrada e não aparece de novo aqui. O dinheiro dos planos cai na conta dona desta chave.</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" className="min-h-11" loading={ocupado === 'salvar'} disabled={!chave.trim()}>Salvar e ligar</Button>
                {info.configurado && <Button type="button" variant="secondary" className="min-h-11" onClick={fecharForm}>Cancelar</Button>}
              </div>
            </form>
          )}
        </div>
      )}
    </Painel>
  );
}
