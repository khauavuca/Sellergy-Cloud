// Pagamento da mensalidade dentro do sistema: Pix (QR Code e copia e cola)
// e boleto (linha digitável e PDF). O cartão continua na página do Asaas,
// porque o número do cartão nunca passa pelo Sellergy.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Copy, Download, ExternalLink, Loader2, Lock, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import Modal from '../Modal';
import { AbasPilula, Button, useToast } from '../ui';
import { brl, competencia, dataCurta } from './rotulosAssinatura';

const ROTULO = { PIX: 'Pix', BOLETO: 'Boleto', CREDIT_CARD: 'Cartão' };
// Enquanto o Pix está na tela, confere se caiu. Para depois de 15 minutos
// (o cliente pode clicar em "Já paguei" a qualquer momento).
const INTERVALO_MS = 5000;
const ESPERA_MAX_MS = 15 * 60 * 1000;

function CampoCopiar({ rotulo, valor, textoBotao, aoCopiar }) {
  return (
    <div>
      <p className="m-0 mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">{rotulo}</p>
      <div className="flex flex-col sm:flex-row sm:items-stretch gap-2">
        <output className="flex-1 min-w-0 px-3 py-2.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] font-mono text-xs text-[var(--text-main)] break-all max-h-24 overflow-y-auto">
          {valor}
        </output>
        <Button variant="secondary" icon={Copy} className="min-h-11 flex-none" onClick={aoCopiar}>{textoBotao}</Button>
      </div>
    </div>
  );
}

/**
 * Painel de pagamento de uma fatura.
 * @param {{ faturaId: string, formaInicial?: string, onPago?: Function }} props
 */
