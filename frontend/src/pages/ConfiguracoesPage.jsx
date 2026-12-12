import { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import clsx from 'clsx';
import {
  ChevronLeft, ChevronRight,
  Sun, Moon, Upload, ImageIcon, Trash2, Save, Building2, AlertCircle, Clock, Bell,
  Users, CreditCard, LayoutGrid, CalendarDays, BellRing, Link2, MessageCircle,
  BookOpen, RotateCcw, Receipt, FileUp, Palette, ArrowUpRight, Wallet, Paintbrush
} from 'lucide-react';
import api from '../services/api';
import { reduzirImagem } from '../utils/reduzirImagem';
import notificacaoService from '../services/notificacaoService';
import devolucaoService from '../services/devolucaoService';
import SellergyLogo from '../components/SellergyLogo';
import { useAuthStore } from '../store/auth.store';
import { useUiStore } from '../store/ui.store';
import { useResumoConta } from '../components/conta/useResumoConta';
import ProntidaoNegocio from '../components/configuracoes/ProntidaoNegocio';
import BlocoOnline from '../components/configuracoes/BlocoOnline';
import BlocoRecebimento from '../components/configuracoes/BlocoRecebimento';
import BlocoVisual from '../components/configuracoes/BlocoVisual';
import {
  BlocoLembretes, BlocoLinkAgendamento, PreviaLembrete, LinhaOpcao
} from '../components/configuracoes/BlocosAtendimento';
import {
  Button, Input, Select, Badge, useToast, Switch, Pagina, Painel
} from '../components/ui';

const MAX_LOGO_SIZE = 10 * 1024 * 1024; // arquivo escolhido; e reduzido antes de enviar

/**
 * Configurações do CLIENTE — central de ajustes.
 *
 * Menu de seções à esquerda (dentro do conteúdo), agrupado em Negócio,
 * Atendimento, Vendas e Sistema. Cada seção abre o seu formulário no meio;
 * itens que são outra tela (Equipe, Meu plano, WhatsApp e bot, Nota fiscal,
 * Importar) são links. A seção aberta fica na URL (?secao=horario).
 * Coluna da direita: "seu negócio está X% pronto" (checklist do Início) e
 * uma dica da seção.
 *
 * IMPORTANTE: a edição da identidade visual (logo + nome) é diferente
 * de "Meu perfil" (foto + dados pessoais).
 */
export default function ConfiguracoesPage() {
  const toast = useToast();
  const { user, refreshUser } = useAuthStore();
  const { theme, setTheme, menuAberto, alternarMenu } = useUiStore();
  const { resumo, recarregar } = useResumoConta();
  const [params, setParams] = useSearchParams();

  const podeEditarOperacao = user?.perfil === 'CLIENT' || user?.perfil === 'ADMINISTRADOR';
  const temAgenda = !!user?.modulosLiberados?.AGENDA;
  const temVendas = !!user?.modulosLiberados?.VENDAS;
  const temPagamentos = !!user?.modulosLiberados?.PAGAMENTOS;

  // Monta o menu (só com o que esta conta tem).
  const grupos = [
    {
      titulo: 'Negócio',
      itens: [
        { id: 'negocio', rotulo: 'Dados e marca', icone: Building2 },
        { id: 'horario', rotulo: 'Horário de funcionamento', icone: Clock, pendente: podeEditarOperacao && !user?.horarioFuncionamento },
        { href: '/app/usuarios', rotulo: 'Equipe e permissões', icone: Users },
        { href: '/app/plano', rotulo: 'Meu plano', icone: CreditCard },
        { id: 'modulos', rotulo: 'Módulos liberados', icone: LayoutGrid },
      ],
    },
    {
      titulo: 'Atendimento',
      itens: [
        temAgenda && { id: 'agenda', rotulo: 'Agenda e sinal', icone: CalendarDays },
        temAgenda && { id: 'lembretes', rotulo: 'Lembretes', icone: BellRing },
        (temAgenda || temVendas) && { id: 'link', rotulo: 'Agenda e loja online', icone: Link2 },
        (temAgenda || temVendas) && { id: 'visual', rotulo: 'Visual da loja e agenda', icone: Paintbrush },
      ].filter(Boolean),
    },
    {
      titulo: 'Vendas',
      itens: [
        { id: 'devolucao', rotulo: 'Devoluções e aluguel', icone: RotateCcw },
        { href: '/app/importar', rotulo: 'Importar planilha', icone: FileUp },
      ].filter(Boolean),
    },
    {
      titulo: 'Integrações',
      itens: [
        temPagamentos && { id: 'recebimento', rotulo: 'Pagamento (Pix)', icone: Wallet },
        { href: '/app/bots', rotulo: 'WhatsApp e bot', icone: MessageCircle },
        { href: '/app/fiscal/ativar', rotulo: 'Nota fiscal', icone: Receipt },
      ].filter(Boolean),
    },
    {
      titulo: 'Sistema',
      itens: [
        { id: 'notificacoes', rotulo: 'Notificações', icone: Bell },
        { id: 'aparencia', rotulo: 'Aparência', icone: Palette },
      ],
    },
  ];

  const secoesValidas = grupos.flatMap((g) => g.itens.filter((i) => i.id).map((i) => i.id));
  const pedida = params.get('secao');
  const secao = secoesValidas.includes(pedida) ? pedida : 'negocio';
  // No celular funciona como os Ajustes do telefone: sem ?secao aparece so a
  // lista; tocando num item abre a secao em tela cheia, com Voltar pra lista.
  // No computador continuam lado a lado.
  const temSecao = secoesValidas.includes(pedida);
  const rotuloSecao = grupos.flatMap((g) => g.itens).find((i) => i.id === secao)?.rotulo;
  const abrir = (id) => {
    setParams((p) => { const n = new URLSearchParams(p); n.set('secao', id); return n; });
    window.scrollTo({ top: 0 });
  };
  const voltarPraLista = () => {
    setParams((p) => { const n = new URLSearchParams(p); n.delete('secao'); return n; });
    window.scrollTo({ top: 0 });
  };

  // Coluna da direita so com os primeiros passos; concluidos, ela some e a
  // secao ocupa a largura toda.
  const inicio = resumo?.inicio;
  const asideComConteudo = Boolean(inicio?.total && !inicio.completo && inicio.feitos < inicio.total);

  return (
    <Pagina>
      <div className="flex flex-wrap gap-4 items-start">
        <MenuSecoes grupos={grupos} secao={secao} aberta={temSecao} onAbrir={abrir} className={temSecao ? 'max-md:hidden' : ''} />

        <div className={clsx('min-w-0 flex flex-col gap-4', !temSecao && 'max-md:hidden')} style={{ flex: '999 1 520px' }}>
          <div className="md:hidden flex items-center gap-2 -mt-1">
            <button
              type="button"
              onClick={voltarPraLista}
              className="inline-flex items-center gap-1 h-10 pl-1 pr-3 -ml-1 rounded-lg text-sm font-semibold text-[var(--primary)] hover:bg-[var(--bg-subtle)]"
            >
              <ChevronLeft size={18} aria-hidden="true" />
              Configurações
            </button>
          </div>
          {rotuloSecao && <h2 className="md:hidden m-0 -mt-2 text-xl font-bold text-[var(--text-main)]">{rotuloSecao}</h2>}
          {secao === 'negocio' && (
            user?.perfil === 'CLIENT' ? (
              <BlocoBranding key={JSON.stringify(user?.branding || null)} user={user} refreshUser={refreshUser} toast={toast} />
            ) : (
              <AvisoPainel titulo="Marca">Apenas o dono da conta pode personalizar a marca da plataforma.</AvisoPainel>
            )
          )}

          {secao === 'horario' && (
            podeEditarOperacao ? (
              <BlocoHorarioFuncionamento key={JSON.stringify(user?.horarioFuncionamento || null)} user={user} refreshUser={refreshUser} toast={toast} />
            ) : (
              <AvisoPainel titulo="Horário de funcionamento">Apenas o dono da conta ou administradores podem alterar o horário de funcionamento.</AvisoPainel>
            )
          )}

          {secao === 'modulos' && <BlocoModulos modulos={user?.modulosLiberados} />}

          {secao === 'agenda' && (
            podeEditarOperacao ? (
              <BlocoAgendaSinal toast={toast} />
            ) : (
              <AvisoPainel titulo="Agenda e sinal">Apenas o dono da conta ou administradores podem alterar as regras da agenda.</AvisoPainel>
            )
          )}

          {secao === 'lembretes' && (
            resumo ? (
              <BlocoLembretes
                key={JSON.stringify(resumo.configuracoes?.lembrete || null)}
                resumo={resumo}
                recarregar={recarregar}
                podeEditar={podeEditarOperacao}
                toast={toast}
              />
            ) : <CarregandoPainel titulo="Lembretes automáticos" />
          )}
          {secao === 'lembretes' && resumo?.plano?.recursos?.lembretesWhatsapp && (
            <PreviaLembrete nomeNegocio={resumo?.negocio?.nome} />
          )}

          {secao === 'link' && <BlocoOnline onAbrirSecao={abrir} />}

          {secao === 'link' && (
            !resumo ? (
              <CarregandoPainel titulo="Endereço dos links" />
            ) : resumo.plano?.recursos?.linkAgendamento || resumo.plano?.recursos?.catalogoOnline ? (
              <BlocoLinkAgendamento
                soEndereco
                nomeLoja={user?.branding?.nome || null}
                key={resumo.configuracoes?.slugPublico || ''}
                resumo={resumo}
                recarregar={recarregar}
                podeEditar={podeEditarOperacao}
                toast={toast}
              />
            ) : (
              <AvisoPainel titulo="Link de agendamento">
                Seu plano não inclui o link de agendamento.{' '}
                <Link to="/app/plano" className="font-semibold text-[var(--primary)] underline">Ver planos</Link>
              </AvisoPainel>
            )
          )}

          {secao === 'visual' && (
            <BlocoVisual
              temLoja={temVendas}
              temAgenda={temAgenda}
              slug={resumo?.configuracoes?.slugPublico || null}
              nome={user?.branding?.nome || user?.nomeCliente || ''}
              logo={user?.branding?.logo || null}
              podeEditar={podeEditarOperacao}
              toast={toast}
            />
          )}

          {secao === 'recebimento' && (
            podeEditarOperacao ? (
              <BlocoRecebimento toast={toast} />
            ) : (
              <AvisoPainel titulo="Recebimento">Apenas o dono da conta ou administradores podem conectar a conta de recebimento.</AvisoPainel>
            )
          )}

          {secao === 'devolucao' && (
            podeEditarOperacao ? (
              <BlocoDevolucao toast={toast} />
            ) : (
              <AvisoPainel titulo="Devoluções e aluguel">Apenas o dono da conta ou administradores podem alterar o aviso de devolução.</AvisoPainel>
            )
          )}

          {secao === 'notificacoes' && <BlocoNotificacoes toast={toast} />}

          {secao === 'aparencia' && (
            <BlocoTema theme={theme} setTheme={setTheme} menuAberto={menuAberto} alternarMenu={alternarMenu} />
          )}
        </div>

        {(asideComConteudo) && (
        <aside aria-label="Andamento e ajuda" className={clsx('min-w-0 flex flex-col gap-4', temSecao && 'max-md:hidden')} style={{ flex: '1 1 280px' }}>
          <ProntidaoNegocio inicio={resumo?.inicio} carregando={!resumo} />
        </aside>
        )}
      </div>
    </Pagina>
  );
}

function abrirSecaoRecebimento(navigate) {
  navigate('/app/configuracoes?secao=recebimento');
}


function MenuSecoes({ grupos, secao, aberta, onAbrir, className }) {
  const base = 'w-full flex items-center gap-2.5 h-12 md:h-10 px-3 rounded-lg text-[15px] md:text-sm text-left transition-colors';
  return (
    <nav
      aria-label="Seções das configurações"
      className={clsx(className, "rounded-[10px] border border-[var(--border-main)] bg-[var(--bg-card)] px-2 pt-1.5 pb-2.5 min-w-[200px] md:sticky md:top-[5.5rem] md:max-h-[calc(100vh-6.5rem)] md:overflow-y-auto overscroll-contain basis-full md:basis-[240px] md:grow-0 md:shrink")}
    >
      {grupos.map((g) => (
        <div key={g.titulo}>
          <div className="px-3 pt-3.5 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--text-muted)]">{g.titulo}</div>
          <ul className="m-0 p-0 list-none">
            {g.itens.map((n) => {
              const Icone = n.icone;
              if (n.href) {
                return (
                  <li key={n.href}>
                    <Link to={n.href} className={clsx(base, 'font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-main)]')}>
                      <Icone size={16} aria-hidden="true" className="flex-shrink-0" />
                      <span className="flex-1 min-w-0 truncate">{n.rotulo}</span>
                      <ArrowUpRight size={14} aria-hidden="true" className="flex-shrink-0 text-[var(--text-muted)]" />
                    </Link>
                  </li>
                );
              }
              const ativa = n.id === secao;
              // Na lista do celular (sem secao aberta) nada fica destacado.
              const soNoPc = ativa && !aberta;
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => onAbrir(n.id)}
                    aria-current={ativa ? 'page' : undefined}
                    className={clsx(
                      base,
                      ativa
                        ? clsx('bg-[var(--primary-soft)] text-[var(--primary)] font-bold', soNoPc && 'max-md:bg-transparent max-md:text-[var(--text-secondary)] max-md:font-medium')
                        : 'font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-main)]'
                    )}
                  >
                    <Icone size={16} aria-hidden="true" className="flex-shrink-0" />
                    <span className="flex-1 min-w-0 truncate">{n.rotulo}</span>
                    {n.pendente && (
                      <>
                        <span className="w-2 h-2 rounded-full bg-[var(--warning)] flex-shrink-0" aria-hidden="true" />
                        <span className="sr-only">(pendente)</span>
                      </>
                    )}
                    <ChevronRight size={16} aria-hidden="true" className="md:hidden flex-shrink-0 text-[var(--text-muted)]" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function AvisoPainel({ titulo, children }) {
  return (
    <Painel titulo={titulo}>
      <div className="flex items-start gap-3">
        <AlertCircle size={16} className="text-[var(--text-muted)] flex-shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-[13px] text-[var(--text-muted)]">{children}</div>
      </div>
    </Painel>
  );
}

function CarregandoPainel({ titulo }) {
  return (
    <Painel titulo={titulo}>
      <div className="text-[13px] text-[var(--text-muted)] py-4 text-center">Carregando…</div>
    </Painel>
  );
}

/** Rótulo de grupo de campos dentro de um Painel. */
function RotuloGrupo({ children }) {
  return <div className="text-xs font-medium text-[var(--text-muted)] mb-2">{children}</div>;
}

/** Cartão de escolha (modelo, tema): borda verde quando escolhido. */
function Escolha({ ativo, onClick, titulo, descricao, icone: Icone }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={clsx(
        'p-3.5 rounded-[10px] border text-left transition-colors bg-[var(--bg-card)]',
        ativo
          ? 'border-[var(--primary)] ring-2 ring-[var(--primary-soft)]'
          : 'border-[var(--border-main)] hover:border-[var(--border-strong)]'
      )}
    >
      {Icone && <Icone size={16} aria-hidden="true" className={clsx('mb-1.5', ativo ? 'text-[var(--primary)]' : 'text-[var(--text-secondary)]')} />}
      <div className="text-sm font-semibold text-[var(--text-main)]">{titulo}</div>
      <div className="text-[13px] text-[var(--text-muted)] mt-1 leading-relaxed">{descricao}</div>
    </button>
  );
}

function BlocoModulos({ modulos }) {
  const lista = Object.entries(modulos || {});
  return (
    <Painel
      titulo="Módulos do plano"
      subtitulo="Módulos liberados pelo administrador para sua conta."
      acoes={<Link to="/app/plano" className="text-[13px] font-semibold text-[var(--primary)] hover:underline">Ver meu plano</Link>}
    >
      {lista.length === 0 ? (
        <div className="text-[13px] text-[var(--text-muted)] text-center py-4">Nenhum módulo configurado. Fale com o suporte.</div>
      ) : (
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))' }}>
          {lista.map(([modulo, liberado]) => (
            <div
              key={modulo}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)]"
            >
              <span className="text-xs font-semibold text-[var(--text-main)] tracking-tight truncate">{modulo}</span>
              <Badge variant={liberado ? 'success' : 'neutral'} size="sm">
                {liberado ? 'Liberado' : 'Bloqueado'}
              </Badge>
            </div>
          ))}
        </div>
      )}
    </Painel>
  );
}

function BlocoTema({ theme, setTheme, menuAberto, alternarMenu }) {
  return (
    <Painel titulo="Aparência" subtitulo="Vale só pra este aparelho." semPadding>
      <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-[var(--border-subtle)]">
        <Escolha ativo={theme === 'light'} onClick={() => setTheme('light')} icone={Sun} titulo="Claro" descricao="Fundo claro, ideal de dia." />
        <Escolha ativo={theme === 'dark'} onClick={() => setTheme('dark')} icone={Moon} titulo="Escuro" descricao="Cansa menos a vista à noite." />
      </div>
      <LinhaOpcao titulo="Menu lateral recolhido" descricao="Mais espaço pra agenda e tabelas. Você também abre e fecha o menu pelo botão dele.">
        <Switch checked={!menuAberto} onChange={() => alternarMenu()} ariaLabel="Menu lateral recolhido" />
      </LinhaOpcao>
    </Painel>
  );
}

function BlocoBranding({ user, refreshUser, toast }) {
  const fileInput = useRef(null);
  const [logo, setLogo] = useState(user?.branding?.logo || '');
  const [nome, setNome] = useState(user?.branding?.nome || '');
  const [salvando, setSalvando] = useState(false);

  // Recarrega do usuario pela key no pai (sem efeito sincronizando estado).
  const handleUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Apenas arquivos de imagem.');
      return;
    }
    if (file.size > MAX_LOGO_SIZE) {
      toast.error('Imagem muito grande. Máximo 10 MB.');
      return;
    }
    // Reduz pra 512 px (PNG mantem a transparencia do logo); a API aceita ate ~300 KB.
    reduzirImagem(file, { lado: 512, png: file.type === 'image/png' })
      .then(setLogo)
      .catch((err) => toast.error(err.message));
  };

  const handleSalvar = async () => {
    setSalvando(true);
    try {
      await api.put('/autenticacao/branding', { brandLogo: logo || null, brandNome: nome || null });
      await refreshUser();
      toast.success('Marca atualizada');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Erro ao salvar');
    } finally {
      setSalvando(false);
    }
  };

  const handleRemoverLogo = () => {
    setLogo('');
  };

  return (
    <Painel titulo="Nome e logo da loja" subtitulo="Aparecem na loja online, no link de agendamento e no menu lateral.">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-16 h-16 rounded-[10px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] flex items-center justify-center overflow-hidden flex-shrink-0">
            {logo ? (
              <img src={logo} alt="Logo atual" className="w-full h-full object-cover" />
            ) : (
              <ImageIcon size={24} className="text-[var(--text-muted)]" strokeWidth={1.5} aria-hidden="true" />
            )}
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleUpload}
            aria-label="Arquivo da logo"
          />
          <Button variant="secondary" size="sm" icon={Upload} onClick={() => fileInput.current?.click()}>
            {logo ? 'Trocar logo' : 'Enviar logo'}
          </Button>
          {logo && (
            <Button variant="ghost" size="sm" icon={Trash2} onClick={handleRemoverLogo}>
              Remover
            </Button>
          )}
          <span className="text-xs text-[var(--text-muted)]">Imagem quadrada, até 1 MB.</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <Input
            label="Nome da loja"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex: Boutique Bella, Barbearia do João"
            hint="É o que o cliente vê no topo da loja e da agenda. Sem nome, a loja online não entra no ar."
          />

          <div>
            <RotuloGrupo>Pré-visualização</RotuloGrupo>
            <div className="flex items-center gap-2 rounded-lg bg-[var(--bg-subtle)] px-3 py-2.5">
              {logo ? (
                <div className="w-8 h-8 rounded-lg bg-[var(--primary)] flex items-center justify-center overflow-hidden flex-shrink-0">
                  <img src={logo} alt="" className="w-full h-full object-cover" />
                </div>
              ) : (
                <SellergyLogo size={32} className="flex-shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--text-main)] truncate">{nome || 'Sellergy Cloud'}</div>
                <div className="text-[11px] text-[var(--text-muted)]">Plataforma</div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button variant="primary" icon={Save} onClick={handleSalvar} loading={salvando}>
            Salvar marca
          </Button>
        </div>
      </div>
    </Painel>
  );
}

// Configura o horario de funcionamento da loja. Usado pelo cron diario do
// caixa (00:01) e por outras automacoes. Persiste em Cliente.horarioFuncionamento.
const DIAS_SEMANA = [
  { valor: 0, label: 'Dom', completo: 'Domingo' },
  { valor: 1, label: 'Seg', completo: 'Segunda' },
  { valor: 2, label: 'Ter', completo: 'Terça' },
  { valor: 3, label: 'Qua', completo: 'Quarta' },
  { valor: 4, label: 'Qui', completo: 'Quinta' },
  { valor: 5, label: 'Sex', completo: 'Sexta' },
  { valor: 6, label: 'Sab', completo: 'Sábado' },
];

function BlocoHorarioFuncionamento({ user, refreshUser, toast }) {
  const horarioAtual = user?.horarioFuncionamento || {};
  const [abertura, setAbertura] = useState(horarioAtual.abertura || '08:00');
  const [fechamento, setFechamento] = useState(horarioAtual.fechamento || '18:00');
  const [dias, setDias] = useState(
    Array.isArray(horarioAtual.dias) ? horarioAtual.dias : [1, 2, 3, 4, 5, 6]
  );
  const [salvando, setSalvando] = useState(false);

  // Recarrega do usuario pela key no pai (sem efeito sincronizando estado).
  const toggleDia = (valor) => {
    setDias((atual) =>
      atual.includes(valor) ? atual.filter((d) => d !== valor) : [...atual, valor].sort()
    );
  };

  const handleSalvar = async () => {
    if (dias.length === 0) {
      toast.error('Selecione ao menos um dia de funcionamento.');
      return;
    }
    if (abertura >= fechamento) {
      toast.error('Horário de fechamento deve ser depois da abertura.');
      return;
    }
    setSalvando(true);
    try {
      await api.put('/autenticacao/horario-funcionamento', { abertura, fechamento, dias });
      await refreshUser();
      toast.success('Horário atualizado');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Erro ao salvar');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Painel
      titulo="Horário de funcionamento"
      subtitulo="Quando a loja está aberta. Vale o mesmo horário pra todos os dias abertos."
      acoes={!user?.horarioFuncionamento ? <Badge variant="neutral" size="sm">Padrão em uso</Badge> : null}
      semPadding
    >
      <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-[var(--border-subtle)]">
        <Input
          label="Abre"
          type="time"
          value={abertura}
          onChange={(e) => setAbertura(e.target.value)}
        />
        <Input
          label="Fecha"
          type="time"
          value={fechamento}
          onChange={(e) => setFechamento(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-3 items-center px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-muted)]">
        <span>Dia</span><span>Aberto</span><span>Horário</span>
      </div>
      <ul className="m-0 p-0 list-none">
        {DIAS_SEMANA.map((dia) => {
          const ativo = dias.includes(dia.valor);
          return (
            <li key={dia.valor} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-3 items-center px-4 py-2.5 border-b border-[var(--border-subtle)] text-[13px]">
              <strong className="font-semibold text-[var(--text-main)]">{dia.completo}</strong>
              <Switch
                checked={ativo}
                onChange={() => toggleDia(dia.valor)}
                ariaLabel={`${dia.completo} ${ativo ? 'aberto' : 'fechado'}`}
              />
              <span className={clsx('tabular-nums', ativo ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]')}>
                {ativo ? `${abertura} às ${fechamento}` : 'Fechado'}
              </span>
            </li>
          );
        })}
      </ul>

      <div className="p-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2 flex-1 min-w-[240px]">
          <Clock size={14} className="text-[var(--text-muted)] flex-shrink-0 mt-0.5" aria-hidden="true" />
          <p className="m-0 text-xs text-[var(--text-muted)] leading-relaxed">
            O caixa automático do bot (vendas via WhatsApp) é fechado e reaberto todos os
            dias às 00:01, com o fundo igual ao saldo final do dia anterior. O caixa manual
            só é tocado pelo usuário.
          </p>
        </div>
        <Button variant="primary" icon={Save} onClick={handleSalvar} loading={salvando}>
          Salvar horário
        </Button>
      </div>
    </Painel>
  );
}

function BlocoDevolucao({ toast }) {
  const [dias, setDias] = useState(1);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    devolucaoService.obterConfig()
      .then((r) => setDias(r?.diasAvisoDevolucao ?? 1))
      .catch(() => toast.error('Não foi possível carregar a configuração de devolução.'))
      .finally(() => setCarregando(false));
  }, [toast]);

  const handleSalvar = async () => {
    setSalvando(true);
    try {
      const r = await devolucaoService.salvarConfig({ diasAvisoDevolucao: parseInt(dias, 10) || 0 });
      setDias(r.diasAvisoDevolucao);
      toast.success('Configuração de devolução salva.');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Erro ao salvar.');
    } finally {
      setSalvando(false);
    }
  };

  if (carregando) {
    return <CarregandoPainel titulo="Devoluções e aluguel" />;
  }

  return (
    <Painel
      titulo="Devoluções e aluguel"
      subtitulo='Produtos marcados como "alugado" no Estoque avisam o cliente e geram alerta aqui quando a devolução se aproxima.'
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full max-w-[220px]">
          <Input
            label="Avisar quantos dias antes"
            type="number"
            min="0"
            max="30"
            value={dias}
            onChange={(e) => setDias(e.target.value)}
            hint="0 = avisa só no próprio dia da devolução."
          />
        </div>
        <Button variant="primary" icon={Save} onClick={handleSalvar} loading={salvando}>
          Salvar
        </Button>
      </div>
    </Painel>
  );
}

// Agenda (fase 2): sinal por Pix padrao e fila de encaixe automatica.
function BlocoAgendaSinal({ toast }) {
  const navigate = useNavigate();
  const [config, setConfig] = useState(null);
  const [pct, setPct] = useState('');
  const [erro, setErro] = useState(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    api.get('/agenda/config')
      .then((r) => { setConfig(r.data); setPct(String(r.data.sinalPadraoPct || 0)); })
      .catch((e) => setErro(e.response?.data?.erro || 'Não foi possível carregar as configurações da agenda.'));
  }, []);

  const salvar = async (dados) => {
    setSalvando(true);
    try {
      const r = await api.put('/agenda/config', dados);
      setConfig((c) => ({ ...c, ...r.data }));
      setPct(String(r.data.sinalPadraoPct || 0));
      toast.success('Configuração da agenda salva.');
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível salvar.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Painel
      titulo="Agenda e sinal"
      subtitulo="Sinal por Pix reduz falta. A fila de encaixe preenche horário que vagou."
      semPadding
    >
      {erro ? (
        <p role="alert" className="m-0 p-4 text-[13px] text-[var(--danger-text)]">{erro}</p>
      ) : !config ? (
        <p className="m-0 p-4 text-[13px] text-[var(--text-muted)]">Carregando…</p>
      ) : (
        <>
          <div className="p-4 flex flex-col gap-4 border-b border-[var(--border-subtle)]">
            {!config.pagamentoConfigurado && (
              <div className="flex items-start gap-3 p-3 rounded-[10px] bg-[var(--warning-soft)] text-[var(--warning-text)]">
                <AlertCircle size={16} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-[13px]">
                  O recebimento por Pix ainda não está configurado, então nenhum sinal é cobrado (os horários são marcados normalmente).{' '}
                  <button type="button" className="font-semibold underline min-h-[44px]" onClick={() => abrirSecaoRecebimento(navigate)}>Configurar o recebimento</button>
                </div>
              </div>
            )}
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number(pct);
                if (!Number.isInteger(n) || n < 0 || n > 100) { toast.error('Use um número inteiro de 0 a 100.'); return; }
                salvar({ sinalPadraoPct: n });
              }}
            >
              <div className="w-full max-w-[220px]">
                <Input label="Sinal padrão (% do preço)" type="number" min={0} max={100} step={1} value={pct} onChange={(e) => setPct(e.target.value)} hint="0 = não cobra" />
              </div>
              <Button type="submit" variant="primary" className="min-h-[44px]" loading={salvando}>Salvar sinal</Button>
            </form>
            <p className="m-0 text-xs text-[var(--text-muted)] leading-relaxed">
              Vale pra todos os serviços, menos os que têm sinal próprio (Catálogo › editar serviço). A cliente tem {config.prazoSinalHoras} h pra pagar (nunca depois do horário); sem pagamento, o horário volta pra agenda. O sinal desconta do total no atendimento.
            </p>
          </div>
          <div className="p-4 flex flex-col gap-2 border-b border-[var(--border-subtle)]">
            <span id="rotulo-sinal-devolucao" className="text-[13px] font-semibold text-[var(--text-main)]">Horário cancelado com sinal já pago</span>
            <div role="radiogroup" aria-labelledby="rotulo-sinal-devolucao" className="flex flex-wrap gap-2">
              {[['AUTOMATICA', 'Devolver automaticamente'], ['MANUAL', 'Eu decido (manual)']].map(([valor, rotulo]) => (
                <button key={valor} type="button" role="radio" aria-checked={(config.sinalDevolucao || 'AUTOMATICA') === valor} disabled={salvando}
                  onClick={() => (config.sinalDevolucao || 'AUTOMATICA') !== valor && salvar({ sinalDevolucao: valor })}
                  className={`min-h-[44px] rounded-[10px] border px-4 text-[13px] font-semibold ${(config.sinalDevolucao || 'AUTOMATICA') === valor ? 'border-[var(--primary)] bg-[var(--bg-subtle)] text-[var(--text-main)]' : 'border-[var(--border-main)] text-[var(--text-secondary)]'}`}>
                  {rotulo}
                </button>
              ))}
            </div>
            <p className="m-0 text-xs text-[var(--text-muted)] leading-relaxed">
              Automática: o sinal volta para a cliente na hora em que um horário futuro é cancelado, por ela ou por você. Manual: você recebe um aviso e devolve pelo botão "Devolver sinal" no horário, na Agenda. Em falta ou horário que já passou, a decisão é sempre sua.
            </p>
          </div>
          {config.pacotesNoPlano && (
            <div className="p-4 flex flex-col gap-2 border-b border-[var(--border-subtle)]">
              <span id="rotulo-pacote-pagamento" className="text-[13px] font-semibold text-[var(--text-main)]">Pacote escolhido no link: onde a cliente paga</span>
              <div role="radiogroup" aria-labelledby="rotulo-pacote-pagamento" className="flex flex-wrap gap-2">
                {[['ONLINE', 'Online'], ['LOJA', 'Na loja'], ['AMBOS', 'A cliente escolhe']].map(([valor, rotulo]) => (
                  <button key={valor} type="button" role="radio" aria-checked={config.pacotePagamento === valor} disabled={salvando}
                    onClick={() => config.pacotePagamento !== valor && salvar({ pacotePagamento: valor })}
                    className={`min-h-[44px] rounded-[10px] border px-4 text-[13px] font-semibold ${config.pacotePagamento === valor ? 'border-[var(--primary)] bg-[var(--bg-subtle)] text-[var(--text-main)]' : 'border-[var(--border-main)] text-[var(--text-secondary)]'}`}>
                    {rotulo}
                  </button>
                ))}
              </div>
              <p className="m-0 text-xs text-[var(--text-muted)] leading-relaxed">
                Online: paga por Pix ou cartão ao agendar e o pacote já fica liberado. Na loja: o horário é marcado como sessão comum e você recebe um aviso para vender o pacote quando a cliente chegar.
              </p>
            </div>
          )}
          <LinhaOpcao
            titulo="Oferecer horário vago pra fila sozinho"
            descricao="Quando alguém cancela ou remarca com mais de 2 h de antecedência, a oferta vai pras 3 primeiras da fila sem perguntar."
          >
            <Switch checked={!!config.encaixeAutomatico} disabled={salvando} onChange={(v) => salvar({ encaixeAutomatico: v })} ariaLabel="Oferecer horário vago pra fila sozinho" />
          </LinhaOpcao>
        </>
      )}
    </Painel>
  );
}

