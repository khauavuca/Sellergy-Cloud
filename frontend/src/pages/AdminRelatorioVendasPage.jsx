// /admin/relatorio-vendas — como anda a venda dos planos: receita
// recorrente, quem entrou e quem saiu, recebido mês a mês e a carteira
// cliente a cliente. Dados em backend/src/admin/relatorioVendas.js.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Repeat, TrendingUp, UserMinus, Users, Wallet, AlertTriangle, Receipt } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import api from '../services/api';
import { Badge, BotaoExportar, Button, SearchBar, Pagina, FaixaNumeros, Numero, ColunasPagina, Painel, AbasPilula } from '../components/ui';
import { brl, dataCurta, CICLO, STATUS_ASSINATURA } from '../components/conta/rotulosAssinatura';
import { Carregando, ErroCarregar, SemPermissao } from '../components/suporte/EstadosAdmin';
import { erroDaApi, usePapelAdmin } from '../components/suporte/papelAdmin';

const POR_PAGINA = 12;
const FILTROS = [
  { valor: 'TODOS', rotulo: 'Todos' },
  { valor: 'PAGANTES', rotulo: 'Pagantes' },
  { valor: 'TRIAL', rotulo: 'Em teste' },
  { valor: 'ATRASADA', rotulo: 'Atrasados' },
  { valor: 'CANCELADA', rotulo: 'Cancelados' },
];

function Dica({ active, payload, linhas }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs shadow-sm">
      <p className="m-0 font-semibold text-[var(--text-main)]">{p.rotulo}</p>
      {linhas(p).map((l) => <p key={l} className="m-0 text-[var(--text-secondary)] tabular-nums">{l}</p>)}
    </div>
  );
}

const eixo = { fontSize: 12, fill: 'var(--text-muted)' };