export function PagarFatura({ faturaId, formaInicial, onPago }) {
  const toast = useToast();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [forma, setForma] = useState(null);
  const [conferindo, setConferindo] = useState(false);
  const [esperando, setEsperando] = useState(true);
  const avisouPago = useRef(false);
  const inicio = useRef(0);

  const [tentativa, setTentativa] = useState(0);
  const carregar = () => { setErro(null); setTentativa((n) => n + 1); };

  useEffect(() => {
    let vivo = true;
    api.get(`/conta/faturas/${faturaId}/pagamento`)
      .then((r) => { if (!vivo) return; inicio.current = Date.now(); setDados(r.data); setEsperando(true); })
      .catch((e) => { if (vivo) setErro(e.response?.data?.erro || 'Não foi possível carregar o pagamento.'); });
    return () => { vivo = false; };
  }, [faturaId, tentativa]);

  const paga = dados?.status === 'PAGA';
  useEffect(() => {
    if (paga && !avisouPago.current) { avisouPago.current = true; onPago?.(); }
  }, [paga, onPago]);

  const formas = dados?.formas || [];
  // Abre na forma que o cliente escolheu; se ela não estiver disponível
  // (ex.: Pix ainda não liberado), na primeira que dá pra pagar.
  const disponivel = (f) => (f === 'PIX' ? Boolean(dados?.pix) : f === 'BOLETO' ? Boolean(dados?.boleto) : formas.includes(f));
  const formaAtual = formas.includes(forma) ? forma
    : formas.includes(formaInicial) && disponivel(formaInicial) ? formaInicial
      : formas.find(disponivel) || formas[0] || null;

  const conferir = useCallback(async (manual) => {
    if (manual) setConferindo(true);
    try {
      const r = await api.get(`/conta/faturas/${faturaId}/pagamento`, { params: { so: 'status' } });
      if (r.data.status === 'PAGA') setDados((d) => ({ ...d, ...r.data }));
      else if (manual) toast.info('Ainda não caiu. O Pix costuma levar alguns segundos.');
    } catch (e) {
      if (manual) toast.error(e.response?.data?.erro || 'Não foi possível conferir agora.');
    } finally {
      if (manual) setConferindo(false);
    }
  }, [faturaId, toast]);

  // Consulta sozinha só com o Pix na tela e a aba do navegador visível.
  const aguardaPix = Boolean(dados?.pix) && formaAtual === 'PIX' && !paga && esperando;
  useEffect(() => {
    if (!aguardaPix) return undefined;
    const t = setInterval(() => {
      if (Date.now() - inicio.current > ESPERA_MAX_MS) { setEsperando(false); return; }
      if (document.visibilityState === 'visible') conferir(false);
    }, INTERVALO_MS);
    return () => clearInterval(t);
  }, [aguardaPix, conferir]);

  const copiar = async (texto, ok) => {
    try { await navigator.clipboard.writeText(texto); toast.success(ok); } catch { toast.error('Não deu pra copiar. Selecione o código e copie na mão.'); }
  };

  if (erro) {
    return (
      <div role="alert" className="rounded-xl bg-[var(--danger-soft)] p-4 space-y-3">
        <p className="m-0 text-sm text-[var(--danger-text)]">{erro}</p>
        <Button variant="secondary" icon={RefreshCw} className="min-h-11" onClick={carregar}>Tentar de novo</Button>
      </div>
    );
  }
  if (!dados) {
    return <p className="m-0 flex items-center gap-2 text-sm text-[var(--text-muted)]" role="status"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Carregando o pagamento…</p>;
  }

  const resumo = (
    <div className="flex items-end justify-between gap-3">
      <div>
        <div className="text-[26px] leading-none font-bold text-[var(--text-main)] tabular-nums">{brl(dados.valor)}</div>
        <div className="mt-1.5 text-xs text-[var(--text-muted)] first-letter:uppercase">{competencia(dados.competencia)} · vence em {dataCurta(dados.vencimento)}</div>
      </div>
    </div>
  );

  if (paga) {
    return (
      <div className="space-y-4">
        {resumo}
        <div role="status" className="flex items-start gap-3 rounded-xl bg-[var(--success-soft)] p-4">
          <CheckCircle2 size={22} className="flex-none text-[var(--success)]" aria-hidden="true" />
          <div className="text-sm">
            <p className="m-0 font-semibold text-[var(--text-main)]">Pagamento confirmado</p>
            <p className="m-0 mt-0.5 text-[var(--text-secondary)]">Recebemos a sua mensalidade. Obrigado!</p>
          </div>
        </div>
      </div>
    );
  }

  if (formas.length === 0) {
    return (
      <div className="space-y-4">
        {resumo}
        <p className="m-0 text-sm text-[var(--text-secondary)]">
          {dados.status === 'CANCELADA' ? 'Esta fatura foi cancelada.' : 'O pagamento desta fatura ainda não foi gerado. Fale com o suporte do Sellergy.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {resumo}
      {formas.length > 1 && (
        <AbasPilula rotulo="Forma de pagamento" abas={formas.map((f) => ({ valor: f, rotulo: ROTULO[f] }))} valor={formaAtual} onChange={setForma} />
      )}

      {formaAtual === 'PIX' && (dados.pix ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
            {dados.pix.qrCode && (
              <img src={dados.pix.qrCode} alt="QR Code do Pix desta fatura" width={176} height={176} className="flex-none mx-auto sm:mx-0 w-44 h-44 rounded-xl border border-[var(--border-main)] bg-white p-2" />
            )}
            <ol className="m-0 pl-5 list-decimal space-y-1.5 text-sm text-[var(--text-secondary)]">
              <li>Abra o app do seu banco e escolha pagar com Pix.</li>
              <li>Aponte a câmera para o QR Code, ou cole o código abaixo.</li>
              <li>Confira o valor e confirme. Esta tela avisa quando cair.</li>
            </ol>
          </div>
          <CampoCopiar rotulo="Pix copia e cola" valor={dados.pix.copiaECola} textoBotao="Copiar código" aoCopiar={() => copiar(dados.pix.copiaECola, 'Código Pix copiado.')} />
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--bg-subtle)] px-4 py-3">
            <p className="m-0 flex items-center gap-2 text-sm text-[var(--text-secondary)]" role="status">
              {esperando
                ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Aguardando o pagamento…</>
                : 'Pagou e a tela não atualizou? Confira aqui ao lado.'}
            </p>
            <Button variant="secondary" className="min-h-11" loading={conferindo} onClick={() => conferir(true)}>Já paguei</Button>
          </div>
        </div>
      ) : (
        <p role="alert" className="m-0 rounded-xl bg-[var(--warning-soft)] px-4 py-3 text-sm text-[var(--warning-text)]">{dados.pixErro}</p>
      ))}

      {formaAtual === 'BOLETO' && (dados.boleto ? (
        <div className="space-y-4">
          <CampoCopiar rotulo="Linha digitável" valor={dados.boleto.linhaDigitavel} textoBotao="Copiar linha" aoCopiar={() => copiar(dados.boleto.linhaDigitavel, 'Linha digitável copiada.')} />
          {dados.boleto.pdf && (
            <a href={dados.boleto.pdf} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 min-h-11 px-5 rounded-lg border border-[var(--border-strong)] text-sm font-semibold text-[var(--text-main)] hover:bg-[var(--bg-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]">
              <Download size={16} aria-hidden="true" /> Baixar o boleto (PDF)
              <span className="sr-only">(abre em nova aba)</span>
            </a>
          )}
          <p className="m-0 text-xs text-[var(--text-muted)]">O banco pode levar até 3 dias úteis para confirmar o boleto. Não precisa mandar comprovante.</p>
        </div>
      ) : (
        <p role="alert" className="m-0 rounded-xl bg-[var(--warning-soft)] px-4 py-3 text-sm text-[var(--warning-text)]">{dados.boletoErro}</p>
      ))}

      {formaAtual === 'CREDIT_CARD' && (
        <div className="rounded-xl bg-[var(--bg-subtle)] p-4 space-y-3">
          <p className="m-0 flex gap-2 text-sm text-[var(--text-secondary)]">
            <Lock size={16} className="flex-none mt-0.5" aria-hidden="true" />
            O cartão é digitado na página segura do Asaas, nosso parceiro de cobrança. O Sellergy não vê nem guarda o número do cartão.
          </p>
          {dados.link ? (
            <a href={dados.link} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 min-h-11 px-5 rounded-lg bg-[var(--primary)] text-[var(--text-on-primary)] text-sm font-semibold hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2">
              Pagar com cartão <ExternalLink size={16} aria-hidden="true" />
              <span className="sr-only">(abre em nova aba)</span>
            </a>
          ) : <p className="m-0 text-sm text-[var(--text-muted)]">O link do cartão ainda não foi gerado.</p>}
        </div>
      )}
    </div>
  );
}

/** O mesmo painel dentro de um modal (usado em Meu plano). */
export default function ModalPagarFatura({ faturaId, onClose, onPago }) {
  return (
    <Modal isOpen={Boolean(faturaId)} onClose={onClose} title="Pagar a fatura" size="md">
      {faturaId && <PagarFatura key={faturaId} faturaId={faturaId} onPago={onPago} />}
    </Modal>
  );
}
