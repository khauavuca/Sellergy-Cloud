// Detalhe de um pedido no /app/pedidos, com as acoes de cada passo.
// Vai na coluna da direita (tela larga) ou na gaveta (tela estreita).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Send, Wallet, XCircle, Truck, Store, RotateCw, Copy, Loader2, AlertCircle, CheckCircle2, MessageCircle, X, Printer, FileText, Tag, ExternalLink } from 'lucide-react';
import clsx from 'clsx';
import api from '../../services/api';
import { Badge, Button, IconButton, Select, useToast } from '../ui';
import ConfirmarAcao from '../conta/ConfirmarAcao';
import { fmtBRL, fmtQuando, STATUS_PEDIDO, STATUS_ENVIO, mascaraTelefone, erroDaApi, copiarTexto } from './util';
import LogoTransportadora from './LogoTransportadora';

const METODOS = [
  { value: 'DINHEIRO', label: 'Dinheiro' },
  { value: 'PIX', label: 'Pix (direto na conta)' },
  { value: 'DEBITO', label: 'Cartão de débito' },
  { value: 'CREDITO', label: 'Cartão de crédito' },
];
const ROTULO_METODO = { DINHEIRO: 'Dinheiro', PIX: 'Pix', DEBITO: 'Cartão de débito', CREDITO: 'Cartão de crédito' };
const ORIGEM_LONGA = { CATALOGO: 'Pela loja online', WHATSAPP: 'Venda pelo WhatsApp', BALCAO: 'No balcão' };
const ORIGEM_HIST = { CATALOGO: 'feito na loja online', WHATSAPP: 'montado pelo WhatsApp', BALCAO: 'lançado no balcão' };
const PROXIMO_PASSO = {
  NOVO: 'Aceitar o pedido',
  AGUARDANDO_PAGAMENTO: 'Esperar o pagamento cair',
  PAGO: 'Separar e entregar (ou aguardar a retirada)',
};

const PROXIMO_ENVIO = {
  A_ETIQUETAR: 'Comprar e imprimir a etiqueta',
  ERRO_COMPRA: 'Resolver a compra da etiqueta',
  COMPRANDO: 'Aguardar a etiqueta',
  ETIQUETA_PRONTA: 'Imprimir, colar e postar o pacote',
  POSTADO: 'A transportadora entrega e avisa por aqui',
  EM_TRANSITO: 'A transportadora entrega e avisa por aqui',
  PROBLEMA: 'Ver o rastreio e falar com a transportadora',
};

const iniciais = (nome) => String(nome || '').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

function Linha({ rotulo, valor, forte = false, muted = false }) {
  return (
    <div className={clsx('flex flex-wrap justify-between gap-x-3 gap-y-1 px-4 py-2 border-b border-[var(--border-subtle)] text-[13px]', forte ? 'font-bold text-[var(--text-main)]' : 'text-[var(--text-secondary)]')}>
      <span className={clsx('min-w-0 [overflow-wrap:anywhere]', muted && 'text-[var(--text-muted)]')}>{rotulo}</span>
      <span className={clsx('tabular-nums', !forte && 'font-semibold text-[var(--text-main)]')}>{valor}</span>
    </div>
  );
}

