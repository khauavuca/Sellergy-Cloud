// Cadastro do cartão do plano, dentro do Sellergy, sem redirecionar.
//
// SEGURANÇA: número, validade e código de segurança são digitados em campos
// do próprio Mercado Pago (Card Payment Brick, em iframes do domínio deles,
// abertos com a chave PÚBLICA). O JavaScript do Sellergy não enxerga esses
// campos: recebe só um token de uso único, que vai para o nosso servidor
// pelo corpo do POST (nunca em endereço, nunca em log, nunca guardado aqui).
import { useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import api from '../../services/api';

const SDK = 'https://sdk.mercadopago.com/js/v2';

function carregarSdk() {
  return new Promise((ok, falhou) => {
    if (window.MercadoPago) { ok(); return; }
    const ja = document.querySelector(`script[src="${SDK}"]`);
    if (ja) {
      ja.addEventListener('load', ok);
      ja.addEventListener('error', () => falhou(new Error('script')));
      return;
    }
    const s = document.createElement('script');
    s.src = SDK;
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => { s.remove(); falhou(new Error('script')); };
    document.head.appendChild(s);
  });
}

/**
 * @param {{ chavePublica: string, valor: number, onCadastrado?: () => void }} p
 *   valor = o que o cartão paga a cada ciclo (o Mercado Pago pede para montar o formulário).
 */
export default function FormCartaoMercadoPago({ chavePublica, valor, onCadastrado }) {
  const caixa = useRef(null);
  const aoCadastrar = useRef(onCadastrado);
  useEffect(() => { aoCadastrar.current = onCadastrado; }, [onCadastrado]);
  const [estado, setEstado] = useState('carregando'); // carregando | pronto | falhou | cadastrado
  const [erro, setErro] = useState(null);

  useEffect(() => {
    let controle = null;
    let vivo = true;
    const id = `mp-cartao-plano-${Math.random().toString(36).slice(2)}`;
    if (caixa.current) caixa.current.id = id;
    (async () => {
      try {
        await carregarSdk();
        if (!vivo) return;
        const mp = new window.MercadoPago(chavePublica, { locale: 'pt-BR' });
        controle = await mp.bricks().create('cardPayment', id, {
          initialization: { amount: Number(valor) },
          customization: {
            // Assinatura: só crédito, sem parcelar.
            paymentMethods: { minInstallments: 1, maxInstallments: 1, types: { excluded: ['debit_card'] } },
            visual: { hideFormTitle: true, texts: { formSubmit: 'Cadastrar cartão' } },
          },
          callbacks: {
            onReady: () => { if (vivo) setEstado('pronto'); },
            onError: () => {},
            // Daqui só sai o token e o e-mail: nenhum dado do cartão.
            onSubmit: async (dados) => {
              setErro(null);
              try {
                await api.post('/conta/cartao', { token: dados?.token, emailCartao: dados?.payer?.email || undefined });
                if (vivo) setEstado('cadastrado');
                aoCadastrar.current?.();
              } catch (e) {
                if (vivo) setErro(e.response?.data?.erro || 'Não foi possível cadastrar o cartão agora. Tente de novo.');
                throw e;
              }
            },
          },
        });
        if (!vivo) controle?.unmount?.();
      } catch {
        if (vivo) setEstado('falhou');
      }
    })();
    return () => { vivo = false; controle?.unmount?.(); };
  }, [chavePublica, valor]);

  if (estado === 'cadastrado') {
    return <p role="status" className="m-0 text-sm font-medium text-[var(--success-text)]">Cartão cadastrado. A mensalidade passa a ser cobrada nele sozinha.</p>;
  }
  if (estado === 'falhou') {
    return <p role="alert" className="m-0 text-sm text-[var(--danger-text)]">Não deu para abrir o formulário do cartão agora. Recarregue a página ou pague esta fatura por Pix.</p>;
  }
  return (
    <div className="space-y-3">
      {estado === 'carregando' && <p className="m-0 text-sm text-[var(--text-muted)]">Abrindo o formulário seguro…</p>}
      <div ref={caixa} className="min-h-[320px]" />
      {erro && <p role="alert" className="m-0 text-sm text-[var(--danger-text)]">{erro}</p>}
      <p className="m-0 flex gap-2 text-xs text-[var(--text-muted)]">
        <Lock size={14} className="flex-shrink-0 mt-px" aria-hidden="true" />
        <span>Os campos do cartão são do Mercado Pago. O Sellergy não vê nem guarda o número, a validade ou o código de segurança.</span>
      </p>
    </div>
  );
}