// =====================================================================
// Notificações — opt-in por tipo
// =====================================================================
// Lista todos os tipos disponíveis com switch. Toggle salva direto no
// backend (PUT /notificacoes/preferencias/:tipo). Sem botão "Salvar"
// porque cada mudança é independente.

const ROTULOS_NOTIFICACAO = {
  LEMBRETE_FECHAMENTO_MES: {
    titulo: 'Lembrete do fechamento do mês',
    descricao: 'Avisos para você lançar suas despesas e fechar as vendas antes do dia 7.',
  },
  RELATORIO_MENSAL_PRONTO: {
    titulo: 'Relatório mensal pronto',
    descricao: 'Mostra quando o relatório de fechamento do mês anterior está disponível.',
  },
  CAIXA_AUTO_FECHADO: {
    titulo: 'Caixa automático fechado',
    descricao: 'Confirma quando o sistema fecha sozinho o caixa do bot (à meia-noite).',
  },
  CAIXA_DIVERGENCIA: {
    titulo: 'Divergência no fechamento do caixa',
    descricao: 'Alerta quando o saldo contado é diferente do saldo esperado.',
  },
  CONTA_PAGAR_VENCENDO: {
    titulo: 'Conta a pagar vencendo',
    descricao: 'Lembrete dos dias antes do vencimento das contas cadastradas.',
  },
  DEVOLUCAO_PROXIMA: {
    titulo: 'Devolução de aluguel próxima',
    descricao: 'Avisa quando um produto alugado está perto (ou passou) da data de devolução.',
  },
  GENERICA: {
    titulo: 'Avisos diversos',
    descricao: 'Mensagens gerais que não se encaixam nas outras categorias.',
  },
  ATENDENTE_SOLICITADO: {
    titulo: 'Cliente pediu atendente',
    descricao: 'Avisa quando alguém pede para falar com uma pessoa no WhatsApp (o bot para de responder).',
  },
};

