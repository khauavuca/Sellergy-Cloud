// /conta — "Minha conta" do cliente final: presentes, horários, pedidos,
// lugares (só onde já é cliente) e dados. Entra pelo WhatsApp (EntrarCliente);
// o código sai pelo WhatsApp da loja de onde veio (?de=slug).
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Calendar, Gift, Loader2, LogOut, MapPin, Receipt, User } from 'lucide-react';
import EntrarCliente from '../components/conta/EntrarCliente';
import { contaApi, sair, useContaCliente, atualizarConta } from '../services/contaCliente';

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDia = (d) => new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
const fmtHorario = (d) => new Date(d).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const STATUS_PEDIDO = { NOVO: 'Recebido', ACEITO: 'Aceito', AGUARDANDO_PAGAMENTO: 'Aguardando pagamento', PAGO: 'Pago', EM_PREPARO: 'Em preparo', PRONTO: 'Pronto', SAIU_PARA_ENTREGA: 'Saiu pra entrega', ENTREGUE: 'Entregue', CONCLUIDO: 'Concluído', CANCELADO: 'Cancelado', RECUSADO: 'Recusado' };

function Secao({ icone: Icone, titulo, children, vazio }) {
  return (
    <section className="space-y-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-main)]"><Icone size={16} aria-hidden="true" /> {titulo}</h2>
      {children || <p className="text-sm text-[var(--text-muted)] px-1">{vazio}</p>}
    </section>
  );
}

const cartao = 'block rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-3';

export default function MinhaContaPage() {
  const [params] = useSearchParams();
  const de = params.get('de') || '';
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

  return (
    <div className="min-h-screen bg-[var(--bg-app)]">
      <div className="max-w-lg mx-auto px-4 py-5 space-y-6">
        {voltar && <Link to={voltar} className="inline-flex items-center gap-1 min-h-11 text-sm font-semibold text-[var(--text-secondary)]"><ArrowLeft size={16} /> Voltar pra loja</Link>}

        <div className="flex items-center gap-3">
          <div className="w-12 h-12 flex-none rounded-full overflow-hidden bg-[var(--primary-soft,var(--bg-subtle))] text-[var(--primary)] grid place-items-center font-semibold">
            {conta?.fotoUrl && !fotoFalhou
              ? <img src={conta.fotoUrl} alt="" className="w-full h-full object-cover" onError={() => setFotoFalhou(true)} />
              : iniciais}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-semibold text-[var(--text-main)] truncate">{conta?.nome || 'Minha conta'}</h1>
            <p className="text-xs text-[var(--text-muted)]">{conta?.telefone} · conta Sellergy</p>
          </div>
          <button type="button" onClick={sair} className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"><LogOut size={16} /> Sair</button>
        </div>

        {erro && <p role="alert" className="text-sm text-[var(--danger-text)]">{erro}</p>}
        {!dados && !erro && <Loader2 className="animate-spin mx-auto text-[var(--text-muted)]" aria-label="Carregando" />}

        {dados && (
          <>
            <Secao icone={Gift} titulo="Meus presentes" vazio="Nenhum presente por enquanto.">
              {dados.presentes.length > 0 && dados.presentes.map((p) => (
                <a key={p.link || p.descricao} href={p.valido ? p.link : undefined} className={`${cartao} ${p.valido ? 'bg-[var(--success-soft)] border-transparent text-[var(--success-text)]' : 'opacity-60'}`}>
                  <strong className="block text-sm">{p.descricao}</strong>
                  <span className="block text-xs">{p.lugar}</span>
                  <div className="flex gap-1 my-2" aria-hidden="true">
                    {Array.from({ length: Math.min(p.limite, 10) }).map((_, i) => (
                      <span key={i} className="flex-1 h-1.5 rounded-full" style={{ background: i < p.usados ? 'currentColor' : 'color-mix(in srgb, currentColor 25%, transparent)' }} />
                    ))}
                  </div>
                  <span className="block text-xs">Usou {p.usados} de {p.limite}{p.validoAte ? ` · até ${fmtDia(p.validoAte)}` : ''}{p.valido ? ' · toque pra usar' : ' · encerrado'}</span>
                </a>
              ))}
            </Secao>

            <Secao icone={Calendar} titulo="Meus horários" vazio="Nenhum horário marcado.">
              {dados.horarios.length > 0 && dados.horarios.map((h) => (
                <div key={`${h.data}-${h.servico}`} className={cartao}>
                  <strong className="block text-sm text-[var(--text-main)]">{h.servico}</strong>
                  <span className="block text-xs text-[var(--text-muted)]">{fmtHorario(h.data)} · {h.lugar}{h.profissional ? ` · com ${h.profissional}` : ''}</span>
                </div>
              ))}
            </Secao>

            <Secao icone={Receipt} titulo="Meus pedidos" vazio="Nenhum pedido ainda.">
              {dados.pedidos.length > 0 && dados.pedidos.map((p) => (
                <a key={p.link} href={p.link} className={`${cartao} flex justify-between gap-3`}>
                  <span className="min-w-0">
                    <strong className="block text-sm text-[var(--text-main)]">Pedido #{p.numero} · {p.loja}</strong>
                    <span className="block text-xs text-[var(--text-muted)]">{fmtDia(p.criadoEm)} · {STATUS_PEDIDO[p.status] || p.status}</span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums text-[var(--text-main)]">{fmtBRL(p.total)}</span>
                </a>
              ))}
            </Secao>

            <Secao icone={MapPin} titulo="Meus lugares" vazio="As lojas e agendas onde você é cliente aparecem aqui.">
              {dados.lugares.length > 0 && dados.lugares.map((l) => (
                <div key={l.nome} className={`${cartao} flex items-center gap-3`}>
                  {l.logo ? <img src={l.logo} alt="" className="w-9 h-9 rounded-full object-cover" /> : <span className="w-9 h-9 rounded-full bg-[var(--bg-subtle)]" />}
                  <strong className="flex-1 min-w-0 truncate text-sm text-[var(--text-main)]">{l.nome}</strong>
                  {l.loja && <a href={l.loja} className="text-xs font-semibold text-[var(--primary)] min-h-11 inline-flex items-center px-1">Loja</a>}
                  {l.agenda && <a href={l.agenda} className="text-xs font-semibold text-[var(--primary)] min-h-11 inline-flex items-center px-1">Agendar</a>}
                </div>
              ))}
            </Secao>

            <Secao icone={User} titulo="Meus dados">
              {!editando ? (
                <div className={cartao}>
                  <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-sm">
                    <dt className="text-[var(--text-muted)]">Nome</dt><dd className="text-[var(--text-main)]">{conta?.nome || '—'}</dd>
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
          </>
        )}
      </div>
    </div>
  );
}
