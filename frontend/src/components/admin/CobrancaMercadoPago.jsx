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

  const remover = async () => {
    if (!confirm('Tirar a chave do Mercado Pago do CRM? As faturas abertas com Pix do Mercado Pago deixam de ser conferidas sozinhas.')) return;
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
      titulo="Cobrança dos planos por Pix (Mercado Pago)"
      subtitulo="Segundo caminho para receber a mensalidade: o cliente paga a fatura por Pix dentro do sistema e a baixa é automática."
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
                <strong>Ligado.</strong> Quem assinar agora paga por Pix do Mercado Pago.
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
                <Dado rotulo="Forma de pagamento">Só Pix. Um Pix novo a cada fatura (sem débito automático).</Dado>
                {info.salvoEm && <Dado rotulo="Chave salva em">{new Date(info.salvoEm).toLocaleString('pt-BR')}</Dado>}
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button variant={info.ligado ? 'secondary' : 'primary'} className="min-h-11" loading={ocupado === 'alternar'} onClick={() => alternar(!info.ligado)}>
                  {info.ligado ? 'Desligar' : 'Ligar'}
                </Button>
                <Button variant="secondary" className="min-h-11" onClick={() => setTrocando(true)}>Trocar a chave</Button>
                <Button variant="ghost" className="min-h-11" loading={ocupado === 'remover'} onClick={remover}>Remover a chave</Button>
              </div>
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