// Barras horizontais de participação (plano, ciclo, segmento).
function Fatias({ itens, vazio }) {
  if (!itens?.length) return <p className="m-0 text-sm text-[var(--text-muted)]">{vazio}</p>;
  const maior = Math.max(...itens.map((i) => i.mrr), 1);
  return (
    <ul className="m-0 p-0 list-none flex flex-col gap-3">
      {itens.map((i) => (
        <li key={i.chave}>
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="font-medium text-[var(--text-main)] truncate">{i.nome}</span>
            <span className="tabular-nums text-[var(--text-secondary)] whitespace-nowrap">{brl(i.mrr)} · {i.clientes} {i.clientes === 1 ? 'cliente' : 'clientes'}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden" aria-hidden="true">
            <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${Math.max(3, (i.mrr / maior) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Funil({ funil }) {
  const etapas = [
    { rotulo: 'Cadastraram', valor: funil.cadastros },
    { rotulo: 'Ainda em teste', valor: funil.emTeste },
    { rotulo: 'Pagaram', valor: funil.pagaram },
    { rotulo: 'Desistiram', valor: funil.desistiram },
  ];
  const maior = Math.max(funil.cadastros, 1);
  return (
    <div className="flex flex-col gap-2.5">
      {etapas.map((e) => (
        <div key={e.rotulo} className="grid grid-cols-[110px_1fr_32px] items-center gap-2 text-[13px]">
          <span className="text-[var(--text-secondary)]">{e.rotulo}</span>
          <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden" aria-hidden="true">
            <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${(e.valor / maior) * 100}%` }} />
          </div>
          <span className="text-right font-semibold tabular-nums text-[var(--text-main)]">{e.valor}</span>
        </div>
      ))}
      <p className="m-0 mt-1 text-xs text-[var(--text-muted)]">De cada 100 cadastros dos últimos 90 dias, {funil.conversaoPct} viraram pagantes.</p>
    </div>
  );
}

export default function AdminRelatorioVendasPage() {
  const { pode } = usePapelAdmin();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('TODOS');
  const [mostrar, setMostrar] = useState(POR_PAGINA);

  const carregar = useCallback(() => {
    return api.get('/admin/relatorios/vendas')
      .then((r) => { setDados(r.data); setErro(null); })
      .catch((e) => setErro(erroDaApi(e, 'Não foi possível montar o relatório de vendas.')))
      .finally(() => setCarregando(false));
  }, []);
  useEffect(() => { carregar(); }, [carregar]);
  const recarregar = () => { setCarregando(true); carregar(); };

  const carteira = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (dados?.clientes || []).filter((c) => {
      if (termo && !c.nome.toLowerCase().includes(termo)) return false;
      if (filtro === 'PAGANTES') return c.status === 'ATIVA' || c.status === 'ATRASADA';
      return filtro === 'TODOS' || c.status === filtro;
    });
  }, [dados, busca, filtro]);

  if (!pode('painel.ver')) return <SemPermissao />;

  const k = dados?.kpis;
  const porMes = dados?.porMes || [];
  const temRecebido = porMes.some((m) => m.recebido > 0);
  const temMovimento = porMes.some((m) => m.novosPagantes > 0 || m.cancelamentos > 0);
  const variacao = k && k.recebidoMesAnterior > 0 ? Math.round(((k.recebidoNoMes - k.recebidoMesAnterior) / k.recebidoMesAnterior) * 100) : null;

  const exportar = () => ({
    nome: 'relatorio-de-vendas-sellergy',
    titulo: 'Relatório de vendas · Sellergy Cloud',
    periodo: `Gerado em ${new Date(dados.geradoEm).toLocaleString('pt-BR')}`,
    secoes: [
      { titulo: 'Resumo', colunas: [{ chave: 'item', label: 'Indicador' }, { chave: 'valor', label: 'Valor' }], linhas: [
        { item: 'Receita recorrente por mês (MRR)', valor: brl(k.mrr) },
        { item: 'Receita recorrente por ano (ARR)', valor: brl(k.arr) },
        { item: 'Clientes pagantes', valor: k.pagantes },
        { item: 'Ticket médio', valor: brl(k.ticketMedio) },
        { item: 'Recebido no mês', valor: brl(k.recebidoNoMes) },
        { item: 'Cancelamentos no mês', valor: `${k.canceladosNoMes} (${k.churnPct}%)` },
        { item: 'Vencido', valor: brl(k.vencido) },
        { item: 'Recebido desde o início', valor: brl(k.recebidoTotal) },
      ] },
      { titulo: 'Mês a mês', colunas: [{ chave: 'rotulo', label: 'Mês' }, { chave: 'recebido', label: 'Recebido (R$)' }, { chave: 'cadastros', label: 'Cadastros' }, { chave: 'novosPagantes', label: 'Novos pagantes' }, { chave: 'cancelamentos', label: 'Cancelamentos' }], linhas: porMes },
      { titulo: 'Carteira de clientes', colunas: [
        { chave: 'nome', label: 'Cliente' }, { chave: 'plano', label: 'Plano' },
        { chave: 'ciclo', label: 'Ciclo', valor: (c) => CICLO[c.ciclo] || c.ciclo },
        { chave: 'status', label: 'Situação', valor: (c) => STATUS_ASSINATURA[c.status]?.rotulo || c.status },
        { chave: 'mrr', label: 'Por mês (R$)' },
        { chave: 'desde', label: 'Cliente desde', valor: (c) => dataCurta(c.desde) },
        { chave: 'ultimoPagamento', label: 'Último pagamento', valor: (c) => (c.ultimoPagamento ? dataCurta(c.ultimoPagamento) : '') },
        { chave: 'faturasPagas', label: 'Faturas pagas' }, { chave: 'totalPago', label: 'Total pago (R$)' }, { chave: 'vencido', label: 'Vencido (R$)' },
      ], linhas: dados.clientes },
    ],
  });

  return (
    <Pagina>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-main)]">Relatório de vendas</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Receita recorrente dos planos, quem entrou, quem saiu e a carteira cliente a cliente.
            {dados?.cortesias ? ` ${dados.cortesias} ${dados.cortesias === 1 ? 'conta de cortesia fica' : 'contas de cortesia ficam'} de fora.` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <BotaoExportar montarDados={exportar} desabilitado={!dados} />
          <Button variant="secondary" className="min-h-11" icon={RefreshCw} loading={carregando} onClick={recarregar}>Atualizar</Button>
        </div>
      </div>

      {erro && <ErroCarregar texto={erro} onTentar={recarregar} />}

      <FaixaNumeros min={190}>
        <Numero destaque icone={Repeat} rotulo="Receita recorrente" carregando={!k} valor={k ? brl(k.mrr) : ''} detalhe={k ? `por mês · ${brl(k.arr)} por ano` : ''} />
        <Numero icone={Users} rotulo="Pagantes" carregando={!k} valor={k ? String(k.pagantes) : ''} detalhe={k ? `${k.emTeste} em teste` : ''} />
        <Numero icone={Receipt} rotulo="Ticket médio" carregando={!k} valor={k ? brl(k.ticketMedio) : ''} detalhe="por cliente, por mês" />
        <Numero icone={Wallet} rotulo="Recebido no mês" carregando={!k} valor={k ? brl(k.recebidoNoMes) : ''}
          detalhe={variacao === null ? (k ? `${brl(k.recebidoMesAnterior)} no mês passado` : '') : `${variacao >= 0 ? '+' : ''}${variacao}% vs. mês passado`}
          tomDetalhe={variacao === null ? 'neutro' : variacao >= 0 ? 'sucesso' : 'perigo'} />
        <Numero icone={TrendingUp} rotulo="Novos pagantes" carregando={!k} valor={k ? String(k.novosPagantesNoMes) : ''} detalhe={k ? `neste mês · ${k.aguardandoPagamento} aguardando` : ''} />
        <Numero icone={UserMinus} rotulo="Cancelamentos" carregando={!k} valor={k ? String(k.canceladosNoMes) : ''} tom={k?.canceladosNoMes ? 'perigo' : 'neutro'} detalhe={k ? `neste mês · ${k.churnPct}% da carteira` : ''} />
        <Numero icone={AlertTriangle} rotulo="Vencido" carregando={!k} valor={k ? brl(k.vencido) : ''} tom={k?.vencido ? 'alerta' : 'neutro'} detalhe={k ? `${k.faturasVencidas} ${k.faturasVencidas === 1 ? 'fatura' : 'faturas'} em atraso` : ''} />
      </FaixaNumeros>

      <ColunasPagina
        esticar={false}
        lateral={dados && (
          <>
            <Painel titulo="Receita por plano" subtitulo="Quanto cada plano rende por mês"><Fatias itens={dados.porPlano} vazio="Nenhum cliente pagante ainda." /></Painel>
            <Painel titulo="Mensal ou anual"><Fatias itens={dados.porCiclo} vazio="Nenhum cliente pagante ainda." /></Painel>
            <Painel titulo="Por segmento"><Fatias itens={dados.porSegmento} vazio="Nenhum cliente pagante ainda." /></Painel>
            <Painel titulo="Funil do teste" subtitulo="Cadastros dos últimos 90 dias"><Funil funil={dados.funil} /></Painel>
          </>
        )}
      >
        <Painel titulo="Recebido por mês" subtitulo="Mensalidades pagas nos últimos 12 meses">
          {!dados ? <Carregando linhas={4} /> : !temRecebido ? (
            <p className="m-0 py-10 text-center text-sm text-[var(--text-muted)]">Nenhuma mensalidade paga nos últimos 12 meses.</p>
          ) : (
            <div role="img" aria-label={`Recebido por mês: ${porMes.map((m) => `${m.rotulo} ${brl(m.recebido)}`).join(', ')}`}>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={porMes} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-main)" />
                  <XAxis dataKey="rotulo" tick={eixo} axisLine={false} tickLine={false} />
                  <YAxis tick={eixo} axisLine={false} tickLine={false} width={72} tickFormatter={(v) => `R$ ${Number(v).toLocaleString('pt-BR')}`} />
                  <Tooltip content={<Dica linhas={(p) => [brl(p.recebido)]} />} cursor={{ fill: 'var(--bg-subtle)' }} />
                  <Bar isAnimationActive={false} dataKey="recebido" name="Recebido" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Painel>

        <Painel
          titulo="Quem entrou e quem saiu"
          subtitulo="Clientes que pagaram pela primeira vez e cancelamentos, mês a mês"
          acoes={(
            <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[var(--primary)]" aria-hidden="true" />Novos pagantes</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[var(--text-muted)]" aria-hidden="true" />Cancelamentos</span>
            </div>
          )}
        >
          {!dados ? <Carregando linhas={4} /> : !temMovimento ? (
            <p className="m-0 py-10 text-center text-sm text-[var(--text-muted)]">Ainda não houve primeira mensalidade paga nem cancelamento.</p>
          ) : (
            <div role="img" aria-label={`Novos pagantes e cancelamentos por mês: ${porMes.map((m) => `${m.rotulo} ${m.novosPagantes} e ${m.cancelamentos}`).join(', ')}`}>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={porMes} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-main)" />
                  <XAxis dataKey="rotulo" tick={eixo} axisLine={false} tickLine={false} />
                  <YAxis tick={eixo} axisLine={false} tickLine={false} width={32} allowDecimals={false} />
                  <Tooltip content={<Dica linhas={(p) => [`${p.novosPagantes} novos pagantes`, `${p.cancelamentos} cancelamentos`, `${p.cadastros} cadastros`]} />} cursor={{ fill: 'var(--bg-subtle)' }} />
                  <Bar isAnimationActive={false} dataKey="novosPagantes" name="Novos pagantes" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={18} />
                  <Bar isAnimationActive={false} dataKey="cancelamentos" name="Cancelamentos" fill="var(--text-muted)" radius={[4, 4, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Painel>

        <Painel
          titulo="Carteira de clientes"
          subtitulo={dados ? `${carteira.length} de ${dados.clientes.length} ${dados.clientes.length === 1 ? 'cliente' : 'clientes'}` : undefined}
          semPadding
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-[var(--border-main)]">
            <AbasPilula abas={FILTROS} valor={filtro} onChange={(v) => { setFiltro(v); setMostrar(POR_PAGINA); }} rotulo="Situação" />
            <div className="w-full sm:w-64"><SearchBar value={busca} onChange={(e) => { setBusca(e.target.value); setMostrar(POR_PAGINA); }} placeholder="Buscar cliente" /></div>
          </div>
          {!dados ? <div className="p-5"><Carregando linhas={5} /></div> : carteira.length === 0 ? (
            <p className="m-0 px-5 py-10 text-center text-sm text-[var(--text-muted)]">
              {dados.clientes.length === 0 ? 'Nenhum cliente cadastrado ainda. Quando alguém criar a conta, aparece aqui.' : 'Nenhum cliente com esse filtro.'}
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] text-[13px]">
                  <thead>
                    <tr className="text-left text-xs text-[var(--text-muted)] border-b border-[var(--border-main)]">
                      <th className="font-medium px-5 py-2.5">Cliente</th>
                      <th className="font-medium px-3 py-2.5">Plano</th>
                      <th className="font-medium px-3 py-2.5">Situação</th>
                      <th className="font-medium px-3 py-2.5 text-right">Por mês</th>
                      <th className="font-medium px-3 py-2.5">Último pagamento</th>
                      <th className="font-medium px-3 py-2.5 text-right">Total pago</th>
                      <th className="font-medium px-5 py-2.5">Próxima cobrança</th>
                    </tr>
                  </thead>
                  <tbody>
                    {carteira.slice(0, mostrar).map((c) => {
                      const s = STATUS_ASSINATURA[c.status] || { rotulo: c.status, variante: 'neutral' };
                      return (
                        <tr key={c.id} className="border-b border-[var(--border-main)] last:border-b-0">
                          <td className="px-5 py-3 max-w-[220px]"><span className="block font-medium text-[var(--text-main)] truncate">{c.nome}</span><span className="block text-xs text-[var(--text-muted)]">desde {dataCurta(c.desde)}</span></td>
                          <td className="px-3 py-3 text-[var(--text-secondary)] whitespace-nowrap">{c.plano} · {CICLO[c.ciclo] || c.ciclo}</td>
                          <td className="px-3 py-3">
                            <Badge variant={s.variante} size="sm">{s.rotulo}</Badge>
                            {c.vencido > 0 && <span className="block mt-1 text-xs text-[var(--warning-text)] tabular-nums">{brl(c.vencido)} vencido</span>}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-[var(--text-main)]">{c.mrr ? brl(c.mrr) : '—'}</td>
                          <td className="px-3 py-3 text-[var(--text-secondary)] whitespace-nowrap">{c.ultimoPagamento ? dataCurta(c.ultimoPagamento) : '—'}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-[var(--text-main)]">{c.totalPago ? brl(c.totalPago) : '—'}<span className="block text-xs text-[var(--text-muted)]">{c.faturasPagas} {c.faturasPagas === 1 ? 'fatura' : 'faturas'}</span></td>
                          <td className="px-5 py-3 text-[var(--text-secondary)] whitespace-nowrap">
                            {c.cancelamentoAgendadoPara ? `Sai em ${dataCurta(c.cancelamentoAgendadoPara)}` : c.status === 'TRIAL' && c.trialAte ? `Teste até ${dataCurta(c.trialAte)}` : c.proximaCobranca ? dataCurta(c.proximaCobranca) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {carteira.length > mostrar && (
                <div className="px-5 py-3 border-t border-[var(--border-main)] text-center">
                  <Button variant="ghost" size="sm" onClick={() => setMostrar((n) => n + POR_PAGINA)}>Mostrar mais {Math.min(POR_PAGINA, carteira.length - mostrar)}</Button>
                </div>
              )}
            </>
          )}
        </Painel>

        {dados?.cancelamentos?.length > 0 && (
          <Painel titulo="Últimos cancelamentos" subtitulo="Quem saiu e o motivo que deu" semPadding>
            <ul className="m-0 p-0 list-none">
              {dados.cancelamentos.map((c) => (
                <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3 border-b border-[var(--border-main)] last:border-b-0 text-[13px]">
                  <span className="min-w-0">
                    <span className="font-medium text-[var(--text-main)]">{c.nome}</span>
                    <span className="text-[var(--text-muted)]"> · {c.plano} · {dataCurta(c.quando)}</span>
                    <span className="block text-[var(--text-secondary)]">{c.motivo || 'Sem motivo informado'}</span>
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)] whitespace-nowrap">{brl(c.totalPago)} pagos no total</span>
                </li>
              ))}
            </ul>
          </Painel>
        )}
      </ColunasPagina>
    </Pagina>
  );
}
