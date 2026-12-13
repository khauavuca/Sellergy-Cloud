import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import {
  Repeat, RefreshCw, MessageCircle, Info, Plus, Send, Megaphone, Copy, AlertTriangle,
} from 'lucide-react';
import api from '../services/api';
import {
  Button, Select, Badge, EmptyState, useToast,
  Pagina, FaixaNumeros, Numero, ColunasPagina, Painel, LinhaInfo, BarraFerramentas, AbasPilula,
} from '../components/ui';
import { useAcaoTopo } from '../hooks/useAcaoTopo';
import { usePermissao } from '../hooks/usePermissao';
import { useAuthStore } from '../store/auth.store';
import PreviaCelular from '../components/campanhas/PreviaCelular';
import {
  fmtBRL, fmtData, fmtNum, STATUS_CAMPANHA_VARIANT, STATUS_CAMPANHA_LABEL, FORM_CAMPANHA_VAZIO,
  JANELAS, SEGMENTOS, textoCupom, urlSegmento, contarResposta, statusVisivel, montarPrevia, textoPresente, textoVezes,
} from '../components/campanhas/constantes';

const soDigitos = (t) => String(t || '').replace(/\D/g, '');
const fmtDataHora = (d) => (d
  ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' ·')
  : '—');

const FILTROS_STATUS = [
  { valor: 'todas', rotulo: 'Todas' },
  { valor: 'RASCUNHO', rotulo: 'Rascunhos' },
  { valor: 'AGENDADA', rotulo: 'Agendadas' },
  { valor: 'ENVIANDO', rotulo: 'Enviando' },
  { valor: 'CONCLUIDA', rotulo: 'Concluídas' },
  { valor: 'ERRO', rotulo: 'Com erro' },
];

const th = 'text-left text-xs font-semibold text-[var(--text-muted)] px-4 py-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border-main)] whitespace-nowrap';
const td = 'px-4 py-2.5 border-b border-[var(--border-subtle)]';

// "Segmentos prontos" mostra só os que têm lista (aniversariantes é só da campanha).
const SEGMENTOS_LISTA = SEGMENTOS.filter((s) => !s.soCampanha);

const textoSegmento = (seg, dias) => {
  const info = SEGMENTOS.find((s) => s.valor === seg);
  if (!info) return seg;
  return seg === 'recompra' && dias ? `${info.label} · há mais de ${dias} dias` : info.label;
};

const POR_PAGINA = 10;

/** Fatia da pagina atual + rodape "1–10 de N". */
function usePaginas(lista, porPagina = POR_PAGINA) {
  const [pagina, setPagina] = useState(1);
  const total = lista?.length || 0;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const atual = Math.min(pagina, paginas);
  const fatia = (lista || []).slice((atual - 1) * porPagina, atual * porPagina);
  const rodape = paginas > 1 ? (
    <nav aria-label="Páginas" className="flex items-center justify-between gap-2 px-4 py-2 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
      <span>{(atual - 1) * porPagina + 1}–{Math.min(atual * porPagina, total)} de {total}</span>
      <div className="flex items-center gap-1">
        <button type="button" disabled={atual <= 1} onClick={() => setPagina(atual - 1)} className="h-7 px-2.5 rounded-lg border border-[var(--border-main)] font-semibold text-[var(--text-main)] disabled:opacity-40">Anterior</button>
        <span className="px-1.5 tabular-nums">{atual} / {paginas}</span>
        <button type="button" disabled={atual >= paginas} onClick={() => setPagina(atual + 1)} className="h-7 px-2.5 rounded-lg border border-[var(--border-main)] font-semibold text-[var(--text-main)] disabled:opacity-40">Próxima</button>
      </div>
    </nav>
  ) : null;
  return { fatia, rodape, irPara: setPagina };
}

