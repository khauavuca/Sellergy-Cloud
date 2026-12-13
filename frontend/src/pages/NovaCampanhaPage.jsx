// Tela "Nova campanha" em 4 passos (Objetivo → Público → Mensagem → Envio),
// com o resumo do envio e a prévia no celular à direita (mockup aprovado em 10/12).
// Cria pelo POST /campanhas; "Enviar agora" chama /:id/disparar e "Agendar"
// chama /:id/agendar (o cron dispara na hora). O presente (desconto ou brinde)
// vira um código pessoal por contato, que vai no link da mensagem.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { Check, Gift, Info, Minus, Plus, Save, Search, Users } from 'lucide-react';
import api from '../services/api';
import {
  Button, Input, Select, Textarea, Switch, Badge, useToast, Pagina, ColunasPagina, Painel, LinhaInfo,
} from '../components/ui';
import { useAcaoTopo } from '../hooks/useAcaoTopo';
import { usePermissao } from '../hooks/usePermissao';
import { useAuthStore } from '../store/auth.store';
import PreviaCelular from '../components/campanhas/PreviaCelular';
import {
  SEGMENTOS, JANELAS, OBJETIVOS, DESTINOS, VARIAVEIS, MAX_MENSAGEM, FORM_CAMPANHA_VAZIO,
  fmtBRL, fmtNum, montarPrevia, textoVezes,
} from '../components/campanhas/constantes';

const PASSOS = ['Objetivo', 'Público', 'Mensagem', 'Envio'];
const RODAPE_SAIR = 'Pra não receber mais mensagens assim, responda SAIR.';
const RITMO = {
  OFICIAL: '1 a cada 3 segundos, pra proteger o número',
  QR_CODE: '1 a cada 25 a 55 segundos, das 8h às 20h, com limite por dia',
};
// Segundos médios entre uma mensagem e outra (pra estimar o fim).
const SEGUNDOS_POR_MSG = { OFICIAL: 3, QR_CODE: 40 };
const NOME_CANAL = { OFICIAL: 'Oficial', QR_CODE: 'WhatsApp Web' };
const MAX_VEZES = 50;

const hojeISO = () => new Date().toLocaleDateString('en-CA');
const amanhaISO = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toLocaleDateString('en-CA');
const quandoAgendado = (f) => (f.agendarData && f.agendarHora ? new Date(`${f.agendarData}T${f.agendarHora}:00`) : null);
const fmtQuando = (d) => (d && !Number.isNaN(d.getTime())
  ? d.toLocaleString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  : 'Escolha o dia e a hora');
const fmtDiaMes = (iso) => (iso ? iso.split('-').reverse().slice(0, 2).join('/') : '');
const numero = (t) => Number(String(t || '').replace(/\./g, '').replace(',', '.'));

/** "~9 min", "~2,4 h" ou "~3 dias" (o WhatsApp Web só envia das 8h às 20h). */
function duracaoEnvio(qtd, canal) {
  if (!qtd || !canal) return '—';
  const seg = qtd * (SEGUNDOS_POR_MSG[canal] || 40);
  if (seg < 60) return 'menos de 1 min';
  if (seg < 3600) return `~${Math.round(seg / 60)} min`;
  const horas = seg / 3600;
  if (canal === 'QR_CODE' && horas > 12) return `~${Math.ceil(horas / 12)} dias (das 8h às 20h)`;
  return `~${String(Math.round(horas * 10) / 10).replace('.', ',')} h`;
}

/** Cartão de opção (objetivo, destino, quando enviar). */
function Opcao({ ativo, titulo, desc, onClick, disabled, icone: Icone }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={ativo}
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        'flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors min-w-0',
        ativo
          ? 'border-[var(--primary)] bg-[var(--primary-soft)] shadow-[0_0_0_1px_var(--primary)]'
          : 'border-[var(--border-main)] bg-[var(--bg-card)] hover:border-[var(--border-strong)]',
        disabled && 'opacity-50 cursor-not-allowed'
      )}
    >
      {Icone && <Icone size={16} aria-hidden="true" className="mt-0.5 flex-shrink-0 text-[var(--text-muted)]" />}
      <span className="min-w-0">
        <strong className="block text-[13px] text-[var(--text-main)]">{titulo}</strong>
        <span className="block text-xs text-[var(--text-muted)] [overflow-wrap:anywhere]">{desc}</span>
      </span>
    </button>
  );
}

function CabecalhoPasso({ titulo, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 border-b border-[var(--border-subtle)]">
      <h2 className="m-0 text-sm font-bold text-[var(--text-main)]">{titulo}</h2>
      {children}
    </div>
  );
}

function Linha({ children, className }) {
  return (
    <div className={clsx('flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 border-b border-[var(--border-subtle)] text-[13px] text-[var(--text-main)] min-w-0', className)}>
      {children}
    </div>
  );
}

function Rotulo({ titulo, desc }) {
  return (
    <span className="flex-1 min-w-[180px]">
      <strong className="block">{titulo}</strong>
      {desc && <span className="block text-xs text-[var(--text-muted)]">{desc}</span>}
    </span>
  );
}

