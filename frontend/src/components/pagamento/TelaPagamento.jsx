// Tela de pagamento do cliente final (pedido da loja e sinal da agenda):
// valor em destaque, Pix | Cartao, uma acao principal por vez.
//
// Cartao, sem o numero passar pelo nosso servidor:
//   - Mercado Pago: Card Payment Brick (campos do proprio MP dentro da pagina);
//   - Pagar.me: nossos campos mandam o cartao direto pro Pagar.me (/tokens com
//     a chave publica) e o servidor recebe so o token;
//   - Asaas (ou loja sem chave publica): botao que abre a pagina do banco.
import { useEffect, useRef, useState } from 'react';
import { Copy, CreditCard, QrCode, Clock, Lock, ShieldCheck, Loader2, ExternalLink, AlertCircle, Check, RotateCw } from 'lucide-react';
import clsx from 'clsx';
import api from '../../services/api';
import { copiarTexto } from '../pedidos/util';

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const NOME_BANCO = { MERCADO_PAGO: 'Mercado Pago', PAGARME: 'Pagar.me', ASAAS: 'Asaas' };

function useRelogio(expiraEm) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (!expiraEm) return undefined;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [expiraEm]);
  if (!expiraEm) return null;
  const ms = new Date(expiraEm).getTime() - agora;
  if (ms <= 0) return 'vencendo agora';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')} min` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function carregarScript(src) {
  return new Promise((ok, falhou) => {
    const ja = document.querySelector(`script[src="${src}"]`);
    if (ja) { if (ja.dataset.pronto) ok(); else ja.addEventListener('load', ok); return; }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => { s.dataset.pronto = '1'; ok(); };
    s.onerror = () => falhou(new Error('script'));
    document.head.appendChild(s);
  });
}

function PainelPix({ pix, falhou, onGerar, onCartao }) {
  const [copiado, setCopiado] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [erroGerar, setErroGerar] = useState(null);
  const gerar = async () => {
    setErroGerar(null);
    setGerando(true);
    try { await onGerar(); } catch (e) { setErroGerar(e.response?.data?.erro || 'O Pix não está disponível agora.'); } finally { setGerando(false); }
  };
  const restante = useRelogio(pix.expiraEm);
  const copiar = async () => {
    if (await copiarTexto(pix.copiaECola)) { setCopiado(true); setTimeout(() => setCopiado(false), 2500); }
  };
  if (!pix.copiaECola && onGerar) {
    const semPix = falhou || erroGerar;
    return (
      <div className="space-y-3 text-center">
        <p className="text-sm text-[var(--text-secondary)]">{semPix ? (erroGerar || 'Não conseguimos gerar o Pix agora.') : 'Gere o código Pix e pague pelo app do seu banco.'}</p>
        <button type="button" onClick={gerar} disabled={gerando} className={clsx('w-full h-12 rounded-xl text-[15px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60', semPix && onCartao ? 'border border-[var(--border-strong)] text-[var(--text-main)]' : 'bg-[var(--primary)] text-[var(--text-on-primary)]')}>
          {gerando ? <Loader2 size={18} className="animate-spin" /> : semPix ? <RotateCw size={17} /> : <QrCode size={18} />} {semPix ? 'Tentar o Pix de novo' : 'Gerar o Pix'}
        </button>
        {semPix && onCartao && (
          <button type="button" onClick={onCartao} className="w-full h-12 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] text-[15px] font-semibold inline-flex items-center justify-center gap-2">
            <CreditCard size={18} /> Pagar com cartão
          </button>
        )}
      </div>
    );
  }
  if (!pix.copiaECola) {
    return <p className="text-sm text-center text-[var(--text-secondary)] py-6">O Pix deste pedido chega no seu WhatsApp.</p>;
  }
  return (
    <div className="space-y-4">
      {restante && <p className="flex items-center justify-center gap-1.5 text-sm font-medium text-[var(--warning-text)]"><Clock size={15} aria-hidden="true" /> Pague em até {restante}</p>}
      {pix.qrImagem && <img src={pix.qrImagem} alt="QR Code do Pix" className="w-44 h-44 mx-auto rounded-2xl bg-white p-2.5 border border-[var(--border-main)]" />}
      <p className="font-mono text-xs text-[var(--text-secondary)] truncate px-3 py-2.5 rounded-xl border border-dashed border-[var(--border-strong)]" aria-label="Código Pix copia e cola">{pix.copiaECola}</p>
      <button type="button" onClick={copiar} className="w-full h-12 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] text-[15px] font-semibold inline-flex items-center justify-center gap-2">
        {copiado ? <><Check size={18} /> Código copiado</> : <><Copy size={18} /> Copiar código Pix</>}
      </button>
      <ol className="text-sm text-[var(--text-secondary)] space-y-1 list-decimal pl-5">
        <li>Abra o app do seu banco</li>
        <li>Escolha Pix › Copia e cola</li>
        <li>Cole o código e confirme</li>
      </ol>
    </div>
  );
}