/** Quem já usou o presente: "1 de 2", "esgotado", "ainda não usou". */
function UsoPorContato({ campanhaId, limite, status }) {
  const [lista, setLista] = useState(null);
  useEffect(() => {
    if (status === 'RASCUNHO') return undefined;
    let vivo = true;
    api.get(`/campanhas/${campanhaId}`).then((r) => { if (vivo) setLista(r.data.usoPorContato || []); }).catch(() => { if (vivo) setLista([]); });
    return () => { vivo = false; };
  }, [campanhaId, status]);
  const { fatia, rodape } = usePaginas(lista);
  if (status === 'RASCUNHO' || !lista?.length) return null;
  return (
    <div className="border-b border-[var(--border-subtle)]">
      <strong className="block text-xs text-[var(--text-muted)] px-4 pt-3 mb-1.5">Uso por cliente</strong>
      <ul className="m-0 px-4 pb-2 list-none">
        {fatia.map((c, i) => (
          <li key={`${c.nome}-${i}`} className="flex justify-between gap-2 py-1 text-[13px]">
            <span className="truncate text-[var(--text-main)]">{c.nome}</span>
            <span className={c.usos >= limite ? 'text-[var(--text-muted)]' : c.usos ? 'font-semibold text-[var(--text-main)]' : 'text-[var(--text-muted)]'}>
              {c.usos >= limite ? `${c.usos} de ${limite} · esgotado` : c.usos ? `${c.usos} de ${limite}` : 'ainda não usou'}
            </span>
          </li>
        ))}
      </ul>
      {rodape}
    </div>
  );
}

