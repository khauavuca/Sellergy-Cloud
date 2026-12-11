// Pacotes na pagina publica de agendamento: a vitrine (cartoes com preco e
// economia) e a compra, paga na propria pagina. O pacote so fica utilizavel
// depois do pagamento (servidor: agenda/pacotesPublico.js).
import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, ChevronLeft, Ticket } from 'lucide-react';
import api from '../../services/api';
import { Button, Input } from '../ui';
import TelaPagamento from '../pagamento/TelaPagamento';
import EntrarCliente from '../conta/EntrarCliente';
import { cabecalhoCliente, sair as sairDaConta } from '../../services/contaCliente';
import { formatarCpfCnpj, erroCpfCnpj, limparCpfCnpj } from '../../utils/cpfCnpj';

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const textoValidade = (dias) => (dias % 30 === 0 ? `${dias / 30} ${dias / 30 === 1 ? 'mês' : 'meses'}` : `${dias} dias`);

/** Cartoes dos pacotes a venda, abaixo da lista de servicos. */
export function VitrinePacotes({ pacotes, onComprar }) {
  if (!pacotes?.length) return null;
  return (
    <section aria-labelledby="titulo-pacotes" className="space-y-3">
      <div>
        <h2 id="titulo-pacotes" className="text-sm font-semibold text-[var(--text-main)]">Pacotes</h2>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">Pague uma vez e agende as sessões quando quiser. Cada sessão sai mais barata.</p>
      </div>
      <ul className="m-0 grid list-none gap-2 p-0">
        {pacotes.map((p) => (
          <li key={p.id} className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3.5">
            <div className="flex items-start gap-3">
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-[var(--text-main)] [overflow-wrap:anywhere]">{p.nome}</span>
                <span className="block text-xs text-[var(--text-muted)] mt-0.5">
                  {p.sessoes} sessões de {p.servico} · vale por {textoValidade(p.validadeDias)}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-base font-bold tabular-nums text-[var(--text-main)]">{fmtBRL(p.preco)}</span>
                <span className="block text-xs text-[var(--text-muted)] tabular-nums">{fmtBRL(p.valorSessao)} a sessão</span>
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              {p.economia > 0
                ? <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--success-text)]">Economize {fmtBRL(p.economia)}</span>
                : <span />}
              <Button variant="secondary" size="sm" className="min-h-[40px]" onClick={() => onComprar(p)} aria-label={`Comprar o pacote ${p.nome}`}>Comprar pacote</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Moldura({ onVoltar, children }) {
  return (
    <div className="min-h-screen bg-[var(--bg-app)] px-4 py-6">
      <div className="max-w-sm mx-auto space-y-4">
        {onVoltar && (
          <button type="button" onClick={onVoltar} className="inline-flex items-center gap-1 min-h-11 -ml-1 text-sm font-semibold text-[var(--text-main)]">
            <ChevronLeft size={18} aria-hidden="true" /> Voltar
          </button>
        )}
        {children}
      </div>
    </div>
  );
}

function Resumo({ p }) {
  return (
    <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]"><Ticket size={15} aria-hidden="true" /> Pacote</div>
      <p className="mt-1.5 text-base font-semibold text-[var(--text-main)] [overflow-wrap:anywhere]">{p.nome}</p>
      <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{p.sessoes} sessões de {p.servico}</p>
      <dl className="m-0 mt-3 space-y-1.5 border-t border-[var(--border-subtle)] pt-3 text-sm">
        <div className="flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Cada sessão</dt><dd className="m-0 tabular-nums text-[var(--text-main)]">{fmtBRL(p.valorSessao)}</dd></div>
        {p.economia > 0 && <div className="flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Você economiza</dt><dd className="m-0 font-semibold tabular-nums text-[var(--success-text)]">{fmtBRL(p.economia)}</dd></div>}
        <div className="flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Validade</dt><dd className="m-0 text-[var(--text-main)]">{textoValidade(p.validadeDias)} depois do pagamento</dd></div>
        {p.intervaloMinDias ? <div className="flex justify-between gap-3"><dt className="text-[var(--text-muted)]">Entre as sessões</dt><dd className="m-0 text-[var(--text-main)]">no mínimo {p.intervaloMinDias} dias</dd></div> : null}
        <div className="flex justify-between gap-3 pt-1.5 text-base font-bold"><dt className="text-[var(--text-main)]">Total</dt><dd className="m-0 tabular-nums text-[var(--text-main)]">{fmtBRL(p.preco)}</dd></div>
      </dl>
    </div>
  );
}

/**
 * Compra de um pacote: entrar na conta -> conferir -> pagar -> liberado.
 * @param {{ slug: string, pacote: object, sessao: object|null, onFechar: () => void }} props
 */
export default function CompraPacote({ slug, pacote, sessao, onFechar }) {
  const [compra, setCompra] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);
  const [pedeCpf, setPedeCpf] = useState(false);
  const [cpf, setCpf] = useState('');
  const rota = compra ? `/publico/agenda/${slug}/pacote-compra/${compra.id}` : null;

  // Enquanto espera o pagamento, confere de tempos em tempos.
  useEffect(() => {
    if (!rota || compra?.status !== 'PENDENTE') return undefined;
    const t = setInterval(() => {
      api.get(rota).then((r) => setCompra((c) => ({ ...c, ...r.data, qrImagem: r.data.qrImagem || c.qrImagem }))).catch(() => {});
    }, 8000);
    return () => clearInterval(t);
  }, [rota, compra?.status]);

  const atualizar = () => api.get(rota).then((r) => setCompra((c) => ({ ...c, ...r.data, qrImagem: r.data.qrImagem || c.qrImagem }))).catch(() => {});

  const comprar = async (e) => {
    e?.preventDefault();
    if (pedeCpf && erroCpfCnpj(cpf, true)) { setErro(erroCpfCnpj(cpf, true)); return; }
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post(`/publico/agenda/${slug}/pacotes/${pacote.id}/comprar`, pedeCpf ? { cpfCnpj: limparCpfCnpj(cpf) } : {}, { headers: cabecalhoCliente() });
      setCompra(r.data);
    } catch (err) {
      const d = err.response?.data;
      if (d?.codigo === 'SEM_SESSAO') { sairDaConta(); return; }
      // O banco pede CPF de quem paga: mostra o campo e tenta de novo.
      if (err.response?.status === 422) setPedeCpf(true);
      setErro(d?.erro || 'Não foi possível iniciar a compra. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  };

  const gerarPix = async () => {
    const r = await api.post(`${rota}/pix`, {});
    setCompra((c) => ({ ...c, ...r.data, pixFalhou: false }));
  };

  if (!sessao?.conta) {
    return (
      <Moldura onVoltar={onFechar}>
        <Resumo p={pacote} />
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
          <EntrarCliente inline slug={slug} motivo="Pra comprar o pacote e usar as sessões depois." />
        </div>
      </Moldura>
    );
  }

  if (compra?.status === 'PAGO') {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--bg-app)] px-4">
        <div className="text-center max-w-sm space-y-2">
          <CheckCircle2 size={40} className="mx-auto text-[var(--success)]" />
          <h1 className="text-xl font-semibold text-[var(--text-main)]">Pagamento confirmado · pacote liberado</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {compra.nome}: {compra.sessoes} sessões{compra.validoAte ? `, válidas até ${new Date(compra.validoAte).toLocaleDateString('pt-BR')}` : ''}.
          </p>
          <p className="text-sm text-[var(--text-muted)]">Ao agendar esse serviço, a sessão desconta do pacote sozinha.</p>
          <Button variant="primary" fullWidth className="mt-4 min-h-[44px]" onClick={onFechar}>Agendar a primeira sessão</Button>
        </div>
      </div>
    );
  }

  if (compra && compra.status !== 'PENDENTE') {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--bg-app)] px-4">
        <div className="text-center max-w-sm space-y-2">
          <AlertCircle size={36} className="mx-auto text-[var(--text-muted)]" />
          <h1 className="text-xl font-semibold text-[var(--text-main)]">O prazo desta compra acabou</h1>
          <p className="text-sm text-[var(--text-secondary)]">Nada foi cobrado. Se ainda quiser o pacote, é só comprar de novo.</p>
          <Button variant="primary" className="min-h-[44px]" onClick={onFechar}>Voltar</Button>
        </div>
      </div>
    );
  }

  if (compra) {
    return (
      <Moldura onVoltar={onFechar}>
        <TelaPagamento
          valor={compra.valor}
          rotulo={`Pacote · ${compra.nome}`}
          detalhe={`${compra.sessoes} sessões. O pacote é liberado assim que o pagamento cair.`}
          pix={{ copiaECola: compra.qrCode, qrImagem: compra.qrImagem, expiraEm: compra.expiraEm }}
          cartao={compra.cartao}
          rotaCartao={rota}
          onPago={atualizar}
          pixFalhou={!!compra.pixFalhou}
          onGerarPix={gerarPix}
        />
      </Moldura>
    );
  }

  return (
    <Moldura onVoltar={onFechar}>
      <form onSubmit={comprar} className="space-y-4">
        <Resumo p={pacote} />
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-main)] px-3.5 py-2.5 text-sm">
          <span className="min-w-0 truncate text-[var(--text-secondary)]">Comprando como <strong className="text-[var(--text-main)]">{sessao.conta.nome || sessao.conta.telefone}</strong></span>
          <button type="button" onClick={sairDaConta} className="min-h-11 shrink-0 font-semibold text-[var(--text-main)]">Trocar</button>
        </div>
        {pedeCpf && (
          <Input
            label="CPF ou CNPJ de quem paga" inputMode="numeric" placeholder="000.000.000-00"
            value={cpf} onChange={(e) => setCpf(formatarCpfCnpj(e.target.value))}
            hint="O banco pede esse dado para gerar a cobrança." required
          />
        )}
        {erro && (
          <div role="alert" className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[var(--danger-soft)]">
            <AlertCircle size={16} className="text-[var(--danger)] mt-0.5" />
            <p className="text-sm text-[var(--danger-text)]">{erro}</p>
          </div>
        )}
        <Button type="submit" variant="primary" size="lg" fullWidth loading={enviando}>Ir para o pagamento · {fmtBRL(pacote.preco)}</Button>
        <p className="text-xs text-center text-[var(--text-muted)]">Pix ou cartão, na próxima tela. O pacote só vale depois de pago.</p>
      </form>
    </Moldura>
  );
}