export default function PedidoDetalhe({ pedidoId, podeEditar, onMudou, onFechar }) {
  const toast = useToast();
  const [pedido, setPedido] = useState(null);
  const [erro, setErro] = useState(null);
  const [acao, setAcao] = useState(null);
  const [modal, setModal] = useState(null);
  const [metodo, setMetodo] = useState('DINHEIRO');
  // Frete que ficou mais caro que na cotacao: o lojista ve o valor novo antes de comprar.
  const [custoNovo, setCustoNovo] = useState(null);

  const carregar = () => api.get(`/pedidos/${pedidoId}`)
    .then((r) => { setPedido(r.data); setErro(null); })
    .catch((e) => setErro(erroDaApi(e, 'Não foi possível abrir o pedido.')));

  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega so quando troca o pedido
  }, [pedidoId]);

  const executar = async (nome, rota, corpo, sucesso) => {
    setAcao(nome);
    try {
      const r = await api.post(`/pedidos/${pedidoId}/${rota}`, corpo || {});
      if (r.data?.whatsapp && r.data.whatsapp.ok === false) {
        toast.error('Cobrança criada, mas o WhatsApp não mandou agora. Copie o link e envie.');
      } else if (sucesso) {
        toast.success(sucesso);
      }
      await carregar();
      onMudou?.();
      return true;
    } catch (e) {
      toast.error(erroDaApi(e));
      await carregar();
      onMudou?.();
      return false;
    } finally {
      setAcao(null);
    }
  };

  // Compra a etiqueta com o saldo do lojista no Melhor Envio.
  const comprarEtiqueta = async (custoConfirmado) => {
    setAcao('etiqueta');
    try {
      await api.post(`/pedidos/${pedidoId}/envio/comprar`, custoConfirmado ? { custoConfirmado } : {});
      toast.success('Etiqueta pronta. Já pode imprimir.');
      setCustoNovo(null);
      await carregar();
      onMudou?.();
      return true;
    } catch (e) {
      const d = e.response?.data;
      if (d?.codigo === 'PRECO_MUDOU' && d.custoAtual > 0) { setCustoNovo(d.custoAtual); setModal('etiqueta'); return false; }
      toast.error(erroDaApi(e, 'Não deu pra comprar a etiqueta agora.'));
      await carregar();
      onMudou?.();
      return true;
    } finally {
      setAcao(null);
    }
  };

  // Abre o PDF (etiqueta ou declaracao) numa aba pra imprimir. O arquivo vem
  // pela API, com a sessao: nao existe link publico da etiqueta.
  const imprimir = async (doc) => {
    // Aba aberta no clique (antes do await), senao o navegador bloqueia.
    const aba = window.open('', '_blank');
    setAcao(doc === 'dace' ? 'dace' : 'imprimir');
    try {
      const r = await api.get(`/pedidos/${pedidoId}/envio/etiqueta`, { params: doc === 'dace' ? { doc: 'dace' } : {}, responseType: 'blob' });
      let destino;
      if (String(r.data.type || '').includes('json')) {
        // Sem arquivo: o servidor devolve a pagina de impressao do Melhor Envio.
        const link = JSON.parse(await r.data.text()).link;
        if (!/^https:\/\/([a-z0-9-]+\.)?melhorenvio\.com\.br\//.test(String(link))) throw new Error('link');
        destino = link;
      } else {
        destino = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
        setTimeout(() => URL.revokeObjectURL(destino), 5 * 60 * 1000);
      }
      if (aba) aba.location.href = destino; else window.location.assign(destino);
      if (doc !== 'dace') carregar();
    } catch (e) {
      aba?.close();
      let msg = 'Não deu pra abrir a etiqueta agora. Tente de novo.';
      try { msg = JSON.parse(await e.response.data.text()).erro || msg; } catch { /* mensagem padrao */ }
      toast.error(msg);
    } finally {
      setAcao(null);
    }
  };

  const botaoFechar = onFechar && (
    <IconButton icon={X} size="sm" ariaLabel="Fechar pedido" onClick={onFechar} />
  );

  if (erro) {
    return (
      <div className="flex items-start gap-2 p-4">
        <div role="alert" className="flex-1 flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{erro}</div>
        {botaoFechar}
      </div>
    );
  }
  if (!pedido) return <div className="p-10 grid place-items-center"><Loader2 className="animate-spin text-[var(--text-muted)]" aria-label="Carregando" /></div>;

  const st = STATUS_PEDIDO[pedido.status] || STATUS_PEDIDO.NOVO;
  const envio = pedido.envio || null;
  const stEnvio = envio ? STATUS_ENVIO[envio.status] || STATUS_ENVIO.A_ETIQUETAR : null;
  const custoEnvio = envio ? (envio.custoEtiqueta ?? envio.custoCotado) : 0;
  const temEtiqueta = envio && ['ETIQUETA_PRONTA', 'POSTADO', 'EM_TRANSITO', 'PROBLEMA', 'ENTREGUE'].includes(envio.status);
  const podeComprar = envio && pedido.status === 'PAGO' && ['A_ETIQUETAR', 'ERRO_COMPRA'].includes(envio.status);
  const telDigitos = String(pedido.telefone || '').replace(/\D/g, '');
  const wa = telDigitos ? `https://wa.me/${telDigitos.length <= 11 ? `55${telDigitos}` : telDigitos}` : null;
  const historico = [
    { quando: pedido.criadoEm, texto: `Pedido ${ORIGEM_HIST[pedido.origem] || 'criado'}`, cor: 'var(--info)' },
    pedido.cobranca ? { quando: pedido.cobranca.criadoEm, texto: `Cobrança ${pedido.cobranca.metodo === 'PIX' ? 'Pix' : 'por link'} enviada`, cor: 'var(--warning)' } : null,
    envio?.compradoEm ? { quando: envio.compradoEm, texto: `Etiqueta comprada (${envio.transportadora} ${envio.servicoNome})`, cor: 'var(--info)' } : null,
    envio?.postadoEm ? { quando: envio.postadoEm, texto: `Postado${envio.rastreio ? ` · ${envio.rastreio}` : ''}`, cor: 'var(--info)' } : null,
    pedido.pagoEm ? { quando: pedido.pagoEm, texto: pedido.venda ? `Pago${pedido.venda.metodoPagamento ? ` (${pedido.venda.metodoPagamento.toLowerCase()})` : ''} · venda #${pedido.venda.numero}` : 'Pago', cor: 'var(--success)' } : null,
    pedido.entregueEm ? { quando: pedido.entregueEm, texto: envio ? 'Entregue' : pedido.entrega === 'ENTREGA' ? 'Saiu pra entrega' : 'Retirado', cor: 'var(--text-secondary)' } : null,
    pedido.canceladoEm ? { quando: pedido.canceladoEm, texto: 'Cancelado', cor: 'var(--danger)' } : null,
    PROXIMO_PASSO[pedido.status] ? { quando: null, texto: (pedido.status === 'PAGO' && envio && PROXIMO_ENVIO[envio.status]) || PROXIMO_PASSO[pedido.status], pendente: true } : null,
  ].filter(Boolean).sort((a, b) => (a.pendente ? 1 : b.pendente ? -1 : new Date(a.quando) - new Date(b.quando)));
  const comoPagou = pedido.venda?.metodoPagamento
    ? ROTULO_METODO[pedido.venda.metodoPagamento] || pedido.venda.metodoPagamento.toLowerCase()
    : pedido.cobranca
      ? `${pedido.cobranca.metodo === 'PIX' ? 'Pix' : 'Link de pagamento'} · enviado ${fmtQuando(pedido.cobranca.criadoEm)}`
      : pedido.status === 'CANCELADO' ? 'Não pago' : 'Cobrança ainda não enviada';
  const ocupado = Boolean(acao);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3.5 border-b border-[var(--border-subtle)]">
        <div className="min-w-0">
          <h2 className="m-0 text-sm font-bold tracking-tight text-[var(--text-main)]">Pedido #{pedido.numero}</h2>
          <p className="m-0 mt-0.5 text-xs text-[var(--text-muted)]">{ORIGEM_LONGA[pedido.origem] || pedido.origem} · {fmtQuando(pedido.criadoEm)}</p>
        </div>
        <div className="flex items-center gap-1">
          <Badge variant={st.variante}>{st.rotulo}</Badge>
          {botaoFechar}
        </div>
      </div>

      <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--border-subtle)]">
        <span className="w-[38px] h-[38px] rounded-full grid place-items-center shrink-0 bg-[var(--success-soft)] text-[var(--success-text)] text-[13px] font-bold" aria-hidden="true">{iniciais(pedido.nomeCliente)}</span>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-semibold text-[var(--text-main)] truncate">{pedido.nomeCliente}</div>
          <div className="text-xs text-[var(--text-muted)]">{mascaraTelefone(pedido.telefone)}</div>
        </div>
        {wa && (
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] text-[13px] font-semibold text-[var(--text-main)] hover:bg-[var(--bg-subtle)] shrink-0"
          >
            <MessageCircle size={14} aria-hidden="true" />Conversar
          </a>
        )}
      </div>

      <div className="px-4 pt-3 pb-1 text-xs font-medium text-[var(--text-muted)]">Itens</div>
      <ul className="m-0 p-0 list-none">
        {(pedido.itens || []).map((i, idx) => (
          <li key={idx}><Linha rotulo={`${i.quantidade}× ${i.nome}`} valor={fmtBRL(i.subtotal)} /></li>
        ))}
      </ul>
      <Linha
        muted
        rotulo={(
          <span className="inline-flex items-center gap-1.5">
            {pedido.entrega === 'ENTREGA' ? <Truck size={14} aria-hidden="true" /> : <Store size={14} aria-hidden="true" />}
            {pedido.entrega === 'ENTREGA' ? `Entrega${pedido.endereco ? ` · ${pedido.endereco}` : ''}` : 'Retira no local'}
          </span>
        )}
        valor={fmtBRL(pedido.frete)}
      />
      {pedido.desconto > 0 && <Linha muted rotulo="Desconto" valor={`- ${fmtBRL(pedido.desconto)}`} />}
      <Linha forte rotulo="Total" valor={fmtBRL(pedido.total)} />
      {pedido.valorEntrada > 0 && pedido.valorEntrada < pedido.total && (
        <>
          <Linha rotulo="Entrada (paga agora)" valor={fmtBRL(pedido.valorEntrada)} />
          <Linha muted rotulo="Restante, na retirada" valor={fmtBRL(Math.round((pedido.total - pedido.valorEntrada) * 100) / 100)} />
        </>
      )}

      {envio && (
        <section aria-label="Envio" className="mx-4 mt-3 rounded-xl border border-[var(--border-main)] overflow-hidden">
          <div className="flex items-center gap-3 px-3 py-2.5 bg-[var(--bg-subtle)]">
            <LogoTransportadora logo={envio.logo} nome={envio.transportadora} />
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-semibold text-[var(--text-main)] truncate">{envio.transportadora} · {envio.servicoNome}</div>
              {envio.prazoDias ? <div className="text-xs text-[var(--text-muted)]">Prazo de até {envio.prazoDias} {envio.prazoDias === 1 ? 'dia útil' : 'dias úteis'}</div> : null}
            </div>
            {pedido.status !== 'NOVO' && pedido.status !== 'AGUARDANDO_PAGAMENTO' && pedido.status !== 'CANCELADO' && <Badge variant={stEnvio.variante}>{stEnvio.rotulo}</Badge>}
          </div>
          <dl className="m-0 grid grid-cols-2 text-[13px]">
            <div className="px-3 py-2 border-t border-[var(--border-subtle)]">
              <dt className="text-xs text-[var(--text-muted)]">Cliente pagou de frete</dt>
              <dd className="m-0 font-semibold tabular-nums text-[var(--text-main)]">{envio.valorCobrado > 0 ? fmtBRL(envio.valorCobrado) : 'Grátis'}</dd>
            </div>
            <div className="px-3 py-2 border-t border-l border-[var(--border-subtle)]">
              <dt className="text-xs text-[var(--text-muted)]">{envio.custoEtiqueta != null ? 'Etiqueta custou' : 'Etiqueta custa (cotação)'}</dt>
              <dd className="m-0 font-semibold tabular-nums text-[var(--text-main)]">{fmtBRL(custoEnvio)}</dd>
            </div>
          </dl>
          {custoEnvio > envio.valorCobrado + 0.009 && (
            <p className="m-0 px-3 py-2 border-t border-[var(--border-subtle)] text-xs text-[var(--warning-text)] bg-[var(--warning-soft)]">
              A etiqueta custa {fmtBRL(custoEnvio - envio.valorCobrado)} a mais do que o cliente pagou de frete. A diferença fica por conta da loja.
            </p>
          )}
          {envio.rastreio && (
            <div className="flex items-center gap-2 px-3 py-2 border-t border-[var(--border-subtle)] text-[13px]">
              <span className="text-[var(--text-muted)]">Rastreio</span>
              <span className="font-semibold tabular-nums text-[var(--text-main)]">{envio.rastreio}</span>
              <button type="button" className="ml-auto min-h-9 px-2 rounded-lg text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-subtle)]" onClick={async () => (await copiarTexto(envio.rastreio)) && toast.success('Código copiado.')}>Copiar</button>
              {envio.linkRastreio && <a href={envio.linkRastreio} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 min-h-9 px-2 rounded-lg text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-subtle)]"><ExternalLink size={13} aria-hidden="true" />Acompanhar</a>}
            </div>
          )}
          {envio.erro && envio.status === 'ERRO_COMPRA' && (
            <p role="alert" className="m-0 px-3 py-2 border-t border-[var(--border-subtle)] text-xs text-[var(--danger-text)] bg-[var(--danger-soft)]">{envio.erro}</p>
          )}
        </section>
      )}
      <Linha muted rotulo="Como pagou" valor={<span className="font-medium">{comoPagou}</span>} />

      {pedido.observacao && (
        <p className="mx-4 mt-3 mb-0 px-3 py-2.5 rounded-lg bg-[var(--bg-subtle)] text-[13px] text-[var(--text-secondary)] whitespace-pre-wrap">
          <b className="text-[var(--text-main)]">Observação:</b> {pedido.observacao}
        </p>
      )}

      <div className="px-4 pt-3 pb-1 text-xs font-medium text-[var(--text-muted)]">Histórico</div>
      <ol className="m-0 px-4 pb-3 list-none" aria-label="Histórico">
        {historico.map((h, i) => (
          <li key={i} className="relative flex gap-2.5 pb-2.5 last:pb-0 text-[13px]">
            {i < historico.length - 1 && <span className="absolute left-[4px] top-3.5 bottom-0 w-px bg-[var(--border-main)]" aria-hidden="true" />}
            <span
              className={clsx('relative mt-1 w-[9px] h-[9px] rounded-full shrink-0', h.pendente && 'border border-[var(--border-strong)] bg-[var(--bg-card)]')}
              style={h.pendente ? undefined : { background: h.cor }}
              aria-hidden="true"
            />
            <span className="w-[86px] shrink-0 text-xs tabular-nums text-[var(--text-muted)] pt-px">{h.pendente ? 'Próximo' : fmtQuando(h.quando)}</span>
            <span className={clsx('min-w-0', h.pendente ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]')}>{h.texto}</span>
          </li>
        ))}
      </ol>

      {(podeEditar && ['NOVO', 'AGUARDANDO_PAGAMENTO', 'PAGO'].includes(pedido.status)) || pedido.venda || temEtiqueta ? (
        <div className="flex flex-col gap-2 p-4 border-t border-[var(--border-subtle)]">
          {podeEditar && pedido.status === 'NOVO' && (
            <>
              <Button fullWidth icon={Send} loading={acao === 'aceitar'} disabled={ocupado} onClick={() => executar('aceitar', 'aceitar', null, 'Pix enviado no WhatsApp do cliente.')}>Aceitar e mandar Pix no WhatsApp</Button>
              <Button fullWidth variant="secondary" icon={Wallet} disabled={ocupado} onClick={() => setModal('pago')}>Marcar como pago</Button>
              <Button fullWidth variant="danger-soft" icon={XCircle} disabled={ocupado} onClick={() => setModal('cancelar')}>Recusar pedido</Button>
            </>
          )}
          {podeEditar && pedido.status === 'AGUARDANDO_PAGAMENTO' && (
            <>
              <p className="m-0 text-xs text-[var(--text-muted)]">Esperando o cliente pagar{pedido.formaEscolhida ? ` com ${pedido.formaEscolhida === 'CARTAO' ? 'cartão' : 'Pix'} na página do pedido` : ''}. Quando o pagamento cair, o pedido vai sozinho para “Pago · separar”.</p>
              {pedido.erroCobranca && <p role="alert" className="m-0 text-xs px-3 py-2 rounded-lg bg-[var(--warning-soft)] text-[var(--warning-text)]">O banco não gerou o Pix deste pedido: {pedido.erroCobranca}</p>}
              <Button fullWidth icon={Wallet} disabled={ocupado} onClick={() => setModal('pago')}>Marcar como pago</Button>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" size="sm" icon={RotateCw} loading={acao === 'reenviar'} disabled={ocupado} onClick={() => executar('reenviar', 'reenviar', null, 'Cobrança reenviada.')}>Reenviar cobrança</Button>
                <Button variant="secondary" size="sm" icon={Copy} onClick={async () => (await copiarTexto(pedido.linkPublico)) && toast.success('Link copiado.')}>Copiar link</Button>
              </div>
              <Button fullWidth variant="danger-soft" icon={XCircle} disabled={ocupado} onClick={() => setModal('cancelar')}>Cancelar pedido</Button>
            </>
          )}
          {podeEditar && podeComprar && (
            <>
              <Button fullWidth icon={Tag} loading={acao === 'etiqueta'} disabled={ocupado} onClick={() => { setCustoNovo(null); setModal('etiqueta'); }}>
                {envio.status === 'ERRO_COMPRA' ? 'Tentar comprar a etiqueta de novo' : `Comprar etiqueta · ${fmtBRL(envio.custoCotado)}`}
              </Button>
              <p className="m-0 text-xs text-[var(--text-muted)]">Sai do saldo da sua conta no Melhor Envio.</p>
            </>
          )}
          {envio && envio.status === 'COMPRANDO' && <p className="m-0 text-xs text-[var(--text-muted)]">Comprando a etiqueta… Atualize em instantes.</p>}
          {temEtiqueta && (
            <>
              <Button fullWidth icon={Printer} loading={acao === 'imprimir'} disabled={ocupado} onClick={() => imprimir('etiqueta')}>
                {envio.impressoes > 0 ? 'Imprimir a etiqueta de novo' : 'Imprimir etiqueta'}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" size="sm" icon={FileText} loading={acao === 'dace'} disabled={ocupado} onClick={() => imprimir('dace')}>Declaração de conteúdo</Button>
                {podeEditar && envio.status === 'ETIQUETA_PRONTA'
                  ? <Button variant="danger-soft" size="sm" icon={XCircle} disabled={ocupado} onClick={() => setModal('cancelar-etiqueta')}>Cancelar etiqueta</Button>
                  : <span />}
              </div>
              <p className="m-0 text-xs text-[var(--text-muted)]">
                {envio.impressoes > 0 ? 'É a mesma etiqueta: reimprimir não cobra de novo. Cole em um pacote só. ' : ''}
                O tamanho (10x15 térmica ou A4) é o que está escolhido na sua conta do Melhor Envio.
              </p>
            </>
          )}
          {podeEditar && pedido.status === 'PAGO' && (!envio || temEtiqueta) && (
            <Button fullWidth variant={envio ? 'secondary' : 'primary'} icon={pedido.entrega === 'ENTREGA' ? Truck : Store} loading={acao === 'entregar'} disabled={ocupado} onClick={() => executar('entregar', 'entregar', null, 'Cliente avisado.')}>
              {envio ? 'Marcar como entregue' : pedido.entrega === 'ENTREGA' ? 'Saiu pra entrega e avisar cliente' : 'Marcar como retirado'}
            </Button>
          )}
          {pedido.venda && (
            <p className="m-0 flex items-start gap-2 text-[13px] text-[var(--success-text)] bg-[var(--success-soft)] rounded-lg p-3">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>Venda #{pedido.venda.numero} lançada no caixa e estoque baixado. <Link to="/app/vendas" className="underline font-semibold">Ver vendas</Link></span>
            </p>
          )}
        </div>
      ) : null}

      <ConfirmarAcao
        isOpen={modal === 'pago'}
        onClose={() => setModal(null)}
        titulo={`Marcar o pedido #${pedido.numero} como pago`}
        rotuloConfirmar="Confirmar pagamento"
        variante="primary"
        onConfirmar={async () => {
          const ok = await executar('pago', 'pago', { metodoPagamento: metodo }, 'Pago! Venda lançada e estoque baixado.');
          if (ok) setModal(null);
          return ok;
        }}
      >
        <p className="text-sm text-[var(--text-secondary)] mb-3">Use quando o cliente pagou fora do link (dinheiro na retirada, por exemplo). A venda entra no caixa e o estoque baixa.</p>
        <Select label="Como pagou" aria-label="Como pagou" value={metodo} onChange={(e) => setMetodo(e.target.value)} options={METODOS} placeholder="" />
      </ConfirmarAcao>

      <ConfirmarAcao
        isOpen={modal === 'etiqueta'}
        onClose={() => { setModal(null); setCustoNovo(null); }}
        titulo={`Comprar a etiqueta do pedido #${pedido.numero}`}
        rotuloConfirmar={`Comprar por ${fmtBRL(custoNovo ?? envio?.custoCotado ?? 0)}`}
        variante="primary"
        onConfirmar={async () => {
          const fechar = await comprarEtiqueta(custoNovo);
          if (fechar) setModal(null);
          return fechar;
        }}
      >
        {envio && (
          <div className="space-y-2 text-sm text-[var(--text-secondary)]">
            {custoNovo != null && (
              <p role="alert" className="m-0 px-3 py-2 rounded-lg bg-[var(--warning-soft)] text-[var(--warning-text)]">
                O frete mudou desde a cotação: era {fmtBRL(envio.custoCotado)} e agora é <b>{fmtBRL(custoNovo)}</b>. O cliente pagou {envio.valorCobrado > 0 ? fmtBRL(envio.valorCobrado) : 'frete grátis'}.
              </p>
            )}
            <p className="m-0"><b className="text-[var(--text-main)]">{envio.transportadora} · {envio.servicoNome}</b> pra {pedido.nomeCliente}.</p>
            <p className="m-0">O valor sai do saldo da sua conta no Melhor Envio e entra como despesa no financeiro. Dá pra cancelar a etiqueta antes de postar.</p>
          </div>
        )}
      </ConfirmarAcao>

      <ConfirmarAcao
        isOpen={modal === 'cancelar-etiqueta'}
        onClose={() => setModal(null)}
        titulo={`Cancelar a etiqueta do pedido #${pedido.numero}`}
        rotuloConfirmar="Cancelar etiqueta"
        onConfirmar={async () => {
          const ok = await executar('cancelar-etiqueta', 'envio/cancelar', null, 'Etiqueta cancelada. O valor volta pro seu saldo no Melhor Envio.');
          if (ok) setModal(null);
          return ok;
        }}
      >
        <p className="text-sm text-[var(--text-secondary)]">Use se o pacote ainda não foi postado. O pedido continua pago e você pode comprar outra etiqueta depois. Não cole a etiqueta cancelada em nenhum pacote.</p>
      </ConfirmarAcao>

      <ConfirmarAcao
        isOpen={modal === 'cancelar'}
        onClose={() => setModal(null)}
        titulo={pedido.status === 'NOVO' ? `Recusar o pedido #${pedido.numero}` : `Cancelar o pedido #${pedido.numero}`}
        rotuloConfirmar={pedido.status === 'NOVO' ? 'Recusar pedido' : 'Cancelar pedido'}
        pedirMotivo
        rotuloMotivo="Motivo (vai na mensagem pro cliente)"
        onConfirmar={async (motivo) => {
          const ok = await executar('cancelar', 'cancelar', { motivo }, 'Pedido cancelado e cliente avisado.');
          if (ok) setModal(null);
          return ok;
        }}
      >
        <p className="text-sm text-[var(--text-secondary)]">O estoque não muda (só baixa quando o pedido é pago).</p>
      </ConfirmarAcao>
    </div>
  );
}