/** Campos do Mercado Pago (Card Payment Brick) dentro da pagina. */
function CartaoMercadoPago({ chavePublica, valor, onToken, ocupado }) {
  const caixa = useRef(null);
  const enviar = useRef(onToken);
  useEffect(() => { enviar.current = onToken; }, [onToken]);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let controle = null;
    let vivo = true;
    const id = `mp-cartao-${Math.random().toString(36).slice(2)}`;
    if (caixa.current) caixa.current.id = id;
    (async () => {
      try {
        // security.js: identificacao do aparelho pro antifraude do MP.
        carregarScript('https://www.mercadopago.com/v2/security.js').catch(() => {});
        await carregarScript('https://sdk.mercadopago.com/js/v2');
        if (!vivo) return;
        const mp = new window.MercadoPago(chavePublica, { locale: 'pt-BR' });
        controle = await mp.bricks().create('cardPayment', id, {
          initialization: { amount: Number(valor) },
          customization: { paymentMethods: { maxInstallments: 12 }, visual: { hideFormTitle: true, texts: { formSubmit: `Pagar ${fmtBRL(valor)}` } } },
          callbacks: {
            onReady: () => {},
            onError: () => {},
            onSubmit: (dados) => enviar.current({
              token: dados.token,
              parcelas: dados.installments,
              metodoCartao: dados.payment_method_id,
              emissorId: dados.issuer_id,
              email: dados.payer?.email,
              cpf: dados.payer?.identification?.number,
              dispositivoId: window.MP_DEVICE_SESSION_ID,
            }),
          },
        });
      } catch {
        if (vivo) setFalhou(true);
      }
    })();
    return () => { vivo = false; controle?.unmount?.(); };
  }, [chavePublica, valor]);
  if (falhou) return <p className="text-sm text-[var(--danger-text)]">Não deu pra abrir o cartão agora. Recarregue a página ou pague com Pix.</p>;
  return <div className={clsx(ocupado && 'pointer-events-none opacity-60')}><div ref={caixa} className="min-h-[320px]" /></div>;
}