function BlocoNotificacoes({ toast }) {
  const [preferencias, setPreferencias] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState({}); // mapa tipo -> bool

  useEffect(() => {
    notificacaoService.listarPreferencias()
      .then((r) => setPreferencias(r || []))
      .catch(() => toast.error('Não foi possível carregar as preferências.'))
      .finally(() => setCarregando(false));
  }, [toast]);

  const handleToggle = async (tipo, novoValor) => {
    setSalvando((s) => ({ ...s, [tipo]: true }));
    // Otimista: atualiza UI antes da resposta.
    setPreferencias((arr) => arr.map((p) => p.tipo === tipo ? { ...p, ativa: novoValor } : p));
    try {
      await notificacaoService.atualizarPreferencia(tipo, novoValor);
    } catch {
      // Reverte se der erro.
      setPreferencias((arr) => arr.map((p) => p.tipo === tipo ? { ...p, ativa: !novoValor } : p));
      toast.error('Não foi possível salvar essa preferência.');
    } finally {
      setSalvando((s) => ({ ...s, [tipo]: false }));
    }
  };

  return (
    <Painel
      titulo="Notificações pra você"
      subtitulo="Escolha quais avisos aparecem no sino do topo. Você pode mudar quando quiser."
      semPadding
    >
      {carregando ? (
        <div className="text-[13px] text-[var(--text-muted)] py-6 text-center">Carregando…</div>
      ) : preferencias.length === 0 ? (
        <div className="text-[13px] text-[var(--text-muted)] py-6 text-center">Nenhum tipo de aviso disponível.</div>
      ) : (
        preferencias.map((p) => {
          const cfg = ROTULOS_NOTIFICACAO[p.tipo] || { titulo: p.tipo, descricao: '' };
          return (
            <LinhaOpcao key={p.tipo} titulo={cfg.titulo} descricao={cfg.descricao}>
              <Switch
                checked={p.ativa}
                disabled={!!salvando[p.tipo]}
                onChange={(v) => handleToggle(p.tipo, v)}
                ariaLabel={cfg.titulo}
              />
            </LinhaOpcao>
          );
        })
      )}
    </Painel>
  );
}
