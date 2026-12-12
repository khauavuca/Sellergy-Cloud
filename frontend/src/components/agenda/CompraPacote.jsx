// Pacotes na pagina publica de agendamento (servidor: agenda/pacotesPublico.js).
//   - EscolhaPacote: na confirmacao do horario, "so esta sessao" ou o pacote
//     (o horario escolhido vira a 1a sessao);
//   - CompraPacote: a tela de pagamento. Abre ja com a compra feita junto do
//     agendamento (compraInicial) ou sozinha, vinda da loja (?pacote=).
// O pacote so fica utilizavel depois do pagamento.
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

/**
 * Na confirmacao do horario: pagar so esta sessao ou levar um pacote do
 * servico. `valor` e o id do pacote escolhido (null = so esta sessao).
 */
export function EscolhaPacote({ pacotes, precoSessao, valor, onChange, modo = 'ONLINE', naLoja = false, onNaLoja }) {
  if (!pacotes?.length) return null;
  const ondePaga = modo === 'LOJA' || (modo === 'AMBOS' && naLoja) ? 'você paga na loja' : 'este horário já é a 1ª';
  const opcao = (id, titulo, preco, detalhe, selo) => (
    <label key={id || 'avulso'} className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 cursor-pointer min-h-[44px] ${valor === id ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)]'}`}>
      <input type="radio" name="como-pagar-sessao" checked={valor === id} onChange={() => onChange(id)} className="mt-1" />
      <span className="flex-1 min-w-0">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold text-[var(--text-main)] [overflow-wrap:anywhere]">{titulo}</span>
          <span className="shrink-0 text-sm font-bold tabular-nums text-[var(--text-main)]">{fmtBRL(preco)}</span>
        </span>
        <span className="block text-xs text-[var(--text-muted)] mt-0.5">{detalhe}</span>
        {selo && <span className="inline-block mt-1.5 rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--success-text)]">{selo}</span>}
      </span>
    </label>
  );
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-[var(--text-main)] mb-1">Como você quer levar</legend>
      {opcao(null, 'Só esta sessão', precoSessao, 'Sem pacote: vale só para este horário.')}
      {pacotes.map((p) => opcao(
        p.id, `Pacote de ${p.sessoes} sessões`, p.preco,
        `${fmtBRL(p.valorSessao)} cada · ${ondePaga} · vale por ${textoValidade(p.validadeDias)}`,
        p.economia > 0 ? `Economize ${fmtBRL(p.economia)}` : null,
      ))}
      {valor && modo === 'AMBOS' && (
        <div role="radiogroup" aria-label="Onde pagar o pacote" className="grid grid-cols-2 gap-2 pt-1">
          {[[false, 'Pagar agora', 'Pix ou cartão'], [true, 'Pagar na loja', 'No dia do atendimento']].map(([v, titulo, detalhe]) => (
            <button key={titulo} type="button" role="radio" aria-checked={naLoja === v} onClick={() => onNaLoja(v)}
              className={`rounded-xl border px-3 py-2 text-left min-h-[44px] ${naLoja === v ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)]'}`}>
              <span className="block text-sm font-semibold text-[var(--text-main)]">{titulo}</span>
              <span className="block text-xs text-[var(--text-muted)]">{detalhe}</span>
            </button>
          ))}
        </div>
      )}
      {valor && (modo === 'LOJA' || (modo === 'AMBOS' && naLoja)) && (
        <p className="text-xs text-[var(--text-muted)]">O horário fica marcado e a equipe é avisada. O pacote é pago e liberado na loja.</p>
      )}
    </fieldset>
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
 * Com `compraInicial` (feita junto do agendamento) abre direto no pagamento.
 * @param {{ slug: string, pacote?: object, sessao: object|null, onFechar: () => void, compraInicial?: object }} props
 */