export default function CampanhasPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const podeCriar = usePermissao('CRM', 'criar');
  const podeDisparar = usePermissao('CRM', 'editar');
  const remetente = useAuthStore((s) => s.user?.branding?.nome) || 'Sua loja';

  const [segmento, setSegmento] = useState('recompra');
  const [dias, setDias] = useState('30');
  // { seg, corpo }: a lista guarda de qual segmento veio, pra a tabela antiga
  // continuar na tela (sem piscar) enquanto a do segmento novo carrega.
  const [dadosLista, setDados] = useState(null);
  const pedidoLista = useRef(0);
  const [carregando, setCarregando] = useState(true);
  const [resumo, setResumo] = useState({ recompra: 0, recorrentes: 0, 'nunca-converteram': 0, convertidos: 0 });
  const [carregandoResumo, setCarregandoResumo] = useState(true);

  const [campanhas, setCampanhas] = useState([]);
  const [carregandoCampanhas, setCarregandoCampanhas] = useState(true);
  const [filtroStatus, setFiltroStatus] = useState('todas');
  const [selId, setSelId] = useState(() => location.state?.selId || null);
  const [disparandoId, setDisparandoId] = useState(null);

  const carregar = async (seg, d) => {
    const pedido = ++pedidoLista.current;
    setCarregando(true);
    try {
      const r = await api.get(urlSegmento(seg, d));
      if (pedido !== pedidoLista.current) return; // já trocou de segmento de novo
      setDados({ seg, corpo: r.data });
      // Mantém o número do segmento em dia com a janela escolhida.
      setResumo((atual) => ({ ...atual, [seg]: contarResposta(seg, r.data) }));
    } catch (e) {
      if (pedido !== pedidoLista.current) return;
      toast.error(e.response?.data?.erro || 'Erro ao carregar a lista.');
      setDados(null);
    } finally {
      if (pedido === pedidoLista.current) setCarregando(false);
    }
  };

  const carregarCampanhas = async () => {
    setCarregandoCampanhas(true);
    try {
      const r = await api.get('/campanhas');
      setCampanhas(r.data || []);
    } catch {
      toast.error('Não foi possível carregar as campanhas.');
    } finally {
      setCarregandoCampanhas(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carrega ao montar
    carregar('recompra', '30');

    // Contagem de cada segmento pro resumo — 1 leitura leve por segmento,
    // independente de qual está selecionado.
    Promise.all([
      api.get('/campanhas/recompra?dias=30').then((r) => r.data.candidatos?.length || 0).catch(() => 0),
      api.get('/campanhas/recorrentes').then((r) => r.data.leads?.length || 0).catch(() => 0),
      api.get('/campanhas/nunca-converteram').then((r) => r.data.leads?.length || 0).catch(() => 0),
      api.get('/campanhas/convertidos').then((r) => r.data.leads?.length || 0).catch(() => 0),
    ]).then(([recompra, recorrentes, nuncaConverteram, convertidos]) => {
      setResumo({ recompra, recorrentes, 'nunca-converteram': nuncaConverteram, convertidos });
      setCarregandoResumo(false);
    });

    carregarCampanhas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const abrirNovaCampanha = () => navigate('/app/campanhas/nova');

  // Abre a tela de nova campanha já preenchida com os dados de uma existente.
  // O código do cupom fica em branco: cada cupom precisa de um código novo.
  const duplicarCampanha = (c) => {
    const diasOk = JANELAS.some((j) => j.value === String(c.diasRecompra));
    navigate('/app/campanhas/nova', {
      state: {
        form: {
          ...FORM_CAMPANHA_VAZIO,
          objetivo: c.objetivo || '',
          nome: `${c.nome} (cópia)`,
          segmento: c.segmento,
          dias: diasOk ? String(c.diasRecompra) : '30',
          gastoMinimo: c.gastoMinimo ? String(c.gastoMinimo).replace('.', ',') : '',
          mensagem: c.mensagem || '',
          nomeTemplate: c.nomeTemplate || '',
          imagemUrl: c.imagemUrl || '',
          botao: c.botao || FORM_CAMPANHA_VAZIO.botao,
          destino: c.destino || (c.botao === 'MARCAR_HORARIO' ? 'AGENDA' : c.botao === 'FALAR' ? 'WHATSAPP' : FORM_CAMPANHA_VAZIO.destino),
          presenteAtivo: !!c.presente,
          presenteTipo: c.presente?.tipo || 'DESCONTO',
          descontoTipo: c.presente?.desconto?.tipo || 'PERCENTUAL',
          descontoValor: c.presente?.desconto ? String(c.presente.desconto.valor).replace('.', ',') : '',
          brindeVariacaoId: c.presente?.brinde?.variacaoId || '',
          usosPorCliente: c.presente?.usosPorCliente || 1,
          limiteTotal: c.presente?.limiteTotal ? String(c.presente.limiteTotal) : '',
          incluirCupom: !!c.cupom,
          cupomTipo: c.cupom?.tipo || 'PERCENTUAL',
          cupomValor: c.cupom ? String(c.cupom.valor).replace('.', ',') : '',
          cupomUsoMaximo: c.cupom?.usoMaximo ? String(c.cupom.usoMaximo) : '',
        },
      },
    });
  };

  useAcaoTopo(
    podeCriar ? <Button size="sm" icon={Plus} onClick={abrirNovaCampanha}>Nova campanha</Button> : null,
    [podeCriar]
  );

  const cancelarAgendamento = async (campanha) => {
    setDisparandoId(campanha.id);
    try {
      await api.delete(`/campanhas/${campanha.id}/agendamento`);
      toast.success('Agendamento cancelado. A campanha voltou a ser rascunho.');
      carregarCampanhas();
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Erro ao cancelar o agendamento.');
    } finally {
      setDisparandoId(null);
    }
  };

  const dispararCampanha = async (campanha) => {
    // Modelo da Meta: o backend confere (no WhatsApp Web não precisa).
    if (!window.confirm(`Disparar "${campanha.nome}" pra ${campanha.totalAlvo} lead(s) agora? Essa ação não pode ser desfeita.`)) return;
    setDisparandoId(campanha.id);
    try {
      const r = await api.post(`/campanhas/${campanha.id}/disparar`);
      toast.success(`Disparo iniciado — ${r.data.totalAlvo} lead(s) na fila.`);
      carregarCampanhas();
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Erro ao disparar campanha.');
    } finally {
      setDisparandoId(null);
    }
  };

  const handleMudarSegmento = (seg) => {
    setSegmento(seg);
    carregar(seg, dias);
  };

  const handleMudarDias = (d) => {
    setDias(d);
    carregar('recompra', d);
  };

  const irParaSegmentos = () => {
    if (segmento !== 'recompra') handleMudarSegmento('recompra');
    document.getElementById('campanhas-segmentos')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Normaliza os 3 formatos de resposta (recompra/leads-conversao/leads-novos)
  // num único formato de linha, pra renderizar com 1 só template.
  const itens = useMemo(() => {
    if (!dadosLista) return [];
    const { seg: segmento, corpo: dados } = dadosLista;
    if (segmento === 'recompra') {
      return (dados.candidatos || []).map((c) => ({
        leadId: c.leadId,
        nome: c.nome,
        telefone: c.telefone,
        metrica: `Última compra ${fmtData(c.ultimaCompra)} · há ${c.diasDesde} dias`,
        submetrica: `${c.totalCompras} compra(s) · ${fmtBRL(c.valorTotal)}`,
        contatado: c.contatadoAposCompra,
      }));
    }
    if (segmento === 'recorrentes' || segmento === 'convertidos') {
      return (dados.leads || []).map((l) => ({
        leadId: l.leadId,
        nome: l.nome,
        telefone: l.telefone,
        metrica: `${l.totalConversoes} conversão(ões) · última em ${fmtData(l.ultimaConversao)}`,
        submetrica: `${l.compras} compra(s) · ${l.atendimentos} atendimento(s)${l.valorTotal ? ` · ${fmtBRL(l.valorTotal)}` : ''}`,
      }));
    }
    if (segmento === 'nunca-converteram') {
      return (dados.leads || []).map((l) => ({
        leadId: l.leadId,
        nome: l.nome,
        telefone: l.telefone,
        metrica: `Cadastrado há ${l.diasSemConverter} dias`,
        submetrica: 'Nunca comprou nem agendou',
      }));
    }
    return [];
  }, [dadosLista]);

  // Números do topo — só o que a lista de campanhas já traz.
  const numeros = useMemo(() => {
    const agora = new Date();
    const doMes = campanhas.filter((c) => {
      if (!c.enviadoEm) return false;
      const d = new Date(c.enviadoEm);
      return d.getMonth() === agora.getMonth() && d.getFullYear() === agora.getFullYear();
    });
    const enviadasMes = doMes.reduce((s, c) => s + (c.totalEnviado || 0), 0);
    const falharamMes = doMes.reduce((s, c) => s + (c.totalFalhou || 0), 0);
    const rascunhos = campanhas.filter((c) => c.status === 'RASCUNHO');
    const semModelo = rascunhos.filter((c) => !c.nomeTemplate).length;
    const comCupom = campanhas.filter((c) => c.cupom);
    const cuponsUsados = comCupom.reduce((s, c) => s + (c.cupom.usosAtuais || 0), 0);
    const tentativasMes = enviadasMes + falharamMes;
    return {
      enviadasMes, falharamMes, campanhasMes: doMes.length, rascunhos: rascunhos.length, semModelo,
      comCupom: comCupom.length, cuponsUsados,
      pctFalha: tentativasMes ? Math.round((falharamMes / tentativasMes) * 1000) / 10 : 0,
    };
  }, [campanhas]);

  const contagemStatus = useMemo(() => {
    const c = { todas: campanhas.length };
    campanhas.forEach((x) => { const st = statusVisivel(x); c[st] = (c[st] || 0) + 1; });
    return c;
  }, [campanhas]);

  const abas = FILTROS_STATUS
    .filter((f) => f.valor === 'todas' || !['ERRO', 'AGENDADA'].includes(f.valor) || contagemStatus[f.valor])
    .map((f) => ({ ...f, qtd: contagemStatus[f.valor] || 0 }));

  const campanhasFiltradas = filtroStatus === 'todas' ? campanhas : campanhas.filter((c) => statusVisivel(c) === filtroStatus);
  const sel = campanhas.find((c) => c.id === selId) || campanhasFiltradas[0] || campanhas[0] || null;

  const segAtual = SEGMENTOS.find((s) => s.valor === segmento);

  const botaoDisparar = (c, size = 'sm') => (
    c.status === 'RASCUNHO' && podeDisparar ? (
      <Button
        variant="primary" size={size} icon={Send}
        onClick={() => dispararCampanha(c)}
        loading={disparandoId === c.id}
        aria-label={`Disparar ${c.nome}`}
      >
        Disparar
      </Button>
    ) : null
  );

  const lateral = (
    <>
      <Painel
        titulo={sel ? `Prévia · ${sel.nome}` : 'Prévia'}
        acoes={sel && (
          <Badge variant={STATUS_CAMPANHA_VARIANT[statusVisivel(sel)] || 'neutral'} size="sm">
            {STATUS_CAMPANHA_LABEL[statusVisivel(sel)] || sel.status}
          </Badge>
        )}
        semPadding
        className="overflow-hidden"
      >
        {sel ? (
          <>
            <div className="border-b border-[var(--border-subtle)]">
              <PreviaCelular texto={montarPrevia(sel.mensagem, { cupom: sel.cupom?.codigo, presente: sel.presente ? textoPresente(sel.presente).toLowerCase() : undefined })} remetente={remetente} />
            </div>
            <LinhaInfo rotulo="Público" valor={textoSegmento(sel.segmento, sel.diasRecompra)} />
            <LinhaInfo rotulo="Modelo na Meta">
              {sel.nomeTemplate
                ? <span className="font-semibold text-[var(--text-main)] [overflow-wrap:anywhere]">{sel.nomeTemplate}</span>
                : <Badge variant="warning" size="sm">Falta o modelo na Meta</Badge>}
            </LinhaInfo>
            {sel.presente ? (
              <>
                <LinhaInfo rotulo="Presente" valor={`${textoPresente(sel.presente)} · ${textoVezes(sel.presente.usosPorCliente)} por cliente`} />
                <LinhaInfo rotulo="Resgates" valor={`${fmtNum(sel.totalResgates || 0)}${sel.presente.limiteTotal ? ` de ${fmtNum(sel.presente.limiteTotal)}` : ''}`} forte />
                {sel.presente.validoAte && <LinhaInfo rotulo="Vale até" valor={fmtData(sel.presente.validoAte)} />}
                <UsoPorContato campanhaId={sel.id} limite={sel.presente.usosPorCliente} status={sel.status} />
              </>
            ) : <LinhaInfo rotulo="Cupom" valor={textoCupom(sel.cupom)} />}
            {sel.cupom && (
              <LinhaInfo
                rotulo="Usos do cupom"
                valor={`${fmtNum(sel.cupom.usosAtuais || 0)}${sel.cupom.usoMaximo ? ` de ${fmtNum(sel.cupom.usoMaximo)}` : ''}`}
              />
            )}
            {sel.cupom?.validoAte && <LinhaInfo rotulo="Cupom válido até" valor={fmtData(sel.cupom.validoAte)} />}
            <LinhaInfo rotulo="Criada em" valor={fmtData(sel.criadoEm)} />
            {sel.status === 'RASCUNHO' && sel.agendadoPara && (
              <LinhaInfo rotulo="Envio agendado" valor={fmtDataHora(sel.agendadoPara)}>
                {podeDisparar && (
                  <Button variant="ghost" size="sm" onClick={() => cancelarAgendamento(sel)} loading={disparandoId === sel.id}>
                    Cancelar agendamento
                  </Button>
                )}
              </LinhaInfo>
            )}
            <LinhaInfo
              rotulo={sel.status === 'RASCUNHO' ? 'Leads no alvo (na criação)' : 'Enviadas'}
              valor={sel.status === 'RASCUNHO' ? fmtNum(sel.totalAlvo) : `${fmtNum(sel.totalEnviado)} de ${fmtNum(sel.totalAlvo)}`}
            />
            {sel.totalFalhou > 0 && <LinhaInfo rotulo="Falharam" valor={fmtNum(sel.totalFalhou)} />}
            {((sel.status === 'RASCUNHO' && podeDisparar) || podeCriar) && (
              <div className="flex gap-2 p-4 pt-3">
                {sel.status === 'RASCUNHO' && podeDisparar && (
                  <Button
                    variant="primary" size="md" icon={Send} className="flex-1"
                    onClick={() => dispararCampanha(sel)}
                    loading={disparandoId === sel.id}
                  >
                    Disparar
                  </Button>
                )}
                {podeCriar && (
                  <Button
                    variant="secondary" size="md" icon={Copy}
                    className={sel.status === 'RASCUNHO' && podeDisparar ? '' : 'flex-1'}
                    onClick={() => duplicarCampanha(sel)}
                  >
                    Duplicar
                  </Button>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="p-4 text-[13px] text-[var(--text-muted)]">
            {carregandoCampanhas ? 'Carregando…' : 'Crie uma campanha para ver aqui como a mensagem chega no celular.'}
          </div>
        )}
      </Painel>

      <section className="flex gap-3 items-start rounded-[10px] border border-[var(--border-main)] bg-[var(--warning-soft)] px-4 py-3.5">
        <AlertTriangle size={18} aria-hidden="true" className="flex-shrink-0 mt-0.5 text-[var(--warning-text)]" />
        <p className="m-0 text-[13px] leading-[1.45] text-[var(--text-main)]">
          <strong className="text-[var(--warning-text)]">Disparo só com modelo aprovado.</strong>{' '}
          A Meta bloqueia mensagem em massa fora da janela de 24h. Sem o nome do modelo (HSM) aprovado no
          Meta Business Manager, a campanha fica salva como rascunho e não pode ser disparada.
        </p>
      </section>
    </>
  );

  const pagCampanhas = usePaginas(campanhasFiltradas);
  const pagItens = usePaginas(itens);

  return (
    <Pagina>
      <FaixaNumeros>
        <Numero
          rotulo="Enviadas no mês"
          valor={fmtNum(numeros.enviadasMes)}
          detalhe={`em ${numeros.campanhasMes} campanha(s) disparada(s)`}
          carregando={carregandoCampanhas}
        />
        <Numero
          rotulo="Falharam no mês"
          valor={fmtNum(numeros.falharamMes)}
          tom={numeros.falharamMes > 0 ? 'perigo' : 'neutro'}
          detalhe={numeros.falharamMes > 0 ? `${String(numeros.pctFalha).replace('.', ',')}% das tentativas` : 'Nenhuma falha'}
          carregando={carregandoCampanhas}
        />
        <Numero
          rotulo="Cupons usados"
          valor={fmtNum(numeros.cuponsUsados)}
          tom={numeros.cuponsUsados > 0 ? 'sucesso' : 'neutro'}
          detalhe={`em ${numeros.comCupom} campanha(s) com cupom`}
          carregando={carregandoCampanhas}
        />
        <Numero
          rotulo="Rascunhos"
          valor={fmtNum(numeros.rascunhos)}
          detalhe={numeros.semModelo > 0 ? `${numeros.semModelo} sem modelo da Meta` : 'Prontos pra disparar'}
          tomDetalhe={numeros.semModelo > 0 ? 'alerta' : 'neutro'}
          carregando={carregandoCampanhas}
          onClick={() => setFiltroStatus('RASCUNHO')}
        />
        <Numero
          rotulo="Sumiram após comprar"
          valor={fmtNum(resumo.recompra)}
          tom={resumo.recompra > 0 ? 'alerta' : 'neutro'}
          detalhe={`Sem voltar há ${segmento === 'recompra' ? dias : '30'}+ dias`}
          carregando={carregandoResumo}
          onClick={irParaSegmentos}
        />
      </FaixaNumeros>

      <ColunasPagina lateral={lateral}>
        <Painel
          titulo="Campanhas"
          subtitulo="Disparos pelo WhatsApp oficial para um segmento de clientes"
          semPadding
        >
          <BarraFerramentas>
            <AbasPilula abas={abas} valor={filtroStatus} onChange={setFiltroStatus} rotulo="Filtrar campanhas por situação" />
            <span className="flex-1" />
            {podeCriar && (
              <Button variant="secondary" size="sm" icon={Plus} onClick={abrirNovaCampanha}>Nova campanha</Button>
            )}
          </BarraFerramentas>

          {carregandoCampanhas ? (
            <div className="text-center py-10 text-[var(--text-muted)] text-[13px]">Carregando…</div>
          ) : campanhas.length === 0 ? (
            <EmptyState
              icon={Megaphone}
              title="Nenhuma campanha ainda"
              description="Crie uma campanha pra disparar mensagem (e cupom, se quiser) pra um segmento de leads."
              action={podeCriar ? <Button variant="primary" icon={Plus} onClick={abrirNovaCampanha}>Nova campanha</Button> : undefined}
            />
          ) : campanhasFiltradas.length === 0 ? (
            <div className="text-center py-10 text-[var(--text-muted)] text-[13px]">Nenhuma campanha nessa situação.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] tabela-cartao">
                <thead>
                  <tr>
                    <th className={th}>Campanha</th>
                    <th className={th}>Segmento</th>
                    <th className={th}>Envio</th>
                    <th className={clsx(th, 'text-right')}>Alvo</th>
                    <th className={clsx(th, 'text-right')}>Enviadas</th>
                    <th className={clsx(th, 'text-right')}>Falharam</th>
                    <th className={clsx(th, 'text-right')}>Cupom usado</th>
                    <th className={th}>Situação</th>
                    <th className={th}><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pagCampanhas.fatia.map((c) => {
                    const ativa = sel?.id === c.id;
                    const envio = c.status === 'ENVIANDO'
                      ? `Enviando · ${fmtNum(c.totalEnviado)}/${fmtNum(c.totalAlvo)}`
                      : c.status === 'RASCUNHO' && c.agendadoPara
                        ? `Agendada · ${fmtDataHora(c.agendadoPara)}`
                        : fmtDataHora(c.enviadoEm);
                    const rascunho = c.status === 'RASCUNHO';
                    return (
                      <tr
                        key={c.id}
                        className={clsx(
                          'transition-colors',
                          ativa ? 'bg-[var(--primary-soft)] shadow-[inset_3px_0_0_var(--primary)]' : 'hover:bg-[var(--bg-subtle)]'
                        )}
                      >
                        <td className={td}>
                          <button
                            type="button"
                            onClick={() => setSelId(c.id)}
                            aria-pressed={ativa}
                            className="text-left font-semibold text-[var(--text-main)] hover:text-[var(--primary)] hover:underline"
                          >
                            {c.nome}
                          </button>
                          <div className="text-xs text-[var(--text-muted)]">{textoCupom(c.cupom)}</div>
                        </td>
                        <td className={clsx(td, 'text-[var(--text-secondary)] whitespace-nowrap')}>{textoSegmento(c.segmento, c.diasRecompra)}</td>
                        <td className={clsx(td, 'text-[var(--text-secondary)] whitespace-nowrap')}>{envio}</td>
                        <td className={clsx(td, 'text-right tabular-nums')}>{fmtNum(c.totalAlvo)}</td>
                        <td className={clsx(td, 'text-right tabular-nums')}>{rascunho ? '—' : fmtNum(c.totalEnviado)}</td>
                        <td className={clsx(td, 'text-right tabular-nums', c.totalFalhou > 0 && 'text-[var(--danger-text)] font-semibold')}>
                          {rascunho ? '—' : fmtNum(c.totalFalhou)}
                        </td>
                        <td className={clsx(td, 'text-right tabular-nums')}>{c.cupom ? fmtNum(c.cupom.usosAtuais || 0) : '—'}</td>
                        <td className={td}>
                          <Badge variant={STATUS_CAMPANHA_VARIANT[statusVisivel(c)] || 'neutral'} size="sm">
                            {STATUS_CAMPANHA_LABEL[statusVisivel(c)] || c.status}
                          </Badge>
                        </td>
                        <td className={clsx(td, 'text-right whitespace-nowrap')}>{botaoDisparar(c)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {pagCampanhas.rodape}
            </div>
          )}
        </Painel>

        <PerformanceCampanhas campanhas={campanhas} onAbrir={setSelId} />

        <Painel
          id="campanhas-segmentos"
          titulo="Segmentos prontos"
          subtitulo={segAtual?.aviso || 'Clique num segmento para ver os clientes e chamar no WhatsApp'}
          acoes={<Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => carregar(segmento, dias)}>Atualizar</Button>}
          semPadding
        >
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-[var(--border-subtle)]">
            <div role="radiogroup" aria-label="Segmento" className="flex flex-wrap gap-1.5">
              {SEGMENTOS_LISTA.map((s) => {
                const ativo = segmento === s.valor;
                return (
                  <button
                    key={s.valor}
                    type="button"
                    role="radio"
                    aria-checked={ativo}
                    title={s.valor === 'recompra' ? `Janela de ${segmento === 'recompra' ? dias : '30'}+ dias` : s.criterio}
                    onClick={() => handleMudarSegmento(s.valor)}
                    className={clsx(
                      'inline-flex items-center gap-2 h-8 pl-3 pr-1.5 rounded-full border text-xs font-semibold transition-colors',
                      ativo ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--text-on-primary)]' : 'border-[var(--border-main)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    )}
                  >
                    {s.label}
                    <span className={clsx('min-w-6 h-5 px-1.5 rounded-full grid place-items-center tabular-nums text-[11px]', ativo ? 'bg-white/20' : 'bg-[var(--bg-subtle)] text-[var(--text-main)]')}>
                      {carregandoResumo ? '…' : fmtNum(resumo[s.valor] ?? 0)}
                    </span>
                  </button>
                );
              })}
            </div>
            {segmento === 'recompra' && (
              <Select
                aria-label="Janela de recompra"
                size="sm"
                value={dias}
                onChange={(e) => handleMudarDias(e.target.value)}
                options={JANELAS}
                placeholder=""
                fullWidth={false}
                className="w-48 ml-auto"
              />
            )}
          </div>

          {carregando && itens.length === 0 ? (
            <div className="text-center py-10 text-[var(--text-muted)] text-[13px]">Carregando…</div>
          ) : itens.length === 0 ? (
            <EmptyState
              icon={segAtual?.icon || Repeat}
              title={`Ninguém em "${segAtual?.label}"`}
              description="Quando leads entrarem nesse critério, eles aparecem aqui."
            />
          ) : (
            <div className={clsx('overflow-x-auto transition-opacity duration-150', carregando && 'opacity-50 pointer-events-none')} aria-busy={carregando}>
              <table className="w-full text-[13px] tabela-cartao">
                <thead>
                  <tr>
                    <th className={th}>Cliente</th>
                    <th className={th}>Situação</th>
                    <th className={th}><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pagItens.fatia.map((it) => (
                    <tr key={it.leadId} className="hover:bg-[var(--bg-subtle)] transition-colors">
                      <td className={td}>
                        <div className="font-semibold text-[var(--text-main)]">{it.nome}</div>
                        <div className="text-xs text-[var(--text-muted)]">{it.telefone || 'Sem telefone'}</div>
                      </td>
                      <td className={td}>
                        <div className="text-[var(--text-secondary)]">{it.metrica}</div>
                        <div className="text-xs text-[var(--text-muted)] mt-0.5">{it.submetrica}</div>
                      </td>
                      <td className={clsx(td, 'text-right')}>
                        <div className="flex items-center justify-end gap-2">
                          {it.contatado && <Badge variant="success" size="sm">Já contatado</Badge>}
                          {it.telefone ? (
                            <a
                              href={`https://wa.me/${soDigitos(it.telefone)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Abrir WhatsApp de ${it.nome}`}
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-[var(--primary)] text-[var(--text-on-primary)] hover:bg-[var(--primary-hover)]"
                            >
                              <MessageCircle size={14} aria-hidden="true" /> WhatsApp
                            </a>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">sem contato</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {pagItens.rodape}
            </div>
          )}
        </Painel>
      </ColunasPagina>

    </Pagina>
  );
}

/** Como cada campanha disparada foi: entrega e quem usou o presente/cupom. */
function PerformanceCampanhas({ campanhas, onAbrir }) {
  const disparadas = (campanhas || []).filter((c) => c.status !== 'RASCUNHO' && (c.totalEnviado || 0) > 0);
  const { fatia, rodape } = usePaginas(disparadas);
  if (disparadas.length === 0) return null;
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
  const somaEnv = disparadas.reduce((a, c) => a + (c.totalEnviado || 0), 0);
  const somaAlvo = disparadas.reduce((a, c) => a + (c.totalAlvo || 0), 0);
  const usos = (c) => c.totalResgates || c.cupom?.usosAtuais || 0;
  const somaUso = disparadas.reduce((a, c) => a + usos(c), 0);
  const fmtPct = (n) => `${String(n).replace('.', ',')}%`;
  return (
    <Painel titulo="Performance das campanhas" subtitulo="Entrega das mensagens e quantos usaram o presente ou cupom" semPadding>
      <div className="grid grid-cols-3 gap-px bg-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
        {[
          ['Entregues', fmtNum(somaEnv), `${fmtPct(pct(somaEnv, somaAlvo))} do alvo`],
          ['Usaram o presente', fmtNum(somaUso), `${fmtPct(pct(somaUso, somaEnv))} de quem recebeu`],
          ['Campanhas disparadas', fmtNum(disparadas.length), 'no total'],
        ].map(([r, v, d]) => (
          <div key={r} className="bg-[var(--bg-card)] px-4 py-2.5 min-w-0">
            <p className="m-0 text-xs text-[var(--text-muted)] truncate">{r}</p>
            <p className="m-0 text-lg font-semibold tabular-nums text-[var(--text-main)]">{v}</p>
            <p className="m-0 text-xs text-[var(--text-muted)]">{d}</p>
          </div>
        ))}
      </div>
      <ul className="m-0 p-0 list-none">
        {fatia.map((c) => {
          const entrega = pct(c.totalEnviado || 0, c.totalAlvo || 0);
          const conv = pct(usos(c), c.totalEnviado || 0);
          return (
            <li key={c.id} className="px-4 py-2.5 border-b border-[var(--border-subtle)] last:border-b-0">
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <button type="button" onClick={() => onAbrir(c.id)} className="font-semibold text-[var(--text-main)] hover:text-[var(--primary)] hover:underline truncate text-left">{c.nome}</button>
                <span className="text-xs text-[var(--text-muted)] whitespace-nowrap tabular-nums">{fmtNum(c.totalEnviado)} enviadas · {fmtNum(usos(c))} usaram</span>
              </div>
              <div className="grid grid-cols-2 gap-3 mt-1.5 text-[11px] text-[var(--text-muted)]">
                <div>
                  <div className="flex justify-between"><span>Entrega</span><strong className="text-[var(--text-main)] tabular-nums">{fmtPct(entrega)}</strong></div>
                  <div className="h-1.5 rounded-full bg-[var(--bg-subtle)] mt-0.5"><div className="h-1.5 rounded-full bg-[var(--info)]" style={{ width: `${Math.min(100, entrega)}%` }} /></div>
                </div>
                <div>
                  <div className="flex justify-between"><span>Conversão</span><strong className="text-[var(--text-main)] tabular-nums">{fmtPct(conv)}</strong></div>
                  <div className="h-1.5 rounded-full bg-[var(--bg-subtle)] mt-0.5"><div className="h-1.5 rounded-full bg-[var(--success)]" style={{ width: `${Math.min(100, conv)}%` }} /></div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {rodape}
    </Painel>
  );
}
