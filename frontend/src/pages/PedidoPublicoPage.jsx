// /pedido/:token — acompanhamento do pedido pelo cliente (link do WhatsApp).
// Mostra o Pix (QR + copia e cola) enquanto espera o pagamento e atualiza
// sozinho a cada 15 s ate o pagamento cair.
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Clock, Package, XCircle, Loader2, Store, Bike, MessageCircle, ExternalLink } from 'lucide-react';
import clsx from 'clsx';
import api from '../services/api';
import { Button } from '../components/ui';
import { fmtBRL, fmtQuando } from '../components/pedidos/util';
import TelaPagamento from '../components/pagamento/TelaPagamento';
import LogoTransportadora from '../components/pedidos/LogoTransportadora';
import VisualPublico from '../components/visual/VisualPublico';

const INTERVALO_MS = 15000;

const PASSOS = [
  { status: 'NOVO', titulo: 'Pedido recebido' },
  { status: 'AGUARDANDO_PAGAMENTO', titulo: 'Esperando o pagamento' },
  { status: 'PAGO', titulo: 'Pago · separando' },
  { status: 'ENTREGUE', titulo: 'Entregue' },
];

export default function PedidoPublicoPage() {
  const { token } = useParams();
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [naoAchou, setNaoAchou] = useState(false);
  const [erroRede, setErroRede] = useState(false);

  const carregar = useCallback(() => api.get(`/publico/loja/pedido/${token}`)
    .then((r) => { setDados(r.data); setErroRede(false); })
    .catch((e) => (e.response?.status === 404 ? setNaoAchou(true) : setErroRede(true)))
    .finally(() => setCarregando(false)), [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const esperando = dados?.pedido?.status === 'NOVO' || dados?.pedido?.status === 'AGUARDANDO_PAGAMENTO';
  useEffect(() => {
    if (!esperando) return undefined;
    const t = setInterval(carregar, INTERVALO_MS);
    return () => clearInterval(t);
  }, [esperando, carregar]);


  if (carregando) {
    return <div className="min-h-screen grid place-items-center bg-[var(--bg-app)]"><Loader2 className="animate-spin text-[var(--text-muted)]" aria-label="Carregando" /></div>;
  }
  if (naoAchou || !dados) {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--bg-app)] px-4">
        <div className="text-center max-w-sm">
          <Package className="mx-auto text-[var(--text-muted)]" />
          <h1 className="text-lg font-semibold text-[var(--text-main)] mt-3">{erroRede ? 'Não conseguimos abrir o pedido' : 'Pedido não encontrado'}</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">{erroRede ? 'Confira sua internet e tente de novo.' : 'Confira o link que chegou no seu WhatsApp.'}</p>
          {erroRede && <Button className="mt-4 min-h-11" onClick={carregar}>Tentar de novo</Button>}
        </div>
      </div>
    );
  }

  const { negocio, pedido, pagamento } = dados;
  const cancelado = pedido.status === 'CANCELADO';
  const indiceAtual = PASSOS.findIndex((p) => p.status === pedido.status);

  return (
    <VisualPublico aparencia={dados.aparencia || {}}>
      <div className="max-w-xl mx-auto px-4 py-8 space-y-5">
        <header className="flex items-center gap-3">
          {negocio.logo && <img src={negocio.logo} alt="" className="w-11 h-11 rounded-xl object-cover" />}
          <div>
            <p className="text-sm text-[var(--text-muted)]">{negocio.nome}</p>
            <h1 className="text-xl font-semibold tracking-tight text-[var(--text-main)]">Pedido #{pedido.numero}</h1>
          </div>
        </header>

        {!cancelado && dados.aparencia?.mensagemFinal && (
          <p className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-sm text-[var(--text-secondary)] whitespace-pre-line">{dados.aparencia.mensagemFinal}</p>
        )}

        {cancelado ? (
          <div role="status" className="flex items-start gap-3 p-4 rounded-2xl bg-[var(--danger-soft)]">
            <XCircle className="text-[var(--danger)] shrink-0" />
            <div>
              <p className="font-semibold text-[var(--danger-text)]">Pedido cancelado</p>
              <p className="text-sm text-[var(--danger-text)]">Se ainda quiser, é só fazer um pedido novo ou chamar a loja no WhatsApp.</p>
            </div>
          </div>
        ) : pagamento ? (
          <TelaPagamento
            valor={pedido.valorAgora ?? pedido.total}
            rotulo={`Pedido #${pedido.numero}`}
            pix={{ copiaECola: pagamento.pixCopiaECola, qrImagem: pagamento.qrCodeImagem, expiraEm: pagamento.vencimento }}
            cartao={pagamento.cartao}
            rotaCartao={`/publico/loja/pedido/${token}`}
            onPago={carregar}
            formaInicial={pagamento.forma}
            pixFalhou={pagamento.pixFalhou}
            onGerarPix={pagamento.podeGerarPix ? async () => { await api.post(`/publico/loja/pedido/${token}/pix`); await carregar(); } : undefined}
          />
        ) : (
          <>
          {pedido.status === 'PAGO' && (
            <div role="status" className="text-center rounded-3xl border border-[var(--border-main)] bg-[var(--bg-card)] p-6 space-y-2">
              <span className="w-14 h-14 mx-auto rounded-full bg-[var(--success-soft)] text-[var(--success)] grid place-items-center"><CheckCircle2 size={30} aria-hidden="true" /></span>
              <h2 className="text-lg font-semibold text-[var(--text-main)]">Pagamento confirmado</h2>
              <p className="text-sm text-[var(--text-secondary)]">{fmtBRL(pedido.valorAgora ?? pedido.total)}{pedido.restante > 0 ? ' de entrada' : ''}{pedido.pagoEm ? ` · ${fmtQuando(pedido.pagoEm)}` : ''}. {pedido.entrega === 'ENTREGA' ? 'Já estamos separando pra entrega.' : 'Avisamos no WhatsApp quando puder retirar.'}</p>
            </div>
          )}
          <ol className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 space-y-3" aria-label="Andamento do pedido">
            {PASSOS.map((p, i) => {
              const feito = i < indiceAtual || pedido.status === 'ENTREGUE';
              const atual = i === indiceAtual && pedido.status !== 'ENTREGUE';
              const titulo = p.status === 'ENTREGUE' && pedido.entrega === 'RETIRADA' ? 'Retirado' : p.titulo;
              return (
                <li key={p.status} className="flex items-center gap-3" aria-current={atual ? 'step' : undefined}>
                  {feito ? <CheckCircle2 size={20} className="text-[var(--success)] shrink-0" />
                    : atual ? <Clock size={20} className="text-[var(--warning)] shrink-0" />
                      : <span className="w-5 h-5 rounded-full border-2 border-[var(--border-strong)] shrink-0" aria-hidden="true" />}
                  <span className={clsx('text-sm', feito || atual ? 'font-semibold text-[var(--text-main)]' : 'text-[var(--text-muted)]')}>{titulo}</span>
                  {p.status === 'NOVO' && <span className="ml-auto text-xs text-[var(--text-muted)]">{fmtQuando(pedido.criadoEm)}</span>}
                  {p.status === 'PAGO' && pedido.pagoEm && <span className="ml-auto text-xs text-[var(--text-muted)]">{fmtQuando(pedido.pagoEm)}</span>}
                  {p.status === 'ENTREGUE' && pedido.entregueEm && <span className="ml-auto text-xs text-[var(--text-muted)]">{fmtQuando(pedido.entregueEm)}</span>}
                </li>
              );
            })}
          </ol>
          </>
        )}

        {pedido.status === 'NOVO' && (
          <p className="text-sm text-[var(--text-secondary)]">
            Oi, {pedido.primeiroNome}! {negocio.whatsappUrl ? 'Agora é só mandar o pedido no WhatsApp da loja para combinar o pagamento.' : 'A loja está conferindo seu pedido e manda o Pix no seu WhatsApp. Esta página atualiza sozinha.'}
          </p>
        )}

        {negocio.whatsappUrl && dados.pagaNaLoja && (
          <a href={negocio.whatsappUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 min-h-11 text-sm font-semibold text-[var(--text-secondary)]">
            <MessageCircle size={16} aria-hidden="true" /> Precisa de ajuda? Fale com a loja
          </a>
        )}

        {negocio.whatsappUrl && !dados.pagaNaLoja && pedido.status !== 'CANCELADO' && (
          <a
            href={negocio.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 min-h-12 rounded-xl text-[15px] font-bold text-white bg-[#1FA855] hover:bg-[#1a9149] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1FA855]"
          >
            <MessageCircle size={20} aria-hidden="true" />
            {pedido.status === 'NOVO' ? 'Enviar pedido no WhatsApp' : 'Falar com a loja no WhatsApp'}
          </a>
        )}



        <section className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)]">
          <ul>
            {pedido.itens.map((i, idx) => (
              <li key={idx} className="flex justify-between gap-3 px-4 py-3 border-t border-[var(--border-subtle)] first:border-t-0 text-sm">
                <span className="text-[var(--text-main)]">{i.quantidade}× {i.nome}</span>
                <span className="tabular-nums text-[var(--text-secondary)]">{fmtBRL(i.subtotal)}</span>
              </li>
            ))}
          </ul>
          <div className="px-4 py-3 border-t border-[var(--border-main)] space-y-1 text-sm">
            <div className="flex items-center gap-2 text-[var(--text-secondary)]">
              {pedido.entrega === 'ENTREGA' ? <Bike size={14} /> : <Store size={14} />}
              <span className="flex-1">{pedido.entrega === 'ENTREGA' ? `Entrega${pedido.endereco ? ` · ${pedido.endereco}` : ''}` : 'Retirar no local'}</span>
              <span className="tabular-nums">{fmtBRL(pedido.frete)}</span>
            </div>
            {pedido.envio && (
              <div className="flex items-center gap-3 py-2">
                <LogoTransportadora logo={pedido.envio.logo} nome={pedido.envio.transportadora} />
                <div className="flex-1 min-w-0 text-[var(--text-secondary)]">
                  <span className="block font-semibold text-[var(--text-main)]">{pedido.envio.transportadora} · {pedido.envio.servico}</span>
                  <span className="block text-xs">
                    {pedido.envio.entregue ? 'Entregue' : pedido.envio.rastreio ? `Rastreio ${pedido.envio.rastreio}` : pedido.envio.prazoDias ? `Chega em até ${pedido.envio.prazoDias} ${pedido.envio.prazoDias === 1 ? 'dia útil' : 'dias úteis'} depois de postado` : 'Avisamos quando for postado'}
                  </span>
                </div>
                {pedido.envio.linkRastreio && /^https:\/\//.test(pedido.envio.linkRastreio) && (
                  <a href={pedido.envio.linkRastreio} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 min-h-11 px-2 text-xs font-semibold text-[var(--text-main)]"><ExternalLink size={13} aria-hidden="true" />Acompanhar</a>
                )}
              </div>
            )}
            <div className="flex justify-between font-semibold text-base text-[var(--text-main)] pt-1"><span>Total</span><span className="tabular-nums">{fmtBRL(pedido.total)}</span></div>
            {pedido.restante > 0 && (
              <>
                <div className="flex justify-between text-[var(--text-secondary)]"><span>{pedido.pagoEm ? 'Entrada paga' : 'Entrada (paga agora)'}</span><span className="tabular-nums">{fmtBRL(pedido.valorAgora)}</span></div>
                <div className="flex justify-between text-[var(--text-secondary)]"><span>Restante, na retirada</span><span className="tabular-nums">{fmtBRL(pedido.restante)}</span></div>
              </>
            )}
          </div>
        </section>

        {negocio.slug && (
          <Link to={`/loja/${negocio.slug}`} className="block text-center text-sm font-semibold text-[var(--text-secondary)] min-h-11 leading-[44px]">Voltar à loja</Link>
        )}
      </div>
    </VisualPublico>
  );
}
