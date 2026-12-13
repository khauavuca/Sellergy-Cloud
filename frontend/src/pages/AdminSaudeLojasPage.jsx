// /admin/saude-lojas       — uma linha por loja, da que mais precisa de ajuda pra melhor.
// /admin/saude-lojas/:id   — uma loja: telas mais usadas, botões mais clicados,
//                            o fluxo entre telas, onde dá erro e o dia a dia.
// Dados em backend/src/admin/saudeLojas.js (tabela uso_diario).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarCheck, CheckCircle2, CircleSlash, Clock, HeartPulse, MousePointerClick, MonitorSmartphone, RefreshCw, XCircle } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import api from '../services/api';
import { Badge, Button, SearchBar, Pagina, FaixaNumeros, Numero, ColunasPagina, Painel, AbasPilula } from '../components/ui';
import { NOME_PLANO, STATUS_ASSINATURA } from '../components/conta/rotulosAssinatura';
import { Carregando, ErroCarregar, SemPermissao } from '../components/suporte/EstadosAdmin';
import { erroDaApi, usePapelAdmin, dataHora } from '../components/suporte/papelAdmin';
import { nomeDaTela, explicarChamada } from '../utils/nomesDeTela';

const PERIODOS = [{ valor: 7, rotulo: '7 dias' }, { valor: 30, rotulo: '30 dias' }, { valor: 90, rotulo: '90 dias' }];
const SAUDE = {
  boa: { rotulo: 'Saudável', variante: 'success', icone: CheckCircle2 },
  atencao: { rotulo: 'Atenção', variante: 'warning', icone: AlertTriangle },
  critica: { rotulo: 'Crítica', variante: 'danger', icone: XCircle },
  'sem-dados': { rotulo: 'Sem uso', variante: 'neutral', icone: CircleSlash },
};
const FILTROS = [{ valor: 'todas', rotulo: 'Todas' }, { valor: 'critica', rotulo: 'Críticas' }, { valor: 'atencao', rotulo: 'Atenção' }, { valor: 'boa', rotulo: 'Saudáveis' }, { valor: 'sem-dados', rotulo: 'Sem uso' }];

function SeloSaude({ nivel }) {
  const s = SAUDE[nivel] || SAUDE['sem-dados'];
  const Icone = s.icone;
  return <Badge variant={s.variante} size="sm"><Icone size={12} aria-hidden="true" className="mr-1 inline" />{s.rotulo}</Badge>;
}