const mascaraCartao = (v) => v.replace(/\D/g, '').slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ');
const mascaraValidade = (v) => { const d = v.replace(/\D/g, '').slice(0, 4); return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
const campoCls = 'w-full h-12 px-3.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-base text-[var(--text-main)]';

/** Pagar.me: os campos mandam o cartao direto pro Pagar.me; aqui chega so o token. */
function CartaoPagarme({ chavePublica, valor, onToken, ocupado }) {
  const [c, setC] = useState({ numero: '', nome: '', validade: '', cvv: '', cpf: '', email: '' });
  const [erro, setErro] = useState(null);
  const [gerando, setGerando] = useState(false);
  const pagar = async (e) => {
    e.preventDefault();
    setErro(null);
    const [mes, ano] = c.validade.split('/');
    if (c.numero.replace(/\D/g, '').length < 13 || !mes || !ano || c.cvv.length < 3 || c.nome.trim().length < 3) { setErro('Confira os dados do cartão.'); return; }
    setGerando(true);
    try {
      const r = await fetch(`https://api.pagar.me/core/v5/tokens?appId=${encodeURIComponent(chavePublica)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'card', card: { number: c.numero.replace(/\D/g, ''), holder_name: c.nome.trim().toUpperCase(), exp_month: Number(mes), exp_year: Number(`20${ano}`), cvv: c.cvv } }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) { setErro('Cartão recusado pelo banco. Confira os dados.'); return; }
      // Limpa os campos do cartao assim que o token sai.
      setC((x) => ({ ...x, numero: '', cvv: '' }));
      await onToken({ token: j.id, parcelas: 1, email: c.email, cpf: c.cpf });
    } catch {
      setErro('Não deu pra falar com o banco. Tente de novo.');
    } finally {
      setGerando(false);
    }
  };
  return (
    <form onSubmit={pagar} className="space-y-3" noValidate autoComplete="on">
      <label className="block"><span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Número do cartão</span>
        <input className={campoCls} inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" value={c.numero} onChange={(e) => setC({ ...c, numero: mascaraCartao(e.target.value) })} /></label>
      <div className="flex gap-3">
        <label className="flex-1"><span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Validade</span>
          <input className={campoCls} inputMode="numeric" autoComplete="cc-exp" placeholder="MM/AA" value={c.validade} onChange={(e) => setC({ ...c, validade: mascaraValidade(e.target.value) })} /></label>
        <label className="flex-1"><span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">CVV</span>
          <input className={campoCls} inputMode="numeric" autoComplete="cc-csc" placeholder="123" value={c.cvv} onChange={(e) => setC({ ...c, cvv: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></label>
      </div>
      <label className="block"><span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Nome impresso no cartão</span>
        <input className={campoCls} autoComplete="cc-name" value={c.nome} onChange={(e) => setC({ ...c, nome: e.target.value })} /></label>
      <label className="block"><span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">CPF do titular</span>
        <input className={campoCls} inputMode="numeric" placeholder="000.000.000-00" value={c.cpf} onChange={(e) => setC({ ...c, cpf: e.target.value.replace(/[^\d.-]/g, '').slice(0, 14) })} /></label>
      {erro && <p role="alert" className="text-sm text-[var(--danger-text)]">{erro}</p>}
      <button type="submit" disabled={gerando || ocupado} className="w-full h-12 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] text-[15px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
        {gerando || ocupado ? <Loader2 size={18} className="animate-spin" /> : <Lock size={17} />} Pagar {fmtBRL(valor)} à vista
      </button>
    </form>
  );
}

/**
 * @param {{ valor:number, rotulo:string, detalhe?:string, logo?:string, nomeLoja?:string,
 *   pix:{ copiaECola?:string, qrImagem?:string, expiraEm?:string }, cartao?:{modo:string, provedor:string, chavePublica?:string}|null,
 *   rotaCartao:string, onPago:()=>void }} p
 */
export default function TelaPagamento({ valor, rotulo, detalhe, pix, cartao, rotaCartao, onPago, formaInicial, pixFalhou, onGerarPix }) {
  const [aba, setAba] = useState(formaInicial === 'CARTAO' && cartao ? 'cartao' : 'pix');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  // Voltou da pagina do banco sem pagar (botao Voltar): o navegador devolve a
  // tela como estava, com o botao ainda "carregando". Destrava.
  useEffect(() => {
    const destravar = () => setOcupado(false);
    window.addEventListener('pageshow', destravar);
    return () => window.removeEventListener('pageshow', destravar);
  }, []);

  const cobrarToken = async (dados) => {
    setAviso(null);
    setOcupado(true);
    try {
      const r = await api.post(`${rotaCartao}/cartao`, dados);
      if (r.data.status === 'PAGO') { onPago?.(); return; }
      setAviso({ tipo: r.data.status === 'PENDENTE' ? 'info' : 'erro', texto: r.data.mensagem || 'O cartão foi recusado.' });
    } catch (e) {
      setAviso({ tipo: 'erro', texto: e.response?.data?.erro || 'Não deu pra pagar agora. Tente de novo.' });
      if (e.response?.data?.codigo === 'JA_PAGO') onPago?.();
    } finally {
      setOcupado(false);
    }
  };

  const abrirLink = async () => {
    setAviso(null);
    setOcupado(true);
    try {
      const r = await api.post(`${rotaCartao}/cartao-link`);
      window.location.assign(r.data.url);
      // Se a pagina do banco nao abrir (ou o cliente voltar), o botao nao fica preso.
      setTimeout(() => setOcupado(false), 4000);
    } catch (e) {
      setAviso({ tipo: 'erro', texto: e.response?.data?.erro || 'Não deu pra abrir a página do cartão.' });
      setOcupado(false);
    }
  };

  return (
    <section className="rounded-3xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-5" aria-label="Pagamento">
      <div className="text-center">
        <p className="text-sm text-[var(--text-muted)]">{rotulo}</p>
        <p className="text-3xl font-semibold tabular-nums text-[var(--text-main)] mt-0.5">{fmtBRL(valor)}</p>
        {detalhe && <p className="text-sm text-[var(--text-secondary)] mt-1">{detalhe}</p>}
      </div>

      {cartao && (
        <div role="tablist" aria-label="Forma de pagamento" className="flex p-1 rounded-2xl bg-[var(--bg-subtle)]">
          {[['pix', 'Pix', QrCode], ['cartao', 'Cartão', CreditCard]].map(([id, nome, Icone]) => (
            <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => { setAba(id); setAviso(null); }}
              className={clsx('flex-1 min-h-11 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2', aba === id ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm border border-[var(--border-main)]' : 'text-[var(--text-secondary)]')}>
              <Icone size={17} aria-hidden="true" /> {nome}
            </button>
          ))}
        </div>
      )}

      {aba === 'pix' && <PainelPix pix={pix} falhou={pixFalhou} onGerar={onGerarPix} onCartao={cartao ? () => { setAba('cartao'); setAviso(null); } : null} />}

      {aba === 'cartao' && cartao && (
        <div className="space-y-4">
          {cartao.modo === 'embutido' && cartao.provedor === 'MERCADO_PAGO' && <CartaoMercadoPago chavePublica={cartao.chavePublica} valor={valor} onToken={cobrarToken} ocupado={ocupado} />}
          {cartao.modo === 'embutido' && cartao.provedor === 'PAGARME' && <CartaoPagarme chavePublica={cartao.chavePublica} valor={valor} onToken={cobrarToken} ocupado={ocupado} />}
          {cartao.modo === 'link' && (
            <div className="space-y-3 text-center">
              <p className="text-sm text-[var(--text-secondary)]">Você digita o cartão na página segura do {NOME_BANCO[cartao.provedor] || 'banco'} e volta pra cá.</p>
              <button type="button" onClick={abrirLink} disabled={ocupado} className="w-full h-12 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] text-[15px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
                {ocupado ? <Loader2 size={18} className="animate-spin" /> : <ExternalLink size={17} />} Pagar com cartão
              </button>
            </div>
          )}
          <p className="flex items-center justify-center gap-1.5 text-xs text-[var(--text-muted)]"><ShieldCheck size={14} aria-hidden="true" /> Dados do cartão protegidos pelo {NOME_BANCO[cartao.provedor] || 'banco'}. Não guardamos seu cartão.</p>
        </div>
      )}

      {aviso && (
        <p role="alert" className={clsx('flex items-start gap-2 text-sm px-3 py-2.5 rounded-xl', aviso.tipo === 'erro' ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]')}>
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {aviso.texto}
        </p>
      )}
      <p className="flex items-center justify-center gap-1.5 text-xs text-[var(--text-muted)]" role="status"><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Esta tela muda sozinha quando o pagamento cair</p>
    </section>
  );
}
