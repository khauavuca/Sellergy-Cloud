// /conta — "Minha conta" do cliente final, em 4 abas: Início (o que importa
// agora: próximo horário, pedido em andamento, presentes e lugares), Pedidos,
// Horários e Perfil. A aba fica na URL (?aba=) pra o voltar do celular funcionar. Entra pelo WhatsApp (EntrarCliente);
// o código sai pelo WhatsApp da loja de onde veio (?de=slug).
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Calendar, ChevronRight, Gift, Home, Loader2, LogOut, MapPin, Receipt, Ticket, User } from 'lucide-react';
import EntrarCliente from '../components/conta/EntrarCliente';
import { contaApi, sair, useContaCliente, atualizarConta } from '../services/contaCliente';
import api from '../services/api';
import { Button } from '../components/ui';

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDia = (d) => new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
const fmtHorario = (d) => new Date(d).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const STATUS_PEDIDO = { NOVO: 'Recebido', ACEITO: 'Aceito', AGUARDANDO_PAGAMENTO: 'Aguardando pagamento', PAGO: 'Pago', EM_PREPARO: 'Em preparo', PRONTO: 'Pronto', SAIU_PARA_ENTREGA: 'Saiu pra entrega', ENTREGUE: 'Entregue', CONCLUIDO: 'Concluído', CANCELADO: 'Cancelado', RECUSADO: 'Recusado' };

const ABAS = [
  { id: 'inicio', rotulo: 'Início', icone: Home },
  { id: 'pedidos', rotulo: 'Pedidos', icone: Receipt },
  { id: 'horarios', rotulo: 'Horários', icone: Calendar },
  { id: 'perfil', rotulo: 'Perfil', icone: User },
];
const ENCERRADOS = ['ENTREGUE', 'CONCLUIDO', 'CANCELADO', 'RECUSADO'];
const COR_STATUS = {
  AGUARDANDO_PAGAMENTO: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  CANCELADO: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
  RECUSADO: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
};
const corDoStatus = (s) => COR_STATUS[s] || 'bg-[var(--success-soft)] text-[var(--success-text)]';

const cartao = 'block rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-3';

function Secao({ icone: Icone, titulo, acao, children }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3 min-h-8">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-main)]"><Icone size={16} aria-hidden="true" /> {titulo}</h2>
        {acao}
      </div>
      {children}
    </section>
  );
}

function Vazio({ children }) {
  return <p className="rounded-2xl border border-dashed border-[var(--border-main)] px-4 py-5 text-sm text-center text-[var(--text-muted)]">{children}</p>;
}

function VerTodos({ onClick, children }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-0.5 min-h-11 -my-2 text-xs font-semibold text-[var(--primary)]">
      {children} <ChevronRight size={14} aria-hidden="true" />
    </button>
  );
}

function Pedido({ p }) {
  return (
    <a href={p.link} className={`${cartao} flex items-center justify-between gap-3`}>
      <span className="min-w-0 space-y-1">
        <strong className="block text-sm text-[var(--text-main)] truncate">Pedido #{p.numero} · {p.loja}</strong>
        <span className="flex items-center gap-2 flex-wrap text-xs text-[var(--text-muted)]">
          {fmtDia(p.criadoEm)}
          <span className={`inline-flex items-center h-5 px-2 rounded-full font-semibold ${corDoStatus(p.status)}`}>{STATUS_PEDIDO[p.status] || p.status}</span>
        </span>
      </span>
      <span className="flex items-center gap-1 flex-none text-sm font-semibold tabular-nums text-[var(--text-main)]">{fmtBRL(p.total)} <ChevronRight size={16} className="text-[var(--text-muted)]" aria-hidden="true" /></span>
    </a>
  );
}

function Horario({ h }) {
  return (
    <div className={cartao}>
      <strong className="block text-sm text-[var(--text-main)]">{h.servico}</strong>
      <span className="block text-xs text-[var(--text-muted)]">{fmtHorario(h.data)} · {h.lugar}{h.profissional ? ` · com ${h.profissional}` : ''}</span>
    </div>
  );
}

