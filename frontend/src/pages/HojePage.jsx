// /app/hoje — o dia da dona. No computador: números do dia + 2 colunas
// (agora + agenda do dia · cobrar rápido + avisos, fixos ao lado).
// No celular: os mesmos blocos em abas Hoje / Agenda / Cobrar (Pix na hora).
// Mockup: layout/project/Hoje.dc.html. Backend: /hoje e /agenda/:id/concluir.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Loader2, RefreshCw, Copy, CheckCircle2, Delete, QrCode, Bell } from 'lucide-react';
import api from '../services/api';
import { iniciais } from '../components/agenda/agendaUtils';
import ConcluirAtendimento from '../components/agenda/ConcluirAtendimento';
import { valorAReceber } from '../components/agenda/agendaUtils';
import { Pagina, FaixaNumeros, Numero, Painel, AbasPilula, Badge, Button, Input, useToast } from '../components/ui';
import { formatarCpfCnpj, erroCpfCnpj, limparCpfCnpj } from '../utils/cpfCnpj';
import { novaChave, comChave } from '../utils/chaveRepeticao';

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtHora = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fmtDia = (d) => {
  const t = new Date(d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const fmtFalta = (min) => {
  if (min <= 0) return 'agora';
  if (min < 60) return `em ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `em ${h} h ${m} min` : `em ${h} h`;
};
const erroDe = (e, padrao) => e?.response?.data?.erro || padrao;

const VARIANTE_STATUS = { CONFIRMED: 'success', PENDING: 'warning', COMPLETED: 'neutral' };

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'apagar'];
const INTERVALO_RESUMO = 60 * 1000;
const INTERVALO_PIX = 4000;
const PIX_DESISTE_MS = 20 * 60 * 1000;
// Valores em dinheiro encolhem um pouco no celular pra não cortar.
const VALOR_COMPACTO = 'max-sm:[&>div:nth-child(2)]:text-lg';

function CobrarRapido({ pagamentoConfigurado, exigeCpf = false, aoMudar }) { // aoMudar = recarrega o resumo do dia
  const toast = useToast();
  const [centavos, setCentavos] = useState('');
  // Asaas pede CPF/CNPJ de quem paga: o campo so aparece nesse caso.
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [erroCpf, setErroCpf] = useState(null);
  const [pix, setPix] = useState(null);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState(null);
  const acompanhando = useRef(null); // id do Pix que esta sendo acompanhado
  // Chave da tentativa: repetir o envio (clique duplo, rede caiu e tentou de
  // novo) devolve o mesmo Pix. Muda quando o valor ou o CPF mudam.
  const chave = useRef(novaChave());
  const enviando = useRef(false);

  useEffect(() => () => { acompanhando.current = null; }, []);

  // Consulta leve a cada poucos segundos ate pagar, expirar ou desistir.
  const acompanhar = useCallback(async (id) => {
    acompanhando.current = id;
    const inicio = Date.now();
    while (acompanhando.current === id && Date.now() - inicio < PIX_DESISTE_MS) {
      await new Promise((ok) => { setTimeout(ok, INTERVALO_PIX); });
      if (acompanhando.current !== id) return;
      if (document.hidden) continue;
      try {
        const r = await api.get(`/hoje/cobrancas/${id}`);
        if (acompanhando.current !== id) return;
        setPix((p) => (p && p.id === id ? { ...p, ...r.data } : p));
        if (r.data.status === 'PAGO') { aoMudar?.(); return; }
        if (r.data.status !== 'PENDENTE') return;
      } catch { /* rede oscilou: tenta no proximo ciclo */ }
    }
  }, [aoMudar]);

  const teclar = (t) => {
    if (pix) return;
    setErro(null);
    chave.current = novaChave();
    setCentavos((v) => (t === 'apagar' ? v.slice(0, -1) : `${v}${t}`.replace(/^0+/, '').slice(0, 7)));
  };

  const gerar = async () => {
    const erroDoc = exigeCpf ? erroCpfCnpj(cpfCnpj, true) : null;
    setErroCpf(erroDoc);
    if (erroDoc) return;
    if (enviando.current) return; // segundo toque antes de a tela travar o botao
    enviando.current = true;
    setGerando(true);
    setErro(null);
    try {
      const r = await api.post('/hoje/cobrar', {
        centavos: Number(centavos),
        ...(exigeCpf ? { cpfCnpj: limparCpfCnpj(cpfCnpj) } : {}),
      }, comChave(chave.current));
      chave.current = novaChave();
      setPix(r.data);
      aoMudar?.(); // atualiza o "A receber"
      acompanhar(r.data.id);
    } catch (e) {
      if (e?.response?.data?.campos?.includes('cpfCnpj')) setErroCpf(erroDe(e, 'Confira o CPF ou CNPJ.'));
      else setErro(erroDe(e, 'Não foi possível gerar o Pix.'));
    } finally {
      enviando.current = false;
      setGerando(false);
    }
  };

  const nova = () => { chave.current = novaChave(); acompanhando.current = null; setPix(null); setCentavos(''); setCpfCnpj(''); setErroCpf(null); setErro(null); };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(pix.qrCode);
      toast.success('Código Pix copiado.');
    } catch {
      toast.error('Não foi possível copiar. Segure o código e copie.');
    }
  };

  const valor = Number(centavos || 0) / 100;

  if (!pagamentoConfigurado) {
    return (
      <Painel titulo="Cobrar rápido" subtitulo="Pix na hora, com QR Code">
        <p className="m-0 text-[13px] text-[var(--text-secondary)]">Pra gerar Pix na hora, ative o recebimento por Pix uma vez.</p>
        <Link to="/app/configuracoes?secao=recebimento" className="mt-3 inline-flex items-center justify-center h-10 px-4 rounded-lg bg-[var(--primary)] text-[var(--text-on-primary)] text-sm font-semibold">
          Ativar Pix
        </Link>
      </Painel>
    );
  }

  return (
    <Painel titulo="Cobrar rápido" subtitulo="Pix na hora, com QR Code">
      <p className="m-0 text-center text-3xl font-bold tabular-nums text-[var(--text-main)]" aria-live="polite">{fmtBRL(valor)}</p>

      {!pix && (
        <>
          <div className="grid grid-cols-3 gap-2 mt-3" role="group" aria-label="Teclado do valor">
            {TECLAS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => teclar(t)}
                aria-label={t === 'apagar' ? 'Apagar último número' : t}
                className="min-h-14 lg:min-h-11 rounded-lg bg-[var(--bg-subtle)] text-lg font-semibold text-[var(--text-main)] hover:bg-[var(--border-main)] active:scale-[0.98] grid place-items-center"
              >
                {t === 'apagar' ? <Delete size={20} aria-hidden /> : t}
              </button>
            ))}
          </div>
          {exigeCpf && (
            <div className="mt-3">
              <Input
                label="CPF ou CNPJ de quem paga"
                inputMode="numeric"
                value={cpfCnpj}
                onChange={(e) => { chave.current = novaChave(); setCpfCnpj(formatarCpfCnpj(e.target.value)); setErroCpf(null); }}
                placeholder="000.000.000-00"
                error={erroCpf}
                hint="O Asaas pede esse dado para gerar o Pix."
              />
            </div>
          )}
          {erro && <p role="alert" className="m-0 text-[13px] text-[var(--danger-text)] mt-3">{erro}</p>}
          <Button fullWidth className="mt-3 max-lg:h-12" icon={QrCode} loading={gerando} disabled={valor < 1} onClick={gerar}>
            Gerar Pix
          </Button>
        </>
      )}

      {pix && pix.status === 'PAGO' && (
        <div className="mt-4 text-center" role="status">
          <CheckCircle2 size={40} className="mx-auto text-[var(--success-text)]" aria-hidden />
          <p className="m-0 mt-2 text-base font-semibold text-[var(--text-main)]">Pago às {fmtHora(pix.pagoEm || new Date())}</p>
          <p className="m-0 text-[13px] text-[var(--text-muted)]">Entrada lançada no caixa de hoje.</p>
          <Button fullWidth className="mt-3" onClick={nova}>Nova cobrança</Button>
        </div>
      )}

      {pix && pix.status !== 'PAGO' && (
        <div className="mt-3 space-y-3">
          {pix.qrCodeBase64 && (
            <img
              src={pix.qrCodeBase64.startsWith('data:') ? pix.qrCodeBase64 : `data:image/png;base64,${pix.qrCodeBase64}`}
              alt={`QR Code do Pix de ${fmtBRL(pix.valor)}`}
              className="mx-auto w-52 h-52 rounded-lg bg-white p-2"
              onError={(e) => { e.currentTarget.hidden = true; }}
            />
          )}
          {pix.qrCode && (
            <div>
              <label htmlFor="pix-copia" className="text-xs font-semibold text-[var(--text-secondary)]">Pix copia e cola</label>
              <textarea id="pix-copia" readOnly value={pix.qrCode} rows={3} className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-main)] p-2 text-xs break-all" />
              <Button variant="secondary" fullWidth icon={Copy} onClick={copiar}>Copiar código</Button>
            </div>
          )}
          {pix.status === 'PENDENTE' ? (
            <p className="m-0 flex items-center justify-center gap-2 text-[13px] text-[var(--text-muted)]" role="status">
              <Loader2 size={14} className="animate-spin" aria-hidden /> Esperando o pagamento…
            </p>
          ) : (
            <p className="m-0 text-[13px] text-center text-[var(--warning-text)]" role="status">Este Pix {pix.status === 'EXPIRADO' ? 'expirou' : 'foi cancelado'}.</p>
          )}
          <Button variant="ghost" fullWidth onClick={nova}>{pix.status === 'PENDENTE' ? 'Digitar outro valor' : 'Nova cobrança'}</Button>
        </div>
      )}
    </Painel>
  );
}

/** Situação de cada horário em relação a agora. */
function situacao(h, agora) {
  if (h.status === 'COMPLETED') return 'feito';
  const ini = new Date(h.inicio).getTime();
  const fim = h.fim ? new Date(h.fim).getTime() : ini + 30 * 60000;
  if (agora < ini) return 'futuro';
  return agora < fim ? 'agora' : 'pendente';
}

function Avatar({ nome, pequeno = false }) {
  return (
    <span aria-hidden="true" className={clsx('rounded-full grid place-items-center flex-shrink-0 bg-[var(--primary-soft)] text-[var(--primary)] font-bold', pequeno ? 'w-8 h-8 text-[11px]' : 'w-10 h-10 text-sm')}>
      {iniciais(nome)}
    </span>
  );
}

const detalheHorario = (h) => [h.servico, h.profissional && `com ${h.profissional}`].filter(Boolean).join(' ') || 'Sem serviço informado';

/** O que pede ação agora: quem está sendo atendido, o que passou da hora sem concluir e o próximo. */
function PainelAgora({ emCurso, pendentes, proximo, minutosProximo, concluindo, aoConcluir }) {
  const vazio = !emCurso.length && !pendentes.length;
  return (
    <Painel
      titulo="Agora"
      subtitulo={vazio ? 'Ninguém em atendimento neste momento' : undefined}
      acoes={proximo ? (
        <span className="text-xs font-medium text-[var(--text-muted)]">
          Próximo: <b className="text-[var(--text-main)] tabular-nums">{fmtHora(proximo.inicio)}</b> · {proximo.cliente} · {fmtFalta(minutosProximo)}
        </span>
      ) : <span className="text-xs text-[var(--text-muted)]">Nenhum outro horário hoje</span>}
      semPadding
    >
      {emCurso.length > 0 && (
        <ul className="m-0 p-0 list-none">
          {emCurso.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-[var(--border-subtle)] last:border-b-0 bg-[var(--primary-soft)]">
              <Avatar nome={h.cliente} />
              <div className="flex-1 min-w-[180px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-bold text-[var(--text-main)] [overflow-wrap:anywhere]">{h.cliente}</span>
                  <Badge variant="success">em atendimento desde {fmtHora(h.inicio)}</Badge>
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">{detalheHorario(h)}</div>
              </div>
              <Button size="sm" icon={CheckCircle2} loading={concluindo === h.id} onClick={() => aoConcluir(h)} className="max-sm:w-full max-sm:h-11">
                Concluir e cobrar
              </Button>
            </li>
          ))}
        </ul>
      )}
      {pendentes.length > 0 && (
        <div className={clsx(emCurso.length > 0 && 'border-t border-[var(--border-subtle)]')}>
          <p className="m-0 px-4 pt-3 pb-1 text-xs font-semibold text-[var(--warning-text)]">
            Passou do horário e não foi concluído ({pendentes.length})
          </p>
          <ul className="m-0 p-0 list-none">
            {pendentes.map((h) => (
              <li key={h.id} className="grid grid-cols-[48px_1fr_auto] gap-3 items-center px-4 py-2.5 border-b border-[var(--border-subtle)] last:border-b-0 text-[13px]">
                <span className="font-bold tabular-nums text-[var(--text-main)]">{fmtHora(h.inicio)}</span>
                <span className="min-w-0">
                  <span className="block font-semibold text-[var(--text-main)] [overflow-wrap:anywhere]">{h.cliente}</span>
                  <span className="block text-xs text-[var(--text-muted)] truncate">{detalheHorario(h)}</span>
                </span>
                <Button size="sm" variant="secondary" loading={concluindo === h.id} onClick={() => aoConcluir(h)} aria-label={`Concluir e cobrar o horário de ${h.cliente}`}>
                  Concluir
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {vazio && (
        <p className="m-0 px-4 py-3 text-[13px] text-[var(--text-muted)]">
          {proximo ? `O próximo é ${proximo.cliente}, ${detalheHorario(proximo)}.` : 'Tudo concluído por hoje.'}
        </p>
      )}
    </Painel>
  );
}

export default function HojePage() {
  const toast = useToast();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [atualizando, setAtualizando] = useState(false);
  const [aba, setAba] = useState('hoje');
  const [agora, setAgora] = useState(() => Date.now());
  const [filtroProf, setFiltroProf] = useState('todos');
  const [concluindo, setConcluindo] = useState(null);

  const carregar = useCallback(async () => {
    try {
      const r = await api.get('/hoje');
      setDados(r.data);
      setAgora(Date.now());
      setErro(null);
    } catch (e) {
      setErro(erroDe(e, 'Não foi possível carregar o resumo de hoje.'));
    } finally {
      setAtualizando(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carrega ao montar
    carregar();
    const id = setInterval(() => { if (!document.hidden) carregar(); }, INTERVALO_RESUMO);
    return () => clearInterval(id);
  }, [carregar]);

  // Concluir = fecha o ciclo serviço→venda (mesmo endpoint da Agenda).
  // Com valor a receber, pergunta antes como a cliente pagou.
  const [aConcluir, setAConcluir] = useState(null);
  const concluir = (h) => {
    if (valorAReceber(h) > 0) setAConcluir(h);
    else concluirDeFato(h, null);
  };
  const concluirDeFato = async (h, metodoPagamento) => {
    setConcluindo(h.id);
    try {
      const r = await api.patch(`/agenda/${h.id}/concluir`, metodoPagamento ? { metodoPagamento } : {});
      const v = r.data?.venda;
      const extras = [];
      if (r.data?.pacote) extras.push(`sessão ${r.data.pacote.sessoesUsadas} de ${r.data.pacote.sessoesTotal} do pacote`);
      if (r.data?.sinalAbatido > 0) extras.push(`sinal de ${fmtBRL(r.data.sinalAbatido)} já descontado`);
      toast.success(
        (v
          ? `Atendimento concluído · Venda #${v.numero}${v.valor > 0 ? ` (${fmtBRL(v.valor)})` : ''}`
          : 'Atendimento concluído') + (extras.length ? ` · ${extras.join(' · ')}` : '')
      );
      carregar();
    } catch (e) {
      toast.error(erroDe(e, 'Não foi possível concluir o atendimento.'));
    } finally {
      setConcluindo(null);
      setAConcluir(null);
    }
  };

  const agenda = dados?.agenda || null;
  const horarios = useMemo(() => (agenda?.horarios || []).map((h) => ({ ...h, situacao: situacao(h, agora) })), [agenda, agora]);

  const emCurso = horarios.filter((h) => h.situacao === 'agora');
  const pendentes = horarios.filter((h) => h.situacao === 'pendente');
  const futuros = horarios.filter((h) => h.situacao === 'futuro');
  const proximo = futuros[0] || null;
  const atendidos = horarios.filter((h) => h.situacao === 'feito').length;

  const profissionais = useMemo(
    () => [...new Set(horarios.map((h) => h.profissional).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [horarios]
  );
  const filtroValido = filtroProf === 'todos' || profissionais.includes(filtroProf) ? filtroProf : 'todos';
  const horariosVisiveis = filtroValido === 'todos' ? horarios : horarios.filter((h) => h.profissional === filtroValido);

  if (!dados) {
    return (
      <div className="p-6 text-center">
        {erro ? (
          <>
            <p role="alert" className="text-sm text-[var(--danger-text)]">{erro}</p>
            <Button className="mt-4" variant="secondary" icon={RefreshCw} onClick={() => carregar()}>Tentar de novo</Button>
          </>
        ) : <Loader2 className="mx-auto animate-spin text-[var(--text-muted)]" aria-label="Carregando" />}
      </div>
    );
  }

  const ABAS = [['hoje', 'Hoje'], ...(agenda ? [['agenda', 'Agenda']] : []), ['cobrar', 'Cobrar']];
  // No celular cada bloco mora numa aba; no computador tudo aparece.
  const soNaAba = (...ids) => !ids.includes(aba) && 'max-lg:hidden';

  const minutosProximo = proximo ? Math.max(0, Math.round((new Date(proximo.inicio).getTime() - agora) / 60000)) : 0;
  const naoLidos = dados.avisos.filter((a) => !a.lida).length;

  const blocoAvisos = (
    <Painel
      titulo={<span className="inline-flex items-center gap-2"><Bell size={14} aria-hidden /> Avisos</span>}
      acoes={naoLidos ? <Badge variant="info">{naoLidos} {naoLidos === 1 ? 'novo' : 'novos'}</Badge> : null}
      semPadding
    >
      {dados.avisos.length === 0 ? (
        <p className="m-0 px-4 py-3 text-[13px] text-[var(--text-muted)]">Nenhum aviso por enquanto.</p>
      ) : (
        <ul className="m-0 p-0 list-none">
          {dados.avisos.map((a) => {
            const conteudo = (
              <>
                <span aria-hidden="true" className={clsx('mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0', a.lida ? 'bg-transparent' : 'bg-[var(--info)]')} />
                <span className="flex-1 min-w-0">
                  <span className={clsx('block text-[13px] [overflow-wrap:anywhere]', a.lida ? 'text-[var(--text-secondary)]' : 'font-semibold text-[var(--text-main)]')}>{a.titulo}</span>
                  <span className="block text-xs text-[var(--text-muted)] truncate">{a.mensagem}</span>
                </span>
                <span className="text-xs text-[var(--text-muted)] tabular-nums flex-shrink-0">{new Date(a.criadoEm).toDateString() === new Date().toDateString() ? fmtHora(a.criadoEm) : new Date(a.criadoEm).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span>
              </>
            );
            return (
              <li key={a.id} className="border-b border-[var(--border-subtle)] last:border-b-0">
                {a.link
                  ? <Link to={a.link} className="flex items-start gap-2.5 px-4 py-2.5 min-h-11 hover:bg-[var(--bg-subtle)]">{conteudo}</Link>
                  : <div className="flex items-start gap-2.5 px-4 py-2.5">{conteudo}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </Painel>
  );

  const ROTULO_SITUACAO = { agora: ['success', 'Agora'], pendente: ['warning', 'Concluir'] };

  const blocoAgenda = agenda && (
    <Painel
      titulo="Agenda do dia"
      subtitulo={`${agenda.total} ${agenda.total === 1 ? 'horário' : 'horários'} · ${atendidos} ${atendidos === 1 ? 'concluído' : 'concluídos'}`}
      acoes={profissionais.length > 1 ? (
        <AbasPilula
          rotulo="Filtrar por profissional"
          valor={filtroValido}
          onChange={setFiltroProf}
          abas={[{ valor: 'todos', rotulo: 'Todos' }, ...profissionais.map((p) => ({ valor: p, rotulo: p }))]}
        />
      ) : null}
      semPadding
    >
      {horariosVisiveis.length === 0 ? (
        <p className="m-0 px-4 py-3 text-[13px] text-[var(--text-muted)]">
          Nenhum horário marcado hoje. <Link to="/app/agenda" className="font-semibold underline">Abrir agenda</Link>
        </p>
      ) : (
        <ul className="m-0 p-0 list-none">
          {horariosVisiveis.map((h) => {
            const feito = h.situacao === 'feito';
            const marca = ROTULO_SITUACAO[h.situacao];
            return (
              <li
                key={h.id}
                className={clsx(
                  'grid grid-cols-[48px_1fr_auto] gap-3 items-center px-4 py-2.5 border-b border-[var(--border-subtle)] last:border-b-0 text-[13px]',
                  h.situacao === 'agora' && 'bg-[var(--primary-soft)]',
                  feito && 'opacity-60'
                )}
              >
                <span className="font-bold tabular-nums text-[var(--text-main)]">{fmtHora(h.inicio)}</span>
                <span className="min-w-0">
                  <span className={clsx('block font-semibold [overflow-wrap:anywhere] text-[var(--text-main)]', feito && 'line-through decoration-[var(--text-muted)]')}>{h.cliente}</span>
                  <span className="block text-xs text-[var(--text-muted)] truncate">{[h.servico, h.profissional].filter(Boolean).join(' · ') || 'Sem serviço informado'}</span>
                </span>
                {marca
                  ? <Badge variant={marca[0]}>{marca[1]}</Badge>
                  : <Badge variant={VARIANTE_STATUS[h.status] || 'neutral'}>{h.rotuloStatus}</Badge>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="px-4 py-2.5 border-t border-[var(--border-subtle)]">
        <Link to="/app/agenda" className="text-[13px] font-semibold text-[var(--primary)] hover:underline">Abrir agenda completa</Link>
      </div>
    </Painel>
  );

  return (
    <Pagina>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[13px] text-[var(--text-muted)]">{fmtDia(dados.data)}</p>
        <Button variant="ghost" size="sm" icon={RefreshCw} loading={atualizando} onClick={() => { setAtualizando(true); carregar(); }} aria-label="Atualizar">
          <span className="hidden sm:inline">Atualizar</span>
        </Button>
      </div>
      {erro && <p role="alert" className="m-0 text-[13px] text-[var(--danger-text)]">{erro} Mostrando os últimos dados.</p>}

      <FaixaNumeros min={150}>
        <Numero
          destaque
          className="max-sm:col-span-2"
          rotulo="Vendeu hoje"
          valor={fmtBRL(dados.vendeu.valor)}
          detalhe={`${dados.vendeu.quantidade} ${dados.vendeu.quantidade === 1 ? 'venda' : 'vendas'}`}
        />
        <Numero
          className={VALOR_COMPACTO}
          rotulo="A receber"
          valor={fmtBRL(dados.aReceber.valor)}
          tom={dados.aReceber.quantidade ? 'alerta' : 'neutro'}
          detalhe={dados.aReceber.quantidade ? `${dados.aReceber.quantidade} Pix/links em aberto` : 'Nada em aberto'}
        />
        <Numero
          className={VALOR_COMPACTO}
          rotulo="Saldo do caixa"
          valor={dados.caixa.aberto ? fmtBRL(dados.caixa.saldo) : 'Fechado'}
          detalhe={dados.caixa.aberto ? `Aberto às ${fmtHora(dados.caixa.abertoEm)}` : 'Abre sozinho na 1ª venda'}
        />
        {agenda && (
          <Numero
            rotulo="Atendidos"
            valor={atendidos}
            tom="sucesso"
            detalhe={`de ${agenda.total} ${agenda.total === 1 ? 'horário' : 'horários'}`}
          />
        )}
        {agenda && (
          <Numero
            rotulo={pendentes.length ? 'Para concluir' : 'Faltam'}
            valor={pendentes.length || futuros.length}
            tom={pendentes.length ? 'alerta' : 'neutro'}
            detalhe={pendentes.length ? 'Passou da hora, sem concluir' : proximo ? `Próximo às ${fmtHora(proximo.inicio)}` : 'Nenhum outro hoje'}
          />
        )}
      </FaixaNumeros>

      <div role="tablist" aria-label="Seções" className="lg:hidden grid gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]" style={{ gridTemplateColumns: `repeat(${ABAS.length}, 1fr)` }}>
        {ABAS.map(([id, t]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={aba === id}
            onClick={() => setAba(id)}
            className={clsx('min-h-11 rounded-lg text-sm font-semibold', aba === id ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-secondary)]')}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Duas colunas: o dia (agora + agenda) e, ao lado, cobrar e avisos. */}
      <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 flex flex-col gap-4">
          {agenda && (
            <div className={clsx('min-w-0', soNaAba('hoje'))}>
              <PainelAgora emCurso={emCurso} pendentes={pendentes} proximo={proximo} minutosProximo={minutosProximo} concluindo={concluindo} aoConcluir={concluir} />
            </div>
          )}
          {agenda && <div className={clsx('min-w-0', soNaAba('agenda'))}>{blocoAgenda}</div>}
          {!agenda && <div className={clsx('min-w-0', soNaAba('hoje'))}>{blocoAvisos}</div>}
        </div>

        <aside aria-label="Cobrar e avisos" className="min-w-0 flex flex-col gap-4">
          <div className={clsx('min-w-0', soNaAba('cobrar'))}>
            <CobrarRapido pagamentoConfigurado={dados.pagamentoConfigurado} exigeCpf={dados.pagamentoExigeCpf} aoMudar={carregar} />
          </div>
          {agenda && <div className={clsx('min-w-0', soNaAba('hoje'))}>{blocoAvisos}</div>}
        </aside>
      </div>
      <ConcluirAtendimento
        atendimento={aConcluir}
        enviando={Boolean(aConcluir) && concluindo === aConcluir.id}
        onFechar={() => setAConcluir(null)}
        onConfirmar={(forma) => concluirDeFato(aConcluir, forma)}
      />
    </Pagina>
  );
}