export default function CompraPacote({ slug, pacote, sessao, onFechar, compraInicial = null }) {
  const [compra, setCompra] = useState(compraInicial);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);
  const [pedeCpf, setPedeCpf] = useState(!!compraInicial?.pedeCpf);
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
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post(`/publico/agenda/${slug}/pacotes/${pacote.id}/comprar`, {}, { headers: cabecalhoCliente() });
      setCompra(r.data);
      setPedeCpf(!!r.data.pedeCpf);
    } catch (err) {
      const d = err.response?.data;
      if (d?.codigo === 'SEM_SESSAO') { sairDaConta(); return; }
      setErro(d?.erro || 'Não foi possível iniciar a compra. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  };

  const gerarPix = async () => {
    const r = await api.post(`${rota}/pix`, pedeCpf && cpf ? { cpfCnpj: limparCpfCnpj(cpf) } : {});
    setCompra((c) => ({ ...c, ...r.data, pixFalhou: false, pedeCpf: false }));
    setPedeCpf(false);
  };

  // O banco pediu o CPF de quem paga: com ele, gera o Pix.
  const gerarPixComCpf = async (e) => {
    e.preventDefault();
    if (erroCpfCnpj(cpf, true)) { setErro(erroCpfCnpj(cpf, true)); return; }
    setErro(null);
    setEnviando(true);
    try { await gerarPix(); } catch (err) { setErro(err.response?.data?.erro || 'Não foi possível gerar o Pix.'); } finally { setEnviando(false); }
  };

  const quandoHorario = compra?.horario
    ? `${new Date(compra.horario.data).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })} às ${new Date(compra.horario.data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
    : null;

  if (!compra && !sessao?.conta) {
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
          <h1 className="text-xl font-semibold text-[var(--text-main)]">{quandoHorario ? 'Pagamento confirmado · horário garantido' : 'Pagamento confirmado · pacote liberado'}</h1>
          {quandoHorario && <p className="text-sm text-[var(--text-secondary)]">{compra.horario.servico}, {quandoHorario}. É a 1ª sessão do pacote.</p>}
          <p className="text-sm text-[var(--text-secondary)]">
            {compra.nome}: {compra.sessoes} sessões{compra.validoAte ? `, válidas até ${new Date(compra.validoAte).toLocaleDateString('pt-BR')}` : ''}.
          </p>
          <p className="text-sm text-[var(--text-muted)]">{quandoHorario ? 'Nas próximas vezes, é só agendar: a sessão desconta do pacote sozinha.' : 'Ao agendar esse serviço, a sessão desconta do pacote sozinha.'}</p>
          <Button variant="primary" fullWidth className="mt-4 min-h-[44px]" onClick={onFechar}>{quandoHorario ? 'Agendar outra sessão' : 'Agendar a primeira sessão'}</Button>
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
          <p className="text-sm text-[var(--text-secondary)]">{compraInicial ? 'O horário voltou pra agenda e nada foi cobrado. Se ainda quiser, é só marcar de novo.' : 'Nada foi cobrado. Se ainda quiser o pacote, é só comprar de novo.'}</p>
          <Button variant="primary" className="min-h-[44px]" onClick={onFechar}>Voltar</Button>
        </div>
      </div>
    );
  }

  if (compra) {
    return (
      <Moldura onVoltar={compraInicial ? undefined : onFechar}>
        {pedeCpf && !compra.qrCode && (
          <form onSubmit={gerarPixComCpf} className="space-y-3 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
            <Input
              label="CPF ou CNPJ de quem paga" inputMode="numeric" placeholder="000.000.000-00"
              value={cpf} onChange={(e) => setCpf(formatarCpfCnpj(e.target.value))}
              hint="O banco pede esse dado para gerar o Pix." error={erro || undefined} required
            />
            <Button type="submit" variant="secondary" fullWidth className="min-h-[44px]" loading={enviando}>Gerar o Pix</Button>
          </form>
        )}
        <TelaPagamento
          valor={compra.valor}
          rotulo={`Pacote · ${compra.nome}`}
          detalhe={quandoHorario
            ? `${compra.sessoes} sessões. A 1ª é ${quandoHorario}: o horário fica reservado até o pagamento.`
            : `${compra.sessoes} sessões. O pacote é liberado assim que o pagamento cair.`}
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
