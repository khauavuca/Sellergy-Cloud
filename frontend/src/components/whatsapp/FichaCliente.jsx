import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Check, ChevronDown, Lock, UserPlus } from 'lucide-react';
import { Badge, IconButton, LinhaInfo, useToast } from '../ui';
import api from '../../services/api';
import { erroDaApi, formatarTelefone, hora, iniciais, moeda, nomeDaConversa } from './util';

// Etapas finais do funil: o Kanban não deixa mover à mão (reabre sozinho numa
// nova venda ou agendamento — services/etapaLeadAuto.js).
const SLUGS_FECHADOS = ['fechado-ganho', 'fechado-perdido'];
// Trilha de progresso: só as etapas "de caminho" (perdido e pausa ficam fora).
const SLUGS_FORA_DA_TRILHA = ['fechado-perdido', 'em-pausa'];

/**
 * Etapa do cliente no funil — o mesmo dado do Kanban de Clientes
 * (PUT /crm/leads/:id { etapaId }). Mudou aqui, muda lá.
 */
function EtapaNoFunil({ ficha, podeEditar, onEtapa }) {
  const toast = useToast();
  const [etapas, setEtapas] = useState(null);
  const [aberto, setAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const caixa = useRef(null);
  const atual = ficha.etapa || null;
  const fechado = SLUGS_FECHADOS.includes(atual?.slug);

  useEffect(() => {
    let vivo = true;
    api.get('/crm/stages').then((r) => { if (vivo) setEtapas(Array.isArray(r.data) ? r.data : []); }).catch(() => { if (vivo) setEtapas([]); });
    return () => { vivo = false; };
  }, []);

  // Fecha a lista ao clicar fora ou apertar Esc.
  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => { if (caixa.current && !caixa.current.contains(e.target)) setAberto(false); };
    const esc = (e) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);

  const mover = async (etapa) => {
    setAberto(false);
    if (etapa.id === atual?.id) return;
    setSalvando(true);
    try {
      await api.put(`/crm/leads/${ficha.id}`, { etapaId: etapa.id });
      onEtapa?.({ id: etapa.id, nome: etapa.nome, cor: etapa.cor, slug: etapa.slug });
      toast.success(`Movido para ${etapa.nome}.`);
    } catch (e) {
      toast.error(e?.response?.data?.error || erroDaApi(e, 'Não foi possível mudar a etapa.'));
    } finally {
      setSalvando(false);
    }
  };

  const trilha = (etapas || []).filter((e) => !SLUGS_FORA_DA_TRILHA.includes(e.slug));
  const posicao = trilha.findIndex((e) => e.id === atual?.id);
  const cor = atual?.cor || 'var(--text-muted)';
  const editavel = podeEditar && !fechado && (etapas?.length || 0) > 0;

  return (
    <div className="px-4 py-3.5 border-b border-[var(--border-subtle)] flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold tracking-wider uppercase text-[var(--text-muted)]">Etapa no funil</span>
        <Link to={`/app/crm?lead=${ficha.id}`} className="text-xs font-semibold text-[var(--primary)]">Abrir no Kanban</Link>
      </div>
      <div ref={caixa} className="relative">
        <button
          type="button"
          disabled={!editavel || salvando}
          onClick={() => setAberto((v) => !v)}
          aria-haspopup="listbox"
          aria-expanded={aberto}
          className="w-full h-10 px-3 rounded-lg border flex items-center gap-2.5 text-[13.5px] font-semibold text-[var(--text-main)] text-left transition-colors enabled:hover:brightness-[.98] disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          style={{ borderColor: atual?.cor ? `${atual.cor}66` : 'var(--border-main)', background: atual?.cor ? `${atual.cor}14` : 'var(--bg-subtle)' }}
        >
          <span className="w-2.5 h-2.5 rounded-full flex-none" style={{ background: cor }} aria-hidden="true" />
          <span className="flex-1 min-w-0 truncate">{atual?.nome || 'Sem etapa'}</span>
          {fechado ? <Lock size={14} className="text-[var(--text-muted)]" aria-hidden="true" /> : editavel && <ChevronDown size={15} className="text-[var(--text-muted)]" aria-hidden="true" />}
        </button>
        {aberto && (
          <ul role="listbox" aria-label="Mudar etapa" className="absolute z-20 left-0 right-0 top-[calc(100%+4px)] m-0 p-1 list-none rounded-[10px] border border-[var(--border-main)] bg-[var(--bg-card)] shadow-[var(--shadow-lg)] max-h-72 overflow-y-auto custom-scrollbar">
            {etapas.map((e) => {
              const ativa = e.id === atual?.id;
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={ativa}
                    onClick={() => mover(e)}
                    className={clsx('w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-[13px] text-left text-[var(--text-main)] hover:bg-[var(--bg-subtle)]', ativa && 'bg-[var(--bg-subtle)] font-semibold')}
                  >
                    <span className="w-2.5 h-2.5 rounded-full flex-none" style={{ background: e.cor || 'var(--text-muted)' }} aria-hidden="true" />
                    <span className="flex-1 min-w-0 truncate">{e.nome}</span>
                    {ativa && <Check size={14} className="text-[var(--primary)]" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {trilha.length > 1 && posicao >= 0 && (
        <div className="flex gap-[3px]" aria-hidden="true">
          {trilha.map((e, i) => (
            <span key={e.id} className="flex-1 h-[5px] rounded-full" style={{ background: i <= posicao ? cor : 'var(--border-main)' }} />
          ))}
        </div>
      )}
      <p className="m-0 text-xs text-[var(--text-muted)] leading-relaxed">
        {fechado
          ? 'Etapa final: o Kanban não move à mão. Reabre sozinho numa nova venda ou agendamento.'
          : 'Mudou aqui, muda no Kanban de Clientes.'}
      </p>
    </div>
  );
}

// Link com cara de botão (sem <button> dentro de <a>).
function LinkBotao({ to, primario = false, icon: Icon, className, children }) {
  return (
    <Link
      to={to}
      className={clsx(
        'h-10 px-4 rounded-lg inline-flex items-center justify-center gap-2 text-sm font-semibold transition-colors no-underline',
        primario
          ? 'bg-[var(--primary)] text-[var(--text-on-primary)] hover:bg-[var(--primary-hover)]'
          : 'bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]',
        className
      )}
    >
      {Icon && <Icon size={16} aria-hidden="true" />}
      {children}
    </Link>
  );
}

const data = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—');
const dataHora = (iso) => (iso ? `${new Date(iso).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${hora(iso)}` : null);

/** Coluna da direita: quem é o contato no CRM e o que o bot fez nesta conversa. */
export default function FichaCliente({ conversa, ficha, respostasDoBotHoje, modulos, onVoltar, onEtapa, podeEditar, className }) {
  if (!conversa) return null;
  const nome = nomeDaConversa(conversa);
  const agenda = modulos?.AGENDA === true;
  const vendas = modulos?.VENDAS === true;

  return (
    <aside aria-label="Ficha do cliente" className={clsx('min-w-0 overflow-y-auto custom-scrollbar bg-[var(--bg-card)]', className)}>
      <section>
        <div className="relative px-4 pt-5 pb-4 flex flex-col items-center gap-2 text-center border-b border-[var(--border-subtle)]">
          <IconButton icon={ArrowLeft} ariaLabel="Voltar para a conversa" size="sm" className="xl:hidden absolute left-2 top-2" onClick={onVoltar} />
          <span className="flex-none w-14 h-14 rounded-full grid place-items-center text-lg font-bold bg-[var(--accent-soft)] text-[var(--accent-text)]" aria-hidden="true">
            {iniciais(nome)}
          </span>
          <div className="min-w-0 max-w-full">
            <h2 className="m-0 text-[15px] font-bold text-[var(--text-main)] [overflow-wrap:anywhere]">{nome}</h2>
            {nome !== formatarTelefone(conversa.telefone) && <p className="m-0 mt-0.5 text-xs text-[var(--text-muted)]">{formatarTelefone(conversa.telefone)}</p>}
          </div>
        </div>

        {ficha ? (
          <>
            <EtapaNoFunil ficha={ficha} podeEditar={podeEditar} onEtapa={onEtapa} />
            <div className="grid grid-cols-3 border-b border-[var(--border-subtle)] text-center">
              <div className="px-2 py-3 min-w-0">
                <div className="text-[11px] text-[var(--text-muted)]">Compras</div>
                <strong className="text-[15px] text-[var(--text-main)] tabular-nums">{ficha.compras}</strong>
              </div>
              <div className="px-2 py-3 border-x border-[var(--border-subtle)] min-w-0">
                <div className="text-[11px] text-[var(--text-muted)]">Total</div>
                <strong className="text-[15px] text-[var(--text-main)] tabular-nums truncate block" title={moeda(ficha.totalGasto)}>{moeda(ficha.totalGasto).replace(/,00$/, '')}</strong>
              </div>
              <div className="px-2 py-3 min-w-0">
                <div className="text-[11px] text-[var(--text-muted)]">Última</div>
                <strong className="text-[15px] text-[var(--text-main)] tabular-nums">{ficha.ultimaCompra ? data(ficha.ultimaCompra.data).slice(0, 5) : '—'}</strong>
              </div>
            </div>
            {agenda && (
              <div className="px-4 py-3.5 border-b border-[var(--border-subtle)]">
                <div className="text-xs text-[var(--text-muted)] mb-1.5">Próximo horário</div>
                <div className="flex gap-2.5 items-center">
                  <span className="flex-none w-9 h-9 rounded-lg grid place-items-center bg-[var(--info-soft)] text-[var(--info-text)]" aria-hidden="true">
                    <CalendarDays size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[var(--text-main)]">{dataHora(ficha.proximoHorario?.data) || 'Sem horário marcado'}</div>
                    {ficha.proximoHorario && (
                      <div className="text-xs text-[var(--text-muted)] truncate">
                        {[ficha.proximoHorario.servico, ficha.proximoHorario.especialista?.nome && `com ${ficha.proximoHorario.especialista.nome}`].filter(Boolean).join(' ')}
                        {ficha.proximoHorario.status === 'CONFIRMED' ? ' · confirmado' : ''}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            <div className="p-4 grid grid-cols-2 gap-2 border-b border-[var(--border-subtle)]">
              {agenda && <LinkBotao to={`/app/agenda?${new URLSearchParams({ novo: '1', leadId: ficha.id, nome: ficha.nome || '', telefone: ficha.telefone || '' })}`} primario className="col-span-2">Agendar</LinkBotao>}
              <LinkBotao to={`/app/crm?lead=${ficha.id}`} className={clsx(!vendas && 'col-span-2')}>Ver ficha</LinkBotao>
              {vendas && <LinkBotao to={`/app/vendas?leadId=${ficha.id}`}>Nova venda</LinkBotao>}
            </div>
          </>
        ) : (
          <div className="p-4 flex flex-col gap-3 text-sm text-[var(--text-secondary)] border-b border-[var(--border-subtle)]">
            <p className="m-0">Este número ainda não está nos seus clientes. Cadastre para ver compras, horários e anotações aqui.</p>
            <LinkBotao to="/app/crm" icon={UserPlus}>Cadastrar em Clientes</LinkBotao>
          </div>
        )}
      </section>

      {ficha && (ficha.observacoes || ficha.email || ficha.dataNascimento || ficha.tags) && (
        <section className="border-b border-[var(--border-subtle)]">
          <h3 className="m-0 px-4 pt-3.5 pb-1 text-[13px] font-bold text-[var(--text-main)]">Sobre o cliente</h3>
          {ficha.email && <LinhaInfo rotulo="E-mail" valor={ficha.email} />}
          {ficha.dataNascimento && <LinhaInfo rotulo="Aniversário" valor={new Date(ficha.dataNascimento).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' })} />}
          {ficha.tags && <LinhaInfo rotulo="Etiquetas" valor={ficha.tags} />}
          {ficha.observacoes && (
            <div className="px-4 py-3 text-[13px] text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
              <div className="text-xs text-[var(--text-muted)] mb-1">Anotações</div>
              {ficha.observacoes}
            </div>
          )}
        </section>
      )}

      <section>
        <div className="px-4 pt-3.5 pb-1 flex items-center justify-between gap-2">
          <h3 className="m-0 text-[13px] font-bold text-[var(--text-main)]">Bot nesta conversa</h3>
          <Link to="/app/bots" className="text-xs font-semibold text-[var(--primary)]">Configurar</Link>
        </div>
        <LinhaInfo rotulo="Respostas automáticas hoje" valor={respostasDoBotHoje ?? 0} />
        <LinhaInfo rotulo="Situação">
          <Badge size="sm" variant={conversa.pausaAtiva ? 'neutral' : 'info'}>
            {conversa.pausaAtiva ? (conversa.botPausadoAte ? `Pausado até ${hora(conversa.botPausadoAte)}` : 'Pausado até devolver') : 'Respondendo'}
          </Badge>
        </LinhaInfo>
        <LinhaInfo rotulo="Quando a equipe responde, o bot pausa por 4 horas nesta conversa." />
      </section>
    </aside>
  );
}