export default function NovaCampanhaPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const podeCriar = usePermissao('CRM', 'criar');
  const podeDisparar = usePermissao('CRM', 'editar');
  const user = useAuthStore((s) => s.user);
  const remetente = user?.branding?.nome || 'Sua loja';
  const podePresente = ['CLIENT', 'ADMINISTRADOR', 'ADMIN'].includes(user?.perfil);

  const [form, setForm] = useState(() => ({ ...FORM_CAMPANHA_VAZIO, ...(location.state?.form || {}) }));
  const [passo, setPasso] = useState(location.state?.form ? 3 : 1);
  const [publico, setPublico] = useState({ carregando: true, dados: null });
  const [lista, setLista] = useState({ aberta: false, carregando: false, contatos: [], total: 0, chave: '' });
  const [busca, setBusca] = useState('');
  const [brindes, setBrindes] = useState(null);
  const [salvando, setSalvando] = useState(false);
  // Foto da campanha: sem foto, foto de um produto ou enviada agora.
  const [modoFoto, setModoFoto] = useState(() => (location.state?.form?.imagemUrl ? 'enviar' : 'nenhuma'));
  const [fotosProdutos, setFotosProdutos] = useState(null);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const arquivoFotoRef = useRef(null);
  const [filtroGasto, setFiltroGasto] = useState(() => !!location.state?.form?.gastoMinimo);
  const textoRef = useRef(null);

  const mudar = (campos) => setForm((f) => ({ ...f, ...campos }));

  // Quantos recebem / ficam de fora, por qual canal e número (dado do backend).
  const gastoEfetivo = filtroGasto ? form.gastoMinimo : '';
  const chavePublico = JSON.stringify([form.segmento, form.segmento === 'recompra' ? form.dias : '', gastoEfetivo]);
  useEffect(() => {
    let ativo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- marca carregando ao trocar o público
    setPublico((p) => ({ ...p, carregando: true }));
    const t = setTimeout(() => {
      const q = new URLSearchParams({ segmento: form.segmento, dias: form.dias });
      if (gastoEfetivo) q.set('gastoMinimo', gastoEfetivo);
      api.get(`/campanhas/publico?${q}`)
        .then((r) => { if (ativo) setPublico({ carregando: false, dados: r.data }); })
        .catch(() => { if (ativo) setPublico({ carregando: false, dados: null }); });
    }, 350);
    return () => { ativo = false; clearTimeout(t); };
  }, [form.segmento, form.dias, gastoEfetivo]);

  // Produtos e serviços que podem virar brinde (só quando o presente é brinde).
  const precisaBrindes = form.presenteAtivo && form.presenteTipo === 'BRINDE' && brindes === null;
  useEffect(() => {
    if (!precisaBrindes) return;
    api.get('/campanhas/brindes').then((r) => setBrindes(r.data)).catch(() => setBrindes([]));
  }, [precisaBrindes]);

  const abrirLista = async () => {
    setLista((l) => ({ ...l, aberta: true }));
    if (lista.chave === chavePublico) return;
    setLista((l) => ({ ...l, carregando: true }));
    try {
      const q = new URLSearchParams({ segmento: form.segmento, dias: form.dias });
      if (gastoEfetivo) q.set('gastoMinimo', gastoEfetivo);
      const r = await api.get(`/campanhas/publico/contatos?${q}`);
      setLista({ aberta: true, carregando: false, contatos: r.data.contatos, total: r.data.total, chave: chavePublico });
    } catch {
      setLista((l) => ({ ...l, carregando: false }));
      toast.error('Não foi possível carregar a lista de contatos.');
    }
  };

  const trocarPublico = (campos) => {
    // Outro grupo = outra lista: quem foi tirado volta.
    mudar({ ...campos, excluidos: [] });
    setLista((l) => ({ ...l, aberta: false }));
  };

  const alternarContato = (id) => setForm((f) => ({
    ...f,
    excluidos: f.excluidos.includes(id) ? f.excluidos.filter((x) => x !== id) : [...f.excluidos, id],
  }));

  const dados = publico.dados;
  const canal = dados?.canal || null;
  const recebem = Math.max(0, (dados?.recebem ?? 0) - form.excluidos.length);
  const segInfo = SEGMENTOS.find((s) => s.valor === form.segmento);
  const objInfo = OBJETIVOS.find((o) => o.valor === form.objetivo);
  useEffect(() => {
    if (modoFoto !== 'produto' || fotosProdutos !== null) return;
    api.get('/campanhas/fotos-produtos').then((r) => setFotosProdutos(r.data || [])).catch(() => setFotosProdutos([]));
  }, [modoFoto, fotosProdutos]);

  const enviarFoto = async (arquivo) => {
    if (!arquivo) return;
    if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type)) { toast.error('Use uma foto JPG, PNG ou WEBP.'); return; }
    if (arquivo.size > 5 * 1024 * 1024) { toast.error('A foto pode ter até 5 MB.'); return; }
    setEnviandoFoto(true);
    try {
      const fd = new FormData();
      fd.append('imagem', arquivo);
      const r = await api.post('/campanhas/imagem', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      mudar({ imagemUrl: r.data.imagemUrl });
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível enviar a foto.');
    } finally {
      setEnviandoFoto(false);
      if (arquivoFotoRef.current) arquivoFotoRef.current.value = '';
    }
  };

  const brindeInfo = (brindes || []).find((b) => b.variacaoId === form.brindeVariacaoId) || null;
  const presenteAtivo = podePresente && form.presenteAtivo;
  const qtdTexto = publico.carregando ? 'contando…' : dados ? `${fmtNum(recebem)} cliente(s)` : '—';
  const janela = JANELAS.find((j) => j.value === form.dias);
  const textoPublico = [
    segInfo?.label,
    form.segmento === 'recompra' ? janela?.label.toLowerCase() : null,
    filtroGasto && form.gastoMinimo ? `gastou mais de ${fmtBRL(numero(form.gastoMinimo))}` : null,
    form.excluidos.length ? `${fmtNum(form.excluidos.length)} tirado(s)` : null,
  ].filter(Boolean).join(' · ');
  const agendado = quandoAgendado(form);

  const descricaoPresente = !presenteAtivo ? '' : form.presenteTipo === 'BRINDE'
    ? (brindeInfo ? `${brindeInfo.nome} grátis` : 'um brinde')
    : form.descontoValor
      ? (form.descontoTipo === 'PERCENTUAL' ? `${form.descontoValor}% de desconto` : `${fmtBRL(numero(form.descontoValor))} de desconto`)
      : 'um desconto';
  const resumoPresente = presenteAtivo
    ? `Cada cliente ganha ${descricaoPresente} ${textoVezes(form.usosPorCliente)}${form.validoAte ? `, até ${fmtDiaMes(form.validoAte)}` : ''}.${form.limiteTotal ? ` A campanha encerra em ${fmtNum(form.limiteTotal)} resgates.` : ''}`
    : '';

  const linkDestino = form.destino === 'LOJA' ? dados?.linkLoja : form.destino === 'AGENDA' ? dados?.linkAgendamento : null;
  const linkComCodigo = linkDestino ? `${linkDestino}${presenteAtivo ? '?p=MARIA-7K2Q' : ''}` : null;

  // Prévia: mesmo texto que o backend monta (campanhaTexto.js), com dados de exemplo.
  const previa = (() => {
    const corpo = montarPrevia(form.mensagem, { presente: descricaoPresente, validade: fmtDiaMes(form.validoAte), link: dados?.linkAgendamento });
    if (!corpo.trim()) return { texto: '', botoes: [] };
    if (canal === 'QR_CODE') {
      const partes = [corpo.trim()];
      if (presenteAtivo) partes.push(`${form.mensagem.toLowerCase().includes('[presente]') ? '' : `🎁 Seu presente: ${descricaoPresente}. `}Vale ${textoVezes(form.usosPorCliente)}${form.validoAte ? `, até ${fmtDiaMes(form.validoAte)}` : ''}.`);
      if (linkComCodigo) {
        const rot = form.destino === 'LOJA' ? (presenteAtivo ? 'Resgatar na loja' : 'Ver a loja') : (presenteAtivo ? 'Resgatar e marcar horário' : 'Marcar horário');
        partes.push(`${rot}: ${linkComCodigo}`);
      }
      partes.push(RODAPE_SAIR);
      return { texto: partes.join('\n\n'), botoes: [] };
    }
    return { texto: corpo, botoes: ['Não quero receber'] };
  })();

  const escolherObjetivo = (o) => {
    const textoAtual = form.mensagem.trim();
    const ehModelo = !textoAtual || OBJETIVOS.some((x) => x.texto === textoAtual);
    const campos = { objetivo: o.valor, ...o.preencher };
    if (!podePresente) campos.presenteAtivo = false;
    if (ehModelo) campos.mensagem = o.texto;
    if (!form.nome.trim() || OBJETIVOS.some((x) => form.nome.startsWith(x.titulo))) {
      campos.nome = `${o.titulo} · ${new Date().toLocaleDateString('pt-BR', { month: 'long' })}`;
    }
    if (campos.segmento && campos.segmento !== form.segmento) campos.excluidos = [];
    mudar(campos);
  };

  const escolherBrinde = (variacaoId) => {
    const b = (brindes || []).find((x) => x.variacaoId === variacaoId);
    // Produto se resgata na loja; serviço, na agenda.
    mudar({ brindeVariacaoId: variacaoId, ...(b ? { destino: b.tipo === 'SERVICO' ? 'AGENDA' : 'LOJA' } : {}) });
  };

  const inserirVariavel = (v) => {
    const el = textoRef.current;
    const atual = form.mensagem;
    const ini = el?.selectionStart ?? atual.length;
    const fim = el?.selectionEnd ?? atual.length;
    mudar({ mensagem: (atual.slice(0, ini) + v + atual.slice(fim)).slice(0, MAX_MENSAGEM) });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(ini + v.length, ini + v.length);
    });
  };

  const validarMensagem = () => {
    if (!form.nome.trim()) { toast.error('Dê um nome pra campanha.'); return false; }
    if (!form.mensagem.trim()) { toast.error('Escreva o texto da mensagem.'); return false; }
    if (presenteAtivo) {
      if (form.presenteTipo === 'DESCONTO' && !(numero(form.descontoValor) > 0)) { toast.error('Informe o valor do desconto.'); return false; }
      if (form.presenteTipo === 'DESCONTO' && form.descontoTipo === 'PERCENTUAL' && numero(form.descontoValor) > 100) { toast.error('Desconto em % vai até 100.'); return false; }
      if (form.presenteTipo === 'BRINDE' && !form.brindeVariacaoId) { toast.error('Escolha o produto ou serviço do brinde.'); return false; }
      if (form.destino === 'WHATSAPP') { toast.error('Com presente, o link precisa levar pra loja ou pra agenda (é lá que o cliente resgata).'); return false; }
      if (brindeInfo && brindeInfo.tipo === 'SERVICO' && form.destino !== 'AGENDA') { toast.error('Brinde de serviço se resgata na agenda: escolha "Agenda".'); return false; }
      if (brindeInfo && brindeInfo.tipo === 'FISICO' && form.destino !== 'LOJA') { toast.error('Brinde de produto se resgata na loja: escolha "Loja online".'); return false; }
    }
    return true;
  };

  const irPara = (n) => {
    if (n === passo) return;
    if (n === 4 && !validarMensagem()) return;
    setPasso(n);
  };

  const salvar = async (modo) => {
    if (!validarMensagem()) { setPasso(3); return; }
    if (modo !== 'rascunho') {
      if (canal === 'OFICIAL' && !form.nomeTemplate.trim()) {
        toast.error('Informe o nome do modelo aprovado na Meta para enviar.');
        setPasso(3);
        return;
      }
      if (modo === 'agendar' && (!agendado || Number.isNaN(agendado.getTime()))) {
        toast.error('Escolha o dia e a hora do envio.');
        return;
      }
    }
    setSalvando(true);
    let criada = null;
    try {
      const r = await api.post('/campanhas', {
        nome: form.nome.trim(),
        objetivo: form.objetivo || undefined,
        segmento: form.segmento,
        diasRecompra: form.segmento === 'recompra' ? form.dias : undefined,
        gastoMinimo: filtroGasto && form.gastoMinimo ? form.gastoMinimo : undefined,
        mensagem: form.mensagem.trim(),
        imagemUrl: modoFoto !== 'nenhuma' && form.imagemUrl ? form.imagemUrl : undefined,
        nomeTemplate: form.nomeTemplate.trim() || undefined,
        destino: form.destino,
        excluidos: form.excluidos,
        presente: presenteAtivo ? {
          tipo: form.presenteTipo,
          desconto: form.presenteTipo === 'DESCONTO' ? { tipo: form.descontoTipo, valor: form.descontoValor } : undefined,
          brinde: form.presenteTipo === 'BRINDE' ? { variacaoId: form.brindeVariacaoId } : undefined,
          usosPorCliente: form.usosPorCliente,
          limiteTotal: form.limiteTotal || undefined,
          validoAte: form.validoAte || undefined,
        } : undefined,
      });
      criada = r.data;
      if (modo === 'agora') {
        const d = await api.post(`/campanhas/${criada.id}/disparar`);
        toast.success(`Envio começou: ${fmtNum(d.data.totalAlvo)} cliente(s) na fila.`);
      } else if (modo === 'agendar') {
        await api.post(`/campanhas/${criada.id}/agendar`, { agendadoPara: agendado.toISOString() });
        toast.success(`Campanha agendada para ${fmtQuando(agendado)}.`);
      } else {
        toast.success('Campanha salva como rascunho.');
      }
      navigate('/app/campanhas', { state: { selId: criada.id } });
    } catch (e) {
      const erro = e.response?.data?.erro;
      if (criada) {
        toast.error(`Campanha salva como rascunho, mas não saiu: ${erro || 'tente pela lista.'}`);
        navigate('/app/campanhas', { state: { selId: criada.id } });
      } else {
        toast.error(erro || 'Erro ao criar campanha.');
      }
    } finally {
      setSalvando(false);
    }
  };

  useAcaoTopo(
    podeCriar ? <Button size="sm" variant="secondary" icon={Save} onClick={() => salvar('rascunho')} disabled={salvando}>Salvar rascunho</Button> : null,
    [podeCriar, form, salvando, filtroGasto, presenteAtivo, brindes]
  );

  const contatosFiltrados = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return b ? lista.contatos.filter((c) => c.nome.toLowerCase().includes(b)) : lista.contatos;
  }, [busca, lista.contatos]);

  const descPasso = [
    objInfo?.titulo || 'Escolha um',
    publico.carregando ? 'contando…' : `${fmtNum(recebem)} cliente(s)`,
    presenteAtivo ? 'Texto, link e presente' : 'Texto e link',
    form.quando === 'agendar' ? 'Agendado' : `Agora · ${duracaoEnvio(recebem, canal)}`,
  ];

  const textoBotaoFinal = form.quando === 'agendar'
    ? 'Agendar envio'
    : `Enviar para ${fmtNum(recebem)} cliente(s)`;

  if (!podeCriar) {
    return (
      <Pagina>
        <Painel titulo="Nova campanha">
          <p className="m-0 text-[13px] text-[var(--text-muted)]">Você não tem permissão para criar campanhas.</p>
        </Painel>
      </Pagina>
    );
  }

  const lateral = (
    <>
      <Painel
        titulo="Resumo do envio"
        acoes={<Badge variant={canal ? 'success' : 'warning'} size="sm">{NOME_CANAL[canal] || 'Sem WhatsApp'}</Badge>}
        semPadding
      >
        <LinhaInfo rotulo="Recebem" valor={qtdTexto} forte />
        <LinhaInfo
          rotulo="Ficam de fora"
          valor={dados ? [`${fmtNum(dados.semPermissao)} sem permissão`, dados.semTelefone ? `${fmtNum(dados.semTelefone)} sem telefone` : null, form.excluidos.length ? `${fmtNum(form.excluidos.length)} tirado(s) por você` : null].filter(Boolean).join(' · ') : '—'}
        />
        <LinhaInfo rotulo="Público" valor={textoPublico} />
        <LinhaInfo rotulo="Link" valor={DESTINOS.find((d) => d.valor === form.destino)?.titulo || '—'} />
        <LinhaInfo rotulo="Presente" valor={presenteAtivo ? `${descricaoPresente} · ${textoVezes(form.usosPorCliente)}` : 'Sem presente'} />
        <LinhaInfo rotulo="Sai pelo número" valor={dados?.numeroSaida || (canal ? 'Conectado' : 'Nenhum conectado')} />
        <LinhaInfo rotulo="Envio" valor={form.quando === 'agendar' ? fmtQuando(agendado) : `Agora · termina em ${duracaoEnvio(recebem, canal)}`} />
        {canal === 'OFICIAL' && (
          <div className="px-4 py-3 text-xs text-[var(--text-muted)]">
            A Meta cobra cada mensagem de marketing direto na sua conta do WhatsApp Business.
          </div>
        )}
        {!canal && !publico.carregando && (
          <div className="px-4 py-3 text-xs text-[var(--warning-text)]">
            Conecte um WhatsApp em Bots para enviar. Sem isso, a campanha fica salva como rascunho.
          </div>
        )}
      </Painel>

      <Painel titulo="Como chega no celular" acoes={<span className="text-xs text-[var(--text-muted)]">Exemplo com a Maria</span>} semPadding className="overflow-hidden">
        <PreviaCelular texto={previa.texto} remetente={remetente} botoes={previa.botoes} imagem={modoFoto !== 'nenhuma' ? form.imagemUrl || null : null} />
        <div className="px-4 py-3 text-xs text-[var(--text-muted)] border-t border-[var(--border-subtle)]">
          {presenteAtivo
            ? 'Cada cliente recebe um código só dele no link. O presente só vale pro número que recebeu a mensagem.'
            : 'Toda mensagem leva o aviso de SAIR. Quem responde SAIR não recebe mais campanha.'}
        </div>
      </Painel>
    </>
  );

  return (
    <Pagina>
      <nav aria-label="Passos da campanha" className="rounded-[10px] border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden">
        <ol className="flex flex-wrap m-0 p-0 list-none">
          {PASSOS.map((titulo, i) => {
            const n = i + 1;
            const feito = n < passo;
            const atual = n === passo;
            return (
              <li key={titulo} className="min-w-0" style={{ flex: '1 1 160px' }}>
                <button
                  type="button"
                  onClick={() => irPara(n)}
                  aria-current={atual ? 'step' : undefined}
                  className={clsx(
                    'w-full flex items-center gap-2.5 px-4 py-3 text-left border-b-[3px] transition-colors',
                    atual ? 'border-[var(--primary)]' : 'border-transparent hover:bg-[var(--bg-subtle)]'
                  )}
                >
                  <span
                    className={clsx(
                      'w-[26px] h-[26px] rounded-full grid place-items-center text-xs font-bold flex-shrink-0',
                      atual && 'bg-[var(--primary)] text-[var(--text-on-primary)]',
                      feito && 'bg-[var(--primary-soft)] text-[var(--primary)]',
                      !atual && !feito && 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                    )}
                  >
                    {feito ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : n}
                  </span>
                  <span className="min-w-0">
                    <span className={clsx('block text-[13px] font-semibold', atual ? 'text-[var(--text-main)]' : feito ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]')}>{titulo}</span>
                    <span className="block text-xs text-[var(--text-muted)] truncate">{descPasso[i]}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <ColunasPagina lateral={lateral}>
        <section aria-label="Passo atual" className="rounded-[10px] border border-[var(--border-main)] bg-[var(--bg-card)] min-w-0">
          {passo === 1 && (
            <>
              <CabecalhoPasso titulo="O que você quer com essa campanha?" />
              <div role="radiogroup" aria-label="Objetivo" className="p-4 grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))' }}>
                {OBJETIVOS.map((o) => (
                  <Opcao key={o.valor} ativo={form.objetivo === o.valor} titulo={o.titulo} desc={o.desc} icone={o.valor === 'todos' ? Users : undefined} onClick={() => escolherObjetivo(o)} />
                ))}
              </div>
              <div className="flex items-start gap-2 px-4 pb-4 text-xs text-[var(--text-muted)]">
                <Info size={14} aria-hidden="true" className="mt-0.5 flex-shrink-0" />
                <span>O objetivo já sugere o público, o texto e o presente. Dá pra mudar tudo nos próximos passos.</span>
              </div>
            </>
          )}

          {passo === 2 && (
            <>
              <CabecalhoPasso titulo="Pra quem vai">
                <Badge variant="success" size="sm">{qtdTexto}</Badge>
              </CabecalhoPasso>
              <Linha>
                <Rotulo titulo="Grupo de contatos" desc={segInfo?.aviso} />
                <div className="w-full sm:w-72">
                  <Select
                    aria-label="Grupo de contatos"
                    size="sm"
                    value={form.segmento}
                    onChange={(e) => trocarPublico({ segmento: e.target.value })}
                    options={SEGMENTOS.map((s) => ({ value: s.valor, label: s.label }))}
                    placeholder=""
                  />
                </div>
              </Linha>
              {form.segmento === 'recompra' && (
                <Linha>
                  <Rotulo titulo="Última compra" desc="Entram só os clientes cuja última compra foi há mais tempo que isso." />
                  <div className="w-full sm:w-72">
                    <Select aria-label="Última compra" size="sm" value={form.dias} onChange={(e) => trocarPublico({ dias: e.target.value })} options={JANELAS} placeholder="" />
                  </div>
                </Linha>
              )}
              <Linha>
                <Rotulo titulo="Só quem gastou mais de um valor" desc="Na última compra." />
                <Badge variant="neutral" size="sm">opcional</Badge>
                <Switch checked={filtroGasto} onChange={(v) => { setFiltroGasto(v); trocarPublico({}); }} ariaLabel="Filtrar por gasto na última compra" />
                {filtroGasto && (
                  <div className="w-full sm:w-40">
                    <Input
                      aria-label="Gastou mais de (R$)"
                      size="sm"
                      inputMode="decimal"
                      placeholder="R$ 100,00"
                      value={form.gastoMinimo}
                      onChange={(e) => trocarPublico({ gastoMinimo: e.target.value.replace(/[^\d,.]/g, '') })}
                    />
                  </div>
                )}
              </Linha>
              <Linha>
                <span className="flex-1 min-w-[180px]">
                  {dados ? `${fmtNum(dados.semPermissao)} sem permissão de mensagem ficam de fora` : 'Quem pediu pra sair fica de fora'}
                  {dados?.semTelefone ? <span className="block text-xs text-[var(--text-muted)]">{fmtNum(dados.semTelefone)} sem telefone válido também ficam de fora</span> : null}
                </span>
                <span className="text-xs text-[var(--text-muted)]">regra do WhatsApp</span>
              </Linha>

              <div className="px-4 py-3">
                {!lista.aberta ? (
                  <Button variant="secondary" size="sm" icon={Users} onClick={abrirLista} disabled={!dados || (dados.recebem ?? 0) === 0}>
                    Ver quem vai receber
                  </Button>
                ) : (
                  <div className="rounded-lg border border-[var(--border-main)] overflow-hidden">
                    <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                      <strong className="text-[13px] text-[var(--text-main)] flex-1">Quem vai receber</strong>
                      <span className="text-xs text-[var(--text-muted)]">desmarque quem não deve receber</span>
                    </div>
                    <div className="px-3 py-2 border-b border-[var(--border-subtle)] relative">
                      <Search size={14} aria-hidden="true" className="absolute left-5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        value={busca}
                        onChange={(e) => setBusca(e.target.value)}
                        placeholder="Buscar pelo nome"
                        aria-label="Buscar contato pelo nome"
                        className="w-full h-9 pl-8 pr-3 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[13px] text-[var(--text-main)]"
                      />
                    </div>
                    {lista.carregando ? (
                      <p className="m-0 px-3 py-4 text-[13px] text-[var(--text-muted)]">Carregando…</p>
                    ) : (
                      <ul className="m-0 p-0 list-none max-h-[320px] overflow-y-auto">
                        {contatosFiltrados.map((c) => {
                          const marcado = !form.excluidos.includes(c.id);
                          return (
                            <li key={c.id} className="border-b border-[var(--border-subtle)] last:border-b-0">
                              <label className={clsx('flex items-center gap-3 px-3 py-2 text-[13px] cursor-pointer hover:bg-[var(--bg-subtle)]', !marcado && 'opacity-60')}>
                                <input type="checkbox" checked={marcado} onChange={() => alternarContato(c.id)} aria-label={`${c.nome} recebe`} />
                                <span className="flex-1 min-w-0 truncate text-[var(--text-main)]">{c.nome}</span>
                                <span className="hidden sm:inline text-xs text-[var(--text-muted)] tabular-nums">{c.telefone}</span>
                                {c.aniversario && <span className="text-xs text-[var(--text-muted)]">🎂 {c.aniversario}</span>}
                                <span className="w-24 text-right text-xs text-[var(--text-muted)]">{c.compras ? `${c.compras} compra(s)` : 'nunca comprou'}</span>
                              </label>
                            </li>
                          );
                        })}
                        {!contatosFiltrados.length && <li className="px-3 py-4 text-[13px] text-[var(--text-muted)]">Ninguém com esse nome.</li>}
                      </ul>
                    )}
                    {lista.total > lista.contatos.length && (
                      <p className="m-0 px-3 py-2 text-xs text-[var(--text-muted)] border-t border-[var(--border-subtle)]">
                        Mostrando {fmtNum(lista.contatos.length)} de {fmtNum(lista.total)}. Os demais também recebem.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {form.segmento === 'todos' && (dados?.recebem ?? 0) > 100 && (
                <div className="mx-4 mb-4 flex items-start gap-2 rounded-lg px-3.5 py-3 bg-[var(--warning-soft)] text-[13px] text-[var(--warning-text)]">
                  <Info size={16} aria-hidden="true" className="mt-0.5 flex-shrink-0" />
                  <span>Muita gente de uma vez. O envio sai aos poucos e respeita o limite do dia pra o WhatsApp não bloquear o número, então pode levar alguns dias.</span>
                </div>
              )}
              {form.segmento === 'aniversariantes' && (
                <div className="mx-4 mb-4 flex items-start gap-2 rounded-lg px-3.5 py-3 bg-[var(--info-soft)] text-[13px] text-[var(--text-main)]">
                  <Info size={16} aria-hidden="true" className="mt-0.5 flex-shrink-0 text-[var(--info-text)]" />
                  <span>Só entra quem tem a data de aniversário cadastrada no contato (CRM ou importação).</span>
                </div>
              )}
            </>
          )}

          {passo === 3 && (
            <>
              <CabecalhoPasso titulo={presenteAtivo ? 'Mensagem e presente' : 'Mensagem'}>
                {canal === 'QR_CODE'
                  ? <Badge variant="info" size="sm">WhatsApp Web · sai este texto</Badge>
                  : form.nomeTemplate.trim()
                    ? <Badge variant="success" size="sm">Modelo informado</Badge>
                    : <Badge variant="warning" size="sm">Falta o modelo da Meta</Badge>}
              </CabecalhoPasso>
              <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                <span className="text-xs text-[var(--text-muted)]">Público</span>
                <Badge variant="info" size="sm">{textoPublico} · {qtdTexto}</Badge>
                <span className="flex-1" />
                <Button variant="secondary" size="sm" onClick={() => setPasso(2)}>Alterar</Button>
              </div>
              <div className="p-4 flex flex-col gap-4">
                <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))' }}>
                  <Input
                    label="Nome da campanha (só você vê)"
                    size="sm"
                    maxLength={120}
                    value={form.nome}
                    onChange={(e) => mudar({ nome: e.target.value })}
                    placeholder="Aniversário · dezembro"
                  />
                  {canal !== 'QR_CODE' && (
                    <Input
                      label="Nome do modelo aprovado na Meta"
                      size="sm"
                      maxLength={120}
                      value={form.nomeTemplate}
                      onChange={(e) => mudar({ nomeTemplate: e.target.value })}
                      placeholder="aniversario_presente"
                    />
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="nc-texto" className="text-xs font-semibold text-[var(--text-secondary)]">Texto</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-[var(--text-muted)]">Inserir:</span>
                    {VARIAVEIS.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => inserirVariavel(v)}
                        aria-label={`Inserir ${v} no texto`}
                        className="h-7 px-2.5 rounded-full border border-dashed border-[var(--info-text)] bg-[var(--info-soft)] text-xs font-semibold text-[var(--info-text)] hover:opacity-80"
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <Textarea
                    id="nc-texto"
                    ref={textoRef}
                    value={form.mensagem}
                    maxLength={MAX_MENSAGEM}
                    onChange={(e) => mudar({ mensagem: e.target.value })}
                    rows={5}
                    placeholder="Oi, [nome]! Separamos um presente pra você: [presente]."
                  />
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-[var(--text-muted)]">
                    <span>Os campos entre colchetes trocam pelos dados de cada cliente. O link e o aviso de SAIR entram sozinhos no fim.</span>
                    <span className="tabular-nums">{fmtNum(form.mensagem.length)} de {fmtNum(MAX_MENSAGEM)}</span>
                  </div>
                  {objInfo && objInfo.texto && form.mensagem.trim() === objInfo.texto && (
                    <span className="text-xs text-[var(--warning-text)]">Esse é o texto de exemplo. Vale deixar com a cara do seu negócio.</span>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <span id="nc-foto" className="text-xs font-semibold text-[var(--text-secondary)]">Foto (opcional)</span>
                  <div role="radiogroup" aria-labelledby="nc-foto" className="flex flex-wrap gap-1.5">
                    {[['nenhuma', 'Sem foto'], ['produto', 'Foto de produto'], ['enviar', 'Enviar outra foto']].map(([v, r]) => (
                      <button key={v} type="button" role="radio" aria-checked={modoFoto === v}
                        onClick={() => { setModoFoto(v); if (v !== modoFoto) mudar({ imagemUrl: '' }); }}
                        className={clsx('h-8 px-3 rounded-full border text-xs font-semibold', modoFoto === v ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--text-on-primary)]' : 'border-[var(--border-main)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]')}>
                        {r}
                      </button>
                    ))}
                  </div>
                  {modoFoto === 'produto' && (
                    fotosProdutos === null ? <span className="text-xs text-[var(--text-muted)]">Carregando fotos…</span>
                    : fotosProdutos.length === 0 ? <span className="text-xs text-[var(--text-muted)]">Nenhum produto com foto. Use "Enviar outra foto".</span>
                    : (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-2 max-h-[220px] overflow-y-auto custom-scrollbar p-0.5">
                        {fotosProdutos.map((p) => (
                          <button key={p.id} type="button" title={p.nome} aria-label={`Usar a foto de ${p.nome}`} aria-pressed={form.imagemUrl === p.imagemUrl}
                            onClick={() => mudar({ imagemUrl: p.imagemUrl })}
                            className={clsx('flex flex-col gap-1 rounded-lg border p-1 text-left', form.imagemUrl === p.imagemUrl ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]' : 'border-[var(--border-subtle)] hover:border-[var(--border-main)]')}>
                            <img src={p.imagemUrl} alt="" loading="lazy" className="w-full aspect-square object-cover rounded-md" />
                            <span className="text-[11px] leading-tight text-[var(--text-secondary)] truncate">{p.nome}</span>
                          </button>
                        ))}
                      </div>
                    )
                  )}
                  {modoFoto === 'enviar' && (
                    <div className="flex items-center gap-3">
                      {form.imagemUrl && <img src={form.imagemUrl} alt="Foto escolhida" className="w-16 h-16 rounded-lg object-cover border border-[var(--border-subtle)]" />}
                      <input ref={arquivoFotoRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id="nc-arquivo-foto" onChange={(e) => enviarFoto(e.target.files?.[0])} />
                      <label htmlFor="nc-arquivo-foto" className={clsx('inline-flex items-center h-9 px-3 rounded-lg border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] cursor-pointer hover:bg-[var(--bg-subtle)]', enviandoFoto && 'opacity-50 pointer-events-none')}>
                        {enviandoFoto ? 'Enviando…' : form.imagemUrl ? 'Trocar foto' : 'Escolher foto'}
                      </label>
                      <span className="text-xs text-[var(--text-muted)]">JPG, PNG ou WEBP, até 5 MB.</span>
                    </div>
                  )}
                  {modoFoto !== 'nenhuma' && <span className="text-xs text-[var(--text-muted)]">A foto vai junto com o texto, como legenda. Só pelo WhatsApp Web (QR Code); no oficial vale o modelo aprovado na Meta.</span>}
                </div>

                <div className="flex flex-col gap-1.5">
                  <span id="nc-destino" className="text-xs font-semibold text-[var(--text-secondary)]">Pra onde o link leva</span>
                  <div role="radiogroup" aria-labelledby="nc-destino" className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))' }}>
                    {DESTINOS.map((d) => (
                      <Opcao key={d.valor} ativo={form.destino === d.valor} titulo={d.titulo} desc={d.desc} onClick={() => mudar({ destino: d.valor })} />
                    ))}
                  </div>
                  {form.destino === 'LOJA' && dados && !dados.linkLoja && (
                    <span className="text-xs text-[var(--warning-text)]">Sua loja online está fora do ar. Ligue em Pedidos › Loja online.</span>
                  )}
                  {form.destino === 'AGENDA' && dados && !dados.linkAgendamento && (
                    <span className="text-xs text-[var(--warning-text)]">Seu link de agendamento ainda não está configurado (Configurações › Atendimento).</span>
                  )}
                </div>

                <div className="rounded-[10px] border border-[var(--border-main)]">
                  <div className="flex items-center gap-3 px-3.5 py-3">
                    <Gift size={18} aria-hidden="true" className="flex-shrink-0 text-[var(--text-muted)]" />
                    <span className="flex-1 min-w-0">
                      <strong className="block text-[13px] text-[var(--text-main)]">Dar um presente</strong>
                      <span className="block text-xs text-[var(--text-muted)]">
                        {podePresente ? 'Desconto ou brinde, com um código só de cada cliente.' : 'Só o dono da conta ou um administrador dá presente.'}
                      </span>
                    </span>
                    <Switch checked={presenteAtivo} onChange={(v) => mudar({ presenteAtivo: v, ...(v && form.destino === 'WHATSAPP' ? { destino: 'LOJA' } : {}) })} disabled={!podePresente} ariaLabel="Dar um presente" />
                  </div>
                  {presenteAtivo && (
                    <div className="border-t border-[var(--border-subtle)]">
                      <div role="radiogroup" aria-label="Tipo de presente" className="grid grid-cols-2 gap-2 px-3.5 pt-3">
                        <Opcao ativo={form.presenteTipo === 'DESCONTO'} titulo="Desconto" desc="Em % ou em reais" onClick={() => mudar({ presenteTipo: 'DESCONTO' })} />
                        <Opcao ativo={form.presenteTipo === 'BRINDE'} titulo="Brinde" desc="Um produto ou serviço grátis" onClick={() => mudar({ presenteTipo: 'BRINDE' })} />
                      </div>
                      {form.presenteTipo === 'DESCONTO' ? (
                        <Linha className="border-b-0">
                          <Rotulo titulo="Desconto" />
                          <div className="w-36">
                            <Select
                              aria-label="Tipo de desconto"
                              size="sm"
                              value={form.descontoTipo}
                              onChange={(e) => mudar({ descontoTipo: e.target.value })}
                              options={[{ value: 'PERCENTUAL', label: 'Porcentagem (%)' }, { value: 'VALOR', label: 'Valor (R$)' }]}
                              placeholder=""
                            />
                          </div>
                          <div className="w-28">
                            <Input
                              aria-label="Valor do desconto"
                              size="sm"
                              inputMode="decimal"
                              value={form.descontoValor}
                              onChange={(e) => mudar({ descontoValor: e.target.value.replace(/[^\d,.]/g, '') })}
                              placeholder={form.descontoTipo === 'PERCENTUAL' ? '15' : '20,00'}
                            />
                          </div>
                        </Linha>
                      ) : (
                        <Linha className="border-b-0">
                          <Rotulo titulo="Brinde" desc={brindeInfo ? (brindeInfo.tipo === 'SERVICO' ? 'Serviço: o cliente resgata ao agendar.' : 'Produto: o cliente resgata comprando na loja.') : 'Produto ou serviço do seu cadastro.'} />
                          <div className="w-full sm:w-72">
                            <Select
                              aria-label="Produto ou serviço do brinde"
                              size="sm"
                              value={form.brindeVariacaoId}
                              onChange={(e) => escolherBrinde(e.target.value)}
                              options={[
                                { value: '', label: brindes === null ? 'Carregando…' : 'Escolha o produto ou serviço' },
                                ...(brindes || []).map((b) => ({ value: b.variacaoId, label: `${b.nome} (${b.tipo === 'SERVICO' ? 'serviço' : 'produto'})` })),
                              ]}
                              placeholder=""
                            />
                          </div>
                        </Linha>
                      )}
                      <Linha className="border-t">
                        <Rotulo titulo="Vezes que cada cliente pode usar" />
                        <div className="flex items-center gap-2">
                          <button type="button" aria-label="Diminuir" onClick={() => mudar({ usosPorCliente: Math.max(1, form.usosPorCliente - 1) })} className="w-9 h-9 grid place-items-center rounded-lg border border-[var(--border-main)] text-[var(--text-main)] disabled:opacity-40" disabled={form.usosPorCliente <= 1}><Minus size={14} /></button>
                          <span className="w-8 text-center text-sm font-bold tabular-nums text-[var(--text-main)]" aria-live="polite">{form.usosPorCliente}</span>
                          <button type="button" aria-label="Aumentar" onClick={() => mudar({ usosPorCliente: Math.min(MAX_VEZES, form.usosPorCliente + 1) })} className="w-9 h-9 grid place-items-center rounded-lg border border-[var(--border-main)] text-[var(--text-main)] disabled:opacity-40" disabled={form.usosPorCliente >= MAX_VEZES}><Plus size={14} /></button>
                        </div>
                      </Linha>
                      <Linha>
                        <Rotulo titulo="Limite de resgates da campanha" desc="Somando todos os clientes. Vazio = sem limite." />
                        <div className="w-36">
                          <Input aria-label="Limite de resgates da campanha" size="sm" inputMode="numeric" value={form.limiteTotal} onChange={(e) => mudar({ limiteTotal: e.target.value.replace(/\D/g, '').slice(0, 6) })} placeholder="Sem limite" />
                        </div>
                      </Linha>
                      <Linha>
                        <Rotulo titulo="Vale até" desc="Vazio = sem data pra acabar." />
                        <div className="w-44">
                          <Input aria-label="Vale até" size="sm" type="date" min={hojeISO()} value={form.validoAte} onChange={(e) => mudar({ validoAte: e.target.value })} />
                        </div>
                      </Linha>
                      <div className="m-3.5 mt-3 rounded-lg px-3.5 py-3 bg-[var(--bg-subtle)] text-[13px] text-[var(--text-main)]">
                        <strong className="block text-xs text-[var(--text-muted)] mb-0.5">Resumo</strong>
                        {resumoPresente}
                      </div>
                    </div>
                  )}
                </div>

                {canal !== 'QR_CODE' && (
                  <div className="flex items-start gap-3 rounded-lg px-3.5 py-3 bg-[var(--info-soft)]">
                    <Info size={18} aria-hidden="true" className="flex-shrink-0 mt-0.5 text-[var(--info-text)]" />
                    <span className="text-[13px] leading-[1.45] text-[var(--text-main)]">
                      No WhatsApp oficial chega o texto do modelo aprovado na Meta. Cada campo entre colchetes vira {'{{1}}'}, {'{{2}}'}… na ordem em que aparece aqui, então crie o modelo na mesma ordem.
                    </span>
                  </div>
                )}
              </div>
            </>
          )}

          {passo === 4 && (
            <>
              <CabecalhoPasso titulo="Quando enviar" />
              <div role="radiogroup" aria-label="Quando enviar" className="p-4 grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))' }}>
                <Opcao ativo={form.quando === 'agora'} titulo="Enviar agora" desc="Começa em seguida, aos poucos" onClick={() => mudar({ quando: 'agora' })} disabled={!podeDisparar} />
                <Opcao
                  ativo={form.quando === 'agendar'}
                  titulo="Agendar"
                  desc={form.quando === 'agendar' ? fmtQuando(agendado) : 'Escolha o dia e a hora'}
                  onClick={() => mudar({ quando: 'agendar', agendarData: form.agendarData || amanhaISO() })}
                  disabled={!podeDisparar}
                />
              </div>
              {form.quando === 'agendar' && (
                <div className="grid gap-3 px-4 pb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))' }}>
                  <Input label="Dia" size="sm" type="date" min={hojeISO()} value={form.agendarData} onChange={(e) => mudar({ agendarData: e.target.value })} />
                  <Input label="Hora" size="sm" type="time" value={form.agendarHora} onChange={(e) => mudar({ agendarHora: e.target.value })} />
                </div>
              )}
              <Linha className="border-t">
                <span className="flex-1 min-w-[140px]">Ritmo de envio</span>
                <span className="text-xs text-[var(--text-muted)]">{RITMO[canal] || 'Conecte um WhatsApp em Bots para enviar'}</span>
              </Linha>
              <Linha>
                <span className="flex-1 min-w-[140px]">Termina em</span>
                <span className="text-[13px]"><strong>{duracaoEnvio(recebem, canal)}</strong> <span className="text-xs text-[var(--text-muted)]">({fmtNum(recebem)} mensagens)</span></span>
              </Linha>
              <div className="m-4 rounded-lg border border-[var(--border-main)] px-3.5 py-3 text-[13px] text-[var(--text-main)] flex flex-col gap-1">
                <strong className="text-xs text-[var(--text-muted)]">Resumo</strong>
                <span>{objInfo?.titulo || 'Campanha'} · {fmtNum(recebem)} cliente(s)</span>
                <span>Link: {DESTINOS.find((d) => d.valor === form.destino)?.titulo}</span>
                <span>{presenteAtivo ? resumoPresente : 'Sem presente'}</span>
              </div>
              {!podeDisparar && (
                <div className="flex items-start gap-2 px-4 py-3 text-xs text-[var(--text-muted)] border-t border-[var(--border-subtle)]">
                  <Info size={14} aria-hidden="true" className="mt-0.5 flex-shrink-0" />
                  <span>Você pode salvar como rascunho. Enviar ou agendar fica com quem tem permissão de editar campanhas.</span>
                </div>
              )}
            </>
          )}

          <div className="flex flex-wrap items-center gap-2 px-4 py-3.5 border-t border-[var(--border-subtle)]">
            {passo > 1 && <Button variant="secondary" size="sm" onClick={() => setPasso(passo - 1)}>Voltar</Button>}
            <Button variant="ghost" size="sm" onClick={() => navigate('/app/campanhas')}>Cancelar</Button>
            <span className="flex-1" />
            <span className="text-xs text-[var(--text-muted)]">Passo {passo} de {PASSOS.length}</span>
            {passo < 4 ? (
              <Button variant="primary" size="sm" onClick={() => irPara(passo + 1)}>Continuar</Button>
            ) : podeDisparar ? (
              <Button variant="primary" size="sm" onClick={() => salvar(form.quando)} loading={salvando} disabled={form.quando === 'agora' && !publico.carregando && recebem === 0}>
                {textoBotaoFinal}
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={() => salvar('rascunho')} loading={salvando}>Salvar rascunho</Button>
            )}
          </div>
        </section>
      </ColunasPagina>
    </Pagina>
  );
}