function haQuanto(dias, quando) {
  if (dias === null || dias === undefined) return 'Nunca usou';
  if (dias === 0) return quando ? `Hoje, ${new Date(quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'Hoje';
  return dias === 1 ? 'Ontem' : `Há ${dias} dias`;
}

function tempo(minutos) {
  if (!minutos) return '—';
  return minutos < 60 ? `${minutos} min` : `${Math.floor(minutos / 60)} h ${String(minutos % 60).padStart(2, '0')}`;
}

function Cabecalho({ titulo, sub, periodo, setPeriodo, carregando, carregar, voltar }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {voltar && <Link to="/admin/saude-lojas" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-main)] mb-2"><ArrowLeft size={14} aria-hidden="true" />Todas as lojas</Link>}
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-main)] truncate">{titulo}</h1>
        <p className="text-sm text-[var(--text-muted)] mt-1">{sub}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <AbasPilula abas={PERIODOS} valor={periodo} onChange={setPeriodo} rotulo="Período" />
        <Button variant="secondary" className="min-h-11" icon={RefreshCw} loading={carregando} onClick={carregar}>Atualizar</Button>
      </div>
    </div>
  );
}

// ---------- Lista ----------
function Lista() {
  const navegar = useNavigate();
  const [periodo, setPeriodo] = useState(30);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('todas');

  const carregar = useCallback(() => {
    return api.get('/admin/relatorios/lojas', { params: { dias: periodo } })
      .then((r) => { setDados(r.data); setErro(null); })
      .catch((e) => setErro(erroDaApi(e, 'Não foi possível medir a saúde das lojas.')))
      .finally(() => setCarregando(false));
  }, [periodo]);
  useEffect(() => { carregar(); }, [carregar]);
  const recarregar = () => { setCarregando(true); carregar(); };
  const trocarPeriodo = (v) => { if (v !== periodo) { setCarregando(true); setPeriodo(v); } };

  const lojas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (dados?.lojas || []).filter((l) => (filtro === 'todas' || l.saude.nivel === filtro) && (!termo || l.nome.toLowerCase().includes(termo)));
  }, [dados, busca, filtro]);
  const r = dados?.resumo;

  return (
    <Pagina>
      <Cabecalho titulo="Saúde das lojas" sub="Como cada cliente está usando o sistema: onde clica, o que mais abre e onde dá erro." periodo={periodo} setPeriodo={trocarPeriodo} carregando={carregando} carregar={recarregar} />
      {erro && <ErroCarregar texto={erro} onTentar={recarregar} />}

      <FaixaNumeros min={160}>
        <Numero icone={HeartPulse} rotulo="Lojas" carregando={!r} valor={r ? String(r.lojas) : ''} detalhe={r ? `${r.semDados} sem uso no período` : ''} />
        <Numero icone={CheckCircle2} rotulo="Saudáveis" carregando={!r} valor={r ? String(r.boas) : ''} tom="sucesso" />
        <Numero icone={AlertTriangle} rotulo="Pedem atenção" carregando={!r} valor={r ? String(r.atencao) : ''} tom={r?.atencao ? 'alerta' : 'neutro'} />
        <Numero icone={XCircle} rotulo="Críticas" carregando={!r} valor={r ? String(r.criticas) : ''} tom={r?.criticas ? 'perigo' : 'neutro'} />
        <Numero icone={AlertTriangle} rotulo="Erros no período" carregando={!r} valor={r ? r.erros.toLocaleString('pt-BR') : ''} detalhe="de tela e ao salvar ou carregar" />
      </FaixaNumeros>

      <Painel titulo="Loja por loja" subtitulo="As que mais precisam de ajuda aparecem primeiro. Clique para ver os detalhes." semPadding>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-[var(--border-main)]">
          <AbasPilula abas={FILTROS} valor={filtro} onChange={setFiltro} rotulo="Saúde" />
          <div className="w-full sm:w-64"><SearchBar value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar loja" /></div>
        </div>
        {!dados ? <div className="p-5"><Carregando linhas={5} /></div> : lojas.length === 0 ? (
          <p className="m-0 px-5 py-10 text-center text-sm text-[var(--text-muted)]">Nenhuma loja com esse filtro.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-[13px]">
              <thead>
                <tr className="text-left text-xs text-[var(--text-muted)] border-b border-[var(--border-main)]">
                  <th className="font-medium px-5 py-2.5">Loja</th>
                  <th className="font-medium px-3 py-2.5">Saúde</th>
                  <th className="font-medium px-3 py-2.5 text-right">Telas abertas</th>
                  <th className="font-medium px-3 py-2.5 text-right">Erros</th>
                  <th className="font-medium px-3 py-2.5 text-right">Dias de uso</th>
                  <th className="font-medium px-3 py-2.5 text-right">Tempo no sistema</th>
                  <th className="font-medium px-5 py-2.5">Último uso</th>
                </tr>
              </thead>
              <tbody>
                {lojas.map((l) => (
                  <tr key={l.id} tabIndex={0} role="link" aria-label={`Abrir ${l.nome}`}
                    onClick={() => navegar(`/admin/saude-lojas/${l.id}?dias=${periodo}`)}
                    onKeyDown={(e) => { if (e.key === 'Enter') navegar(`/admin/saude-lojas/${l.id}?dias=${periodo}`); }}
                    className="border-b border-[var(--border-main)] last:border-b-0 cursor-pointer hover:bg-[var(--bg-subtle)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--primary)]">
                    <td className="px-5 py-3 max-w-[260px]">
                      <span className="block font-medium text-[var(--text-main)] truncate">{l.nome}</span>
                      <span className="block text-xs text-[var(--text-muted)]">{NOME_PLANO[l.plano] || l.plano} · {l.cortesia ? 'Cortesia' : STATUS_ASSINATURA[l.status]?.rotulo || l.status}</span>
                    </td>
                    <td className="px-3 py-3 max-w-[280px]"><SeloSaude nivel={l.saude.nivel} /><span className="block mt-1 text-xs text-[var(--text-secondary)]">{l.saude.motivo}</span></td>
                    <td className="px-3 py-3 text-right tabular-nums text-[var(--text-main)]">{l.visitas.toLocaleString('pt-BR')}</td>
                    <td className="px-3 py-3 text-right tabular-nums"><span className={l.errosTela + l.errosApi ? 'text-[var(--danger-text)] font-semibold' : 'text-[var(--text-muted)]'}>{(l.errosTela + l.errosApi).toLocaleString('pt-BR')}</span></td>
                    <td className="px-3 py-3 text-right tabular-nums text-[var(--text-secondary)]">{l.diasAtivos} de {dados.periodo}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-[var(--text-secondary)]">{tempo(l.minutos)}</td>
                    <td className="px-5 py-3 text-[var(--text-secondary)] whitespace-nowrap">{haQuanto(l.diasSemUso, l.ultimoUso)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Painel>
      <p className="m-0 text-xs text-[var(--text-muted)]">
        O sistema conta telas abertas, botões clicados e erros. Não guarda o que foi digitado, nomes de clientes nem valores. A contagem começou quando esta tela foi publicada.
      </p>
    </Pagina>
  );
}

// ---------- Fluxograma ----------
const ALTURA_NO = 46;

function NoTela({ nome, detalhe, forte }) {
  return (
    <div className={`min-h-[38px] min-w-0 flex gap-x-2 px-3 py-1 rounded-lg border text-[13px] ${forte ? 'flex-col justify-center sm:flex-row sm:items-center sm:justify-between' : 'items-center justify-between'} ${forte ? 'border-[var(--text-main)] bg-[var(--text-main)] text-[var(--bg-card)]' : 'border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-main)]'}`}>
      <span className="font-medium truncate">{nome}</span>
      {detalhe && <span className={`tabular-nums text-xs whitespace-nowrap ${forte ? 'opacity-80' : 'text-[var(--text-muted)]'}`}>{detalhe}</span>}
    </div>
  );
}

// Uma origem à esquerda, os destinos à direita, ligados por curvas cuja
// espessura acompanha quantas vezes aquele caminho foi feito.
function RamoDoFluxo({ origem }) {
  const altura = origem.para.length * ALTURA_NO;
  const meio = altura / 2;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_56px_minmax(0,1.2fr)] items-center" role="listitem"
      aria-label={`De ${nomeDaTela(origem.de)}: ${origem.para.map((p) => `${p.pct}% para ${nomeDaTela(p.tela)}`).join(', ')}`}>
      <NoTela forte nome={nomeDaTela(origem.de)} detalhe={`${origem.total} ${origem.total === 1 ? 'saída' : 'saídas'}`} />
      <svg width="56" height={altura} viewBox={`0 0 56 ${altura}`} aria-hidden="true" className="block">
        {origem.para.map((p, i) => {
          const y = i * ALTURA_NO + ALTURA_NO / 2;
          return <path key={p.tela} d={`M0 ${meio} C 28 ${meio}, 28 ${y}, 56 ${y}`} fill="none" stroke="var(--primary)" strokeOpacity={0.25 + (p.pct / 100) * 0.6} strokeWidth={Math.max(1.5, (p.pct / 100) * 10)} strokeLinecap="round" />;
        })}
      </svg>
      <div className="flex flex-col">
        {origem.para.map((p) => (
          <div key={p.tela} style={{ height: ALTURA_NO }} className="flex items-center"><div className="w-full"><NoTela nome={nomeDaTela(p.tela)} detalhe={`${p.pct}%`} /></div></div>
        ))}
      </div>
    </div>
  );
}

// Caminho mais comum: começa na tela com mais saídas e segue sempre o destino mais provável.
function caminhoPrincipal(fluxo) {
  if (!fluxo.length) return [];
  const porOrigem = new Map(fluxo.map((o) => [o.de, o]));
  const caminho = [fluxo[0].de];
  while (caminho.length < 5) {
    const prox = porOrigem.get(caminho[caminho.length - 1])?.para.find((p) => !caminho.includes(p.tela));
    if (!prox) break;
    caminho.push(prox.tela);
  }
  return caminho.length > 1 ? caminho : [];
}

function Fluxograma({ fluxo }) {
  if (!fluxo.length) return <p className="m-0 py-8 text-center text-sm text-[var(--text-muted)]">Ainda não há trocas de tela registradas neste período.</p>;
  const caminho = caminhoPrincipal(fluxo);
  return (
    <div className="flex flex-col gap-5">
      {caminho.length > 0 && (
        <div className="rounded-xl bg-[var(--bg-subtle)] px-4 py-3">
          <p className="m-0 text-xs text-[var(--text-muted)]">Caminho mais comum</p>
          <ol className="m-0 mt-2 p-0 list-none flex flex-wrap items-center gap-x-2 gap-y-2">
            {caminho.map((t, i) => (
              <li key={t} className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-main)]">
                {i > 0 && <ArrowRight size={14} aria-hidden="true" className="text-[var(--text-muted)]" />}
                <span className="px-2.5 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--border-main)]">{nomeDaTela(t)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div role="list" className="flex flex-col gap-4">
        {fluxo.map((o) => <RamoDoFluxo key={o.de} origem={o} />)}
      </div>
      <p className="m-0 text-xs text-[var(--text-muted)]">À esquerda, a tela de onde a pessoa saiu; à direita, para onde foi. Quanto mais grossa a linha, mais vezes aquele caminho foi feito.</p>
    </div>
  );
}

// ---------- Detalhe ----------
function BarraLista({ itens, vazio }) {
  if (!itens.length) return <p className="m-0 text-sm text-[var(--text-muted)]">{vazio}</p>;
  const maior = Math.max(...itens.map((i) => i.valor), 1);
  return (
    <ul className="m-0 p-0 list-none flex flex-col gap-3">
      {itens.map((i) => (
        <li key={i.chave}>
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate"><span className="font-medium text-[var(--text-main)]">{i.nome}</span>{i.sub && <span className="text-[var(--text-muted)]"> · {i.sub}</span>}</span>
            <span className="tabular-nums text-[var(--text-secondary)] whitespace-nowrap">{i.direita}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden" aria-hidden="true">
            <div className={`h-full rounded-full ${i.perigo ? 'bg-[var(--danger)]' : 'bg-[var(--primary)]'}`} style={{ width: `${Math.max(3, (i.valor / maior) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function DicaDia({ active, payload, unidade }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs shadow-sm">
      <p className="m-0 font-semibold text-[var(--text-main)]">{new Date(`${p.dia}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}</p>
      <p className="m-0 text-[var(--text-secondary)] tabular-nums">{payload[0].value} {unidade}</p>
    </div>
  );
}

function GraficoDia({ dados, campo, cor, unidade, altura }) {
  const eixo = { fontSize: 11, fill: 'var(--text-muted)' };
  return (
    <div role="img" aria-label={`${unidade} por dia: total ${dados.reduce((t, d) => t + d[campo], 0)}`}>
      <ResponsiveContainer width="100%" height={altura}>
        <BarChart data={dados} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-main)" />
          <XAxis dataKey="dia" tick={eixo} axisLine={false} tickLine={false} minTickGap={28} tickFormatter={(d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`} />
          <YAxis tick={eixo} axisLine={false} tickLine={false} width={34} allowDecimals={false} />
          <Tooltip content={<DicaDia unidade={unidade} />} cursor={{ fill: 'var(--bg-subtle)' }} />
          <Bar isAnimationActive={false} dataKey={campo} fill={cor} radius={[3, 3, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function Detalhe({ id }) {
  const inicial = Number(new URLSearchParams(window.location.search).get('dias'));
  const [periodo, setPeriodo] = useState([7, 30, 90].includes(inicial) ? inicial : 30);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(() => {
    return api.get(`/admin/relatorios/lojas/${id}`, { params: { dias: periodo } })
      .then((r) => { setDados(r.data); setErro(null); })
      .catch((e) => setErro(erroDaApi(e, 'Não foi possível carregar esta loja.')))
      .finally(() => setCarregando(false));
  }, [id, periodo]);
  useEffect(() => { carregar(); }, [carregar]);
  const recarregar = () => { setCarregando(true); carregar(); };
  const trocarPeriodo = (v) => { if (v !== periodo) { setCarregando(true); setPeriodo(v); } };

  const t = dados?.totais;
  const semUso = dados && t.visitas === 0;
  const erros = t ? t.errosTela + t.errosApi : 0;

  return (
    <Pagina>
      <Cabecalho voltar titulo={dados?.loja.nome || 'Loja'}
        sub={dados ? `${NOME_PLANO[dados.loja.plano] || dados.loja.plano} · ${dados.loja.cortesia ? 'Cortesia' : STATUS_ASSINATURA[dados.loja.status]?.rotulo || dados.loja.status} · cliente desde ${new Date(dados.loja.criadoEm).toLocaleDateString('pt-BR')}` : 'Carregando…'}
        periodo={periodo} setPeriodo={trocarPeriodo} carregando={carregando} carregar={recarregar} />
      {erro && <ErroCarregar texto={erro} onTentar={recarregar} />}
      {!dados && !erro && <Carregando linhas={6} />}

      {dados && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)]">
            <SeloSaude nivel={dados.saude.nivel} />
            <p className="m-0 text-sm text-[var(--text-main)]">{dados.saude.motivo}</p>
            <Link to={`/admin/assinaturas?cliente=${dados.loja.id}`} className="ml-auto text-[13px] font-semibold text-[var(--primary)] hover:underline">Abrir a assinatura</Link>
          </div>

          <FaixaNumeros min={160}>
            <Numero icone={MonitorSmartphone} rotulo="Telas abertas" valor={t.visitas.toLocaleString('pt-BR')} detalhe={`${t.diasAtivos} de ${dados.periodo} dias com uso`} />
            <Numero icone={MousePointerClick} rotulo="Cliques em botões" valor={t.cliques.toLocaleString('pt-BR')} />
            <Numero icone={Clock} rotulo="Tempo no sistema" valor={tempo(t.minutos)} detalhe="com a aba aberta e visível" />
            <Numero icone={AlertTriangle} rotulo="Erros" valor={erros.toLocaleString('pt-BR')} tom={erros ? 'perigo' : 'neutro'} detalhe={`${t.errosTela} de tela · ${t.errosApi} ao salvar ou carregar`} />
            <Numero icone={CalendarCheck} rotulo="Último uso" valor={haQuanto(t.diasSemUso, t.ultimoUso)} detalhe={t.ultimoUso ? dataHora(t.ultimoUso) : ''} />
          </FaixaNumeros>

          {semUso ? (
            <Painel titulo="Sem uso neste período">
              <p className="m-0 text-sm text-[var(--text-secondary)]">Ninguém desta loja abriu o sistema nos últimos {dados.periodo} dias, ou a loja ainda não entrou depois que a contagem começou. Vale um contato para entender o que travou.</p>
            </Painel>
          ) : (
            <ColunasPagina
              esticar={false}
              larguraLateral={360}
              lateral={(
                <>
                  <Painel titulo="Telas mais usadas" subtitulo="Quantas vezes abriu e quanto tempo ficou">
                    <BarraLista vazio="Nenhuma tela aberta." itens={dados.telas.map((x) => ({ chave: x.tela, nome: nomeDaTela(x.tela), valor: x.visitas, direita: `${x.visitas} · ${tempo(x.minutos)}`, sub: `${x.pct}%` }))} />
                  </Painel>
                  <Painel titulo="Botões mais clicados" subtitulo="O que a pessoa mais aciona">
                    <BarraLista vazio="Nenhum clique registrado." itens={dados.cliques.map((x) => ({ chave: `${x.tela}|${x.botao}`, nome: x.botao, sub: nomeDaTela(x.tela), valor: x.quantidade, direita: String(x.quantidade) }))} />
                  </Painel>
                </>
              )}
            >
              <Painel titulo="Uso dia a dia" subtitulo="Telas abertas por dia e, embaixo, os erros dos mesmos dias">
                <GraficoDia dados={dados.porDia} campo="visitas" cor="var(--primary)" unidade="telas abertas" altura={170} />
                <p className="m-0 mt-3 mb-1 text-xs text-[var(--text-muted)]">Erros por dia</p>
                <GraficoDia dados={dados.porDia} campo="erros" cor="var(--danger)" unidade="erros" altura={90} />
              </Painel>

              <Painel titulo="Fluxo entre as telas" subtitulo="Por onde a pessoa anda dentro do sistema">
                <Fluxograma fluxo={dados.fluxo} />
              </Painel>

              <Painel titulo="Onde tem mais dificuldade" subtitulo="Telas em que mais deu erro, comparado com quantas vezes foram abertas">
                <BarraLista vazio="Nenhuma tela deu erro neste período. Bom sinal." itens={dados.dificuldade.map((x) => ({ chave: x.tela, nome: nomeDaTela(x.tela), valor: x.erros, perigo: true, direita: `${x.erros} ${x.erros === 1 ? 'erro' : 'erros'} em ${x.visitas} ${x.visitas === 1 ? 'abertura' : 'aberturas'}` }))} />
              </Painel>

              {(dados.errosApi.length > 0 || dados.errosTela.length > 0) && (
                <Painel titulo="Os erros, um a um" subtitulo="O que a pessoa tentou fazer e o que aconteceu" semPadding>
                  <ul className="m-0 p-0 list-none">
                    {dados.errosTela.map((e) => (
                      <li key={`t|${e.tela}|${e.mensagem}`} className="px-5 py-3 border-b border-[var(--border-main)] last:border-b-0 text-[13px]">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <span className="font-medium text-[var(--text-main)]">{nomeDaTela(e.tela)} <Badge variant="danger" size="sm">Erro de tela</Badge></span>
                          <span className="tabular-nums text-[var(--text-secondary)] whitespace-nowrap">{e.quantidade}× · último {dataHora(e.ultimoEm)}</span>
                        </div>
                        <p className="m-0 mt-1 text-[var(--text-secondary)] break-words">{e.mensagem}</p>
                      </li>
                    ))}
                    {dados.errosApi.map((e) => {
                      const x = explicarChamada(e.chamada);
                      return (
                        <li key={`a|${e.tela}|${e.chamada}`} className="px-5 py-3 border-b border-[var(--border-main)] last:border-b-0 text-[13px]">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <span className="font-medium text-[var(--text-main)]">{nomeDaTela(e.tela)} <Badge variant={x.falhaNossa ? 'danger' : 'warning'} size="sm">{x.falhaNossa ? 'Falha do sistema' : 'Ação recusada'}</Badge></span>
                            <span className="tabular-nums text-[var(--text-secondary)] whitespace-nowrap">{e.quantidade}× · último {dataHora(e.ultimoEm)}</span>
                          </div>
                          <p className="m-0 mt-1 text-[var(--text-secondary)]">{x.oQue}: {x.motivo}. <span className="text-[var(--text-muted)]">({e.chamada})</span></p>
                        </li>
                      );
                    })}
                  </ul>
                </Painel>
              )}
            </ColunasPagina>
          )}
        </>
      )}
    </Pagina>
  );
}

export default function AdminSaudeLojasPage() {
  const { pode } = usePapelAdmin();
  const { id } = useParams();
  if (!pode('saude.ver')) return <SemPermissao />;
  return id ? <Detalhe key={id} id={id} /> : <Lista />;
}