function Presente({ p }) {
  return (
    <a href={p.valido ? p.link : undefined} className={`${cartao} ${p.valido ? 'bg-[var(--success-soft)] border-transparent text-[var(--success-text)]' : 'opacity-60'}`}>
      <strong className="block text-sm">{p.descricao}</strong>
      <span className="block text-xs">{p.lugar}</span>
      <div className="flex gap-1 my-2" aria-hidden="true">
        {Array.from({ length: Math.min(p.limite, 10) }).map((_, i) => (
          <span key={i} className="flex-1 h-1.5 rounded-full" style={{ background: i < p.usados ? 'currentColor' : 'color-mix(in srgb, currentColor 25%, transparent)' }} />
        ))}
      </div>
      <span className="block text-xs">Usou {p.usados} de {p.limite}{p.validoAte ? ` · até ${fmtDia(p.validoAte)}` : ''}{p.valido ? ' · toque pra usar' : ' · encerrado'}</span>
    </a>
  );
}

const SITUACAO_PACOTE = { ACABOU: 'Sessões usadas', VENCIDO: 'Venceu' };

/** Compra de pacote ainda sem pagamento: mostra o prazo e leva de volta ao pagamento. */
function PacotePendente({ p }) {
  const ate = new Date(p.pagarAte);
  return (
    <div className={cartao}>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <strong className="block text-sm text-[var(--text-main)] [overflow-wrap:anywhere]">{p.nome}</strong>
          <span className="block text-xs text-[var(--text-muted)]">{p.lugar}</span>
        </span>
        <strong className="flex-none text-base tabular-nums text-[var(--text-main)]">{fmtBRL(p.valor)}</strong>
      </div>
      <span className="inline-block mt-2 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--warning-text)]">Aguardando pagamento</span>
      <span className="block mt-1.5 text-xs text-[var(--text-muted)]">
        Pague até {fmtDia(p.pagarAte)}, {ate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
        {p.horario ? '. Depois disso o horário reservado volta pra agenda.' : '.'}
      </span>
      {p.pagarLink && (
        <a href={p.pagarLink} className="mt-3 flex min-h-[44px] items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--text-on-primary)]">Pagar agora</a>
      )}
    </div>
  );
}

function Pacote({ p, onCancelado }) {
  const ativo = p.situacao === 'ATIVO';
  const Tag = ativo && p.link ? 'a' : 'div';
  const [confirmando, setConfirmando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [erro, setErro] = useState(null);
  const cancelar = async () => {
    setCancelando(true);
    setErro(null);
    try {
      await contaApi.cancelarPacote(p.id);
      onCancelado?.();
    } catch (e) {
      setErro(e.response?.data?.erro || 'Não foi possível cancelar agora. Tente de novo.');
      setCancelando(false);
    }
  };
  return (
    <div>
    <Tag {...(ativo && p.link ? { href: p.link } : {})} className={`${cartao} ${ativo ? '' : 'opacity-60'}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <strong className="block text-sm text-[var(--text-main)] [overflow-wrap:anywhere]">{p.nome}</strong>
          <span className="block text-xs text-[var(--text-muted)]">{p.lugar}</span>
        </span>
        <span className="flex-none text-right">
          <strong className="block text-base tabular-nums text-[var(--text-main)]">{p.saldo}</strong>
          <span className="block text-xs text-[var(--text-muted)]">de {p.sessoesTotal} sobrando</span>
        </span>
      </div>
      <div className="flex gap-1 my-2 text-[var(--primary)]" role="img" aria-label={`${p.sessoesUsadas} de ${p.sessoesTotal} sessões usadas`}>
        {Array.from({ length: Math.min(p.sessoesTotal, 20) }).map((_, i) => (
          <span key={i} className="flex-1 h-1.5 rounded-full" style={{ background: i < p.sessoesUsadas ? 'currentColor' : 'color-mix(in srgb, currentColor 25%, transparent)' }} />
        ))}
      </div>
      <span className="block text-xs text-[var(--text-muted)]">
        {ativo
          ? `${p.marcadas > 0 ? `${p.marcadas} já marcada${p.marcadas === 1 ? '' : 's'} · ` : ''}vale até ${fmtDia(p.validoAte)}${p.link && p.livres > 0 ? ' · toque pra agendar' : ''}`
          : SITUACAO_PACOTE[p.situacao] || 'Encerrado'}
      </span>
    </Tag>
    {ativo && p.cancelaAte && (
      <div className="px-1 pt-1.5 pb-1 text-xs text-[var(--text-muted)]">
        {!confirmando ? (
          <button type="button" className="min-h-[44px] font-semibold underline text-[var(--text-secondary)]" onClick={() => setConfirmando(true)}>
            Cancelar a compra (até {fmtDia(p.cancelaAte)}, {new Date(p.cancelaAte).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })})
          </button>
        ) : (
          <div className="flex flex-col gap-2 rounded-xl border border-[var(--border-main)] p-3">
            <span className="text-[13px] text-[var(--text-main)]">Cancelar este pacote? O valor pago é devolvido e os horários marcados com ele são cancelados.</span>
            {erro && <span role="alert" className="text-[var(--danger-text)]">{erro}</span>}
            <span className="flex gap-2">
              <Button variant="danger" className="min-h-[44px]" loading={cancelando} onClick={cancelar}>Cancelar a compra</Button>
              <Button variant="secondary" className="min-h-[44px]" disabled={cancelando} onClick={() => { setConfirmando(false); setErro(null); }}>Manter o pacote</Button>
            </span>
          </div>
        )}
      </div>
    )}
    </div>
  );
}

function Lugar({ l }) {
  const [falhou, setFalhou] = useState(false);
  const logo = l.logo || (l.logoCaminho ? `${api.defaults.baseURL}${l.logoCaminho}` : null);
  return (
    <div className={`${cartao} flex items-center gap-3`}>
      {logo && !falhou
        ? <img src={logo} alt="" className="w-10 h-10 flex-none rounded-full object-cover" onError={() => setFalhou(true)} />
        : <span className="w-10 h-10 flex-none rounded-full grid place-items-center bg-[var(--primary-soft,var(--bg-subtle))] text-[var(--primary)] text-sm font-semibold" aria-hidden="true">{(l.nome || '?').trim()[0]?.toUpperCase()}</span>}
      <strong className="flex-1 min-w-0 truncate text-sm text-[var(--text-main)]">{l.nome}</strong>
      {l.loja && <a href={l.loja} className="min-h-11 inline-flex items-center px-3 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)]">Loja</a>}
      {l.agenda && <a href={l.agenda} className="min-h-11 inline-flex items-center px-3 rounded-xl bg-[var(--primary)] text-xs font-semibold text-[var(--text-on-primary)]">Agendar</a>}
    </div>
  );
}

export default function MinhaContaPage() {
  const [params, setParams] = useSearchParams();
  const de = params.get('de') || '';
  const aba = ABAS.some((a) => a.id === params.get('aba')) ? params.get('aba') : 'inicio';
  const sessao = useContaCliente();
  const [entrar, setEntrar] = useState(false);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [editando, setEditando] = useState(false);
  const [perfil, setPerfil] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [fotoFalhou, setFotoFalhou] = useState(false);

  const carregar = useCallback(() => {
    Promise.all([contaApi.eu(), contaApi.resumo()])
      .then(([eu, r]) => { atualizarConta(eu.data); setErro(null); setDados(r.data); })
      .catch((e) => {
        if (e.response?.status === 401) sair();
        else setErro('Não deu pra carregar sua conta. Tente de novo.');
      });
  }, []);

  const logado = !!sessao?.token;
  useEffect(() => { if (logado) carregar(); }, [logado, carregar]);

  const voltar = de ? `/loja/${de}` : null;
  const conta = sessao?.conta;

  if (!logado) {
    return (
      <div className="min-h-screen bg-[var(--bg-app)] grid place-items-center px-4">
        <div className="max-w-sm w-full text-center space-y-3">
          <User className="mx-auto text-[var(--text-muted)]" />
          <h1 className="text-lg font-semibold text-[var(--text-main)]">Minha conta</h1>
          {de ? (
            <>
              <p className="text-sm text-[var(--text-muted)]">Seus pedidos, horários e presentes num lugar só.</p>
              <button type="button" onClick={() => setEntrar(true)} className="w-full h-12 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] font-semibold">Entrar com WhatsApp</button>
            </>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">Entre pela loja ou agenda onde você é cliente, no botão de conta lá em cima.</p>
          )}
        </div>
        <EntrarCliente slug={de} aberto={entrar} onFechar={() => setEntrar(false)} />
      </div>
    );
  }

  const irPara = (id) => {
    const p = new URLSearchParams(params);
    if (id === 'inicio') p.delete('aba'); else p.set('aba', id);
    setParams(p);
    window.scrollTo({ top: 0 });
  };

  const salvarPerfil = async (e) => {
    e.preventDefault();
    setSalvando(true);
    try {
      const r = await contaApi.salvar(perfil);
      atualizarConta(r.data);
      setEditando(false);
    } catch (err) {
      setErro(err.response?.data?.erro || 'Não deu pra salvar.');
    } finally {
      setSalvando(false);
    }
  };

  const iniciais = (conta?.nome || '?').trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const pedidos = dados?.pedidos || [];
  const horarios = dados?.horarios || [];
  const presentes = dados?.presentes || [];
  const pacotes = dados?.pacotes || [];
  const lugares = dados?.lugares || [];
  const emAndamento = pedidos.filter((p) => !ENCERRADOS.includes(p.status));
  const anteriores = pedidos.filter((p) => ENCERRADOS.includes(p.status));
  const contagem = { pedidos: emAndamento.length, horarios: horarios.length };
  const agenda = lugares.find((l) => l.agenda)?.agenda || null;

  return (
    <div className="min-h-screen bg-[var(--bg-app)]">
      <div className="max-w-lg mx-auto px-4 pt-5 pb-10">
        {voltar && <Link to={voltar} className="inline-flex items-center gap-1 min-h-11 text-sm font-semibold text-[var(--text-secondary)]"><ArrowLeft size={16} /> Voltar pra loja</Link>}

        <div className="flex items-center gap-3 mt-1">
          <div className="w-12 h-12 flex-none rounded-full overflow-hidden bg-[var(--primary-soft,var(--bg-subtle))] text-[var(--primary)] grid place-items-center font-semibold">
            {conta?.fotoUrl && !fotoFalhou
              ? <img src={conta.fotoUrl} alt="" className="w-full h-full object-cover" onError={() => setFotoFalhou(true)} />
              : iniciais}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-semibold text-[var(--text-main)] truncate">{conta?.nome || 'Minha conta'}</h1>
            <p className="text-xs text-[var(--text-muted)]">{conta?.telefone} · conta Sellergy</p>
          </div>
        </div>

        <div role="tablist" aria-label="Minha conta" className="sticky top-0 z-10 -mx-4 px-4 mt-4 grid grid-cols-4 bg-[var(--bg-app)] border-b border-[var(--border-main)]">
          {ABAS.map(({ id, rotulo, icone: Icone }) => {
            const ativa = aba === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`aba-${id}`}
                aria-selected={ativa}
                aria-controls="painel-conta"
                onClick={() => irPara(id)}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-14 text-xs font-semibold border-b-2 -mb-px transition-colors ${ativa ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-transparent text-[var(--text-muted)]'}`}
              >
                <span className="relative">
                  <Icone size={18} aria-hidden="true" />
                  {contagem[id] > 0 && <span className="absolute -top-1.5 -right-3 min-w-4 h-4 px-1 rounded-full grid place-items-center bg-[var(--primary)] text-[var(--text-on-primary)] text-[10px] font-bold leading-none">{contagem[id]}<span className="sr-only"> em aberto</span></span>}
                </span>
                {rotulo}
              </button>
            );
          })}
        </div>

        <div id="painel-conta" role="tabpanel" aria-labelledby={`aba-${aba}`} className="pt-5 space-y-6">
          {erro && <p role="alert" className="text-sm text-[var(--danger-text)]">{erro}</p>}
          {!dados && !erro && <Loader2 className="animate-spin mx-auto text-[var(--text-muted)]" aria-label="Carregando" />}

          {dados && aba === 'inicio' && (
            <>
              <Secao icone={Calendar} titulo="Próximo horário" acao={horarios.length > 1 && <VerTodos onClick={() => irPara('horarios')}>Ver os {horarios.length}</VerTodos>}>
                {horarios.length > 0 ? <Horario h={horarios[0]} /> : (
                  <Vazio>Nenhum horário marcado.{agenda && <> <a href={agenda} className="font-semibold text-[var(--primary)]">Agendar agora</a></>}</Vazio>
                )}
              </Secao>

              <Secao icone={Receipt} titulo={emAndamento.length > 1 ? 'Pedidos em andamento' : 'Pedido em andamento'} acao={pedidos.length > 1 && <VerTodos onClick={() => irPara('pedidos')}>Ver todos</VerTodos>}>
                {emAndamento.length > 0 ? <Pedido p={emAndamento[0]} /> : <Vazio>Nenhum pedido em andamento.</Vazio>}
                {emAndamento.length > 1 && <p className="text-xs text-[var(--text-muted)] px-1">e mais {emAndamento.length - 1} em andamento</p>}
              </Secao>

              {pacotes.length > 0 && (
                <Secao icone={Ticket} titulo="Meus pacotes">
                  {pacotes.map((p, i) => (p.situacao === 'PENDENTE'
                    ? <PacotePendente key={p.id} p={p} />
                    : <Pacote key={p.id || `${p.lugar}-${p.nome}-${i}`} p={p} onCancelado={carregar} />))}
                </Secao>
              )}

              {presentes.length > 0 && (
                <Secao icone={Gift} titulo="Meus presentes">
                  {presentes.map((p) => <Presente key={p.link || p.descricao} p={p} />)}
                </Secao>
              )}

              <Secao icone={MapPin} titulo="Meus lugares">
                {lugares.length > 0 ? lugares.map((l) => <Lugar key={l.nome} l={l} />) : <Vazio>As lojas e agendas onde você é cliente aparecem aqui.</Vazio>}
              </Secao>
            </>
          )}

          {dados && aba === 'pedidos' && (
            <>
              {pedidos.length === 0 && <Vazio>Nenhum pedido ainda.</Vazio>}
              {emAndamento.length > 0 && (
                <Secao icone={Receipt} titulo="Em andamento">
                  {emAndamento.map((p) => <Pedido key={p.link} p={p} />)}
                </Secao>
              )}
              {anteriores.length > 0 && (
                <Secao icone={Receipt} titulo="Anteriores">
                  {anteriores.map((p) => <Pedido key={p.link} p={p} />)}
                </Secao>
              )}
            </>
          )}

          {dados && aba === 'horarios' && (
            <Secao icone={Calendar} titulo="Meus horários" acao={agenda && <a href={agenda} className="inline-flex items-center min-h-11 -my-2 text-xs font-semibold text-[var(--primary)]">Agendar</a>}>
              {horarios.length > 0 ? horarios.map((h) => <Horario key={`${h.data}-${h.servico}`} h={h} />) : <Vazio>Nenhum horário marcado.</Vazio>}
            </Secao>
          )}

          {dados && aba === 'perfil' && (
            <>
              <Secao icone={User} titulo="Meus dados">
                {!editando ? (
                  <div className={cartao}>
                    <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-sm">
                      <dt className="text-[var(--text-muted)]">Nome</dt><dd className="text-[var(--text-main)]">{conta?.nome || '—'}</dd>
                      <dt className="text-[var(--text-muted)]">WhatsApp</dt><dd className="text-[var(--text-main)]">{conta?.telefone || '—'}</dd>
                      <dt className="text-[var(--text-muted)]">Aniversário</dt><dd className="text-[var(--text-main)]">{conta?.dataNascimento ? conta.dataNascimento.split('-').reverse().join('/') : '—'}</dd>
                      <dt className="text-[var(--text-muted)]">E-mail</dt><dd className="text-[var(--text-main)] break-all">{conta?.email || '—'}</dd>
                      <dt className="text-[var(--text-muted)]">Lembretes</dt><dd className="text-[var(--text-main)]">{conta?.lembretes ? 'Ligados' : 'Desligados'}</dd>
                    </dl>
                    <button type="button" onClick={() => { setPerfil({ nome: conta?.nome || '', dataNascimento: conta?.dataNascimento || '', email: conta?.email || '', lembretes: conta?.lembretes !== false }); setEditando(true); }} className="mt-3 min-h-11 text-sm font-semibold text-[var(--primary)]">Editar</button>
                  </div>
                ) : (
                  <form onSubmit={salvarPerfil} className={`${cartao} space-y-3`}>
                    <input aria-label="Nome" className="w-full h-11 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-main)]" value={perfil.nome} onChange={(e) => setPerfil({ ...perfil, nome: e.target.value })} />
                    <input aria-label="Data de nascimento" type="date" className="w-full h-11 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-main)]" value={perfil.dataNascimento} onChange={(e) => setPerfil({ ...perfil, dataNascimento: e.target.value })} />
                    <input aria-label="E-mail" type="email" placeholder="voce@email.com" className="w-full h-11 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-main)]" value={perfil.email} onChange={(e) => setPerfil({ ...perfil, email: e.target.value })} />
                    <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]"><input type="checkbox" checked={perfil.lembretes} onChange={(e) => setPerfil({ ...perfil, lembretes: e.target.checked })} /> Lembretes de horários e pedidos</label>
                    <div className="flex gap-2">
                      <button type="submit" disabled={salvando} className="flex-1 h-11 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] font-semibold">{salvando ? 'Salvando…' : 'Salvar'}</button>
                      <button type="button" onClick={() => setEditando(false)} className="h-11 px-4 rounded-xl border border-[var(--border-main)] text-[var(--text-secondary)]">Cancelar</button>
                    </div>
                  </form>
                )}
              </Secao>
              <button type="button" onClick={sair} className="w-full inline-flex items-center justify-center gap-2 min-h-12 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-sm font-semibold text-[var(--text-secondary)]"><LogOut size={16} aria-hidden="true" /> Sair da conta</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
