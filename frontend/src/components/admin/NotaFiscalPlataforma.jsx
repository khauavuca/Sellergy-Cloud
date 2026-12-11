// Nota fiscal da mensalidade (NFS-e pelo Asaas). Fica em Integracoes, logo
// abaixo da cobranca dos planos. Ver backend/src/assinatura/notaFiscal.js.
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import api from '../../services/api';
import { Painel, Button, Input, Select, Switch, Textarea, useToast } from '../ui';

const REGIMES = [
  { value: 'MEI', label: 'MEI' },
  { value: 'SIMPLES', label: 'Simples Nacional (ME/EPP)' },
  { value: 'NORMAL', label: 'Lucro Presumido ou Real' },
];

// Busca no Asaas o código de tributação nacional (servico) ou o NBS.
function BuscaCodigo({ tipo, rotulo, exemplo, onEscolher }) {
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const buscar = async () => {
    if (busca.trim().length < 2) return;
    setBuscando(true);
    try {
      const r = await api.get('/admin/plataforma/asaas/nota-fiscal/codigos', { params: { tipo, busca: busca.trim() } });
      setLista(r.data);
    } catch {
      setLista([]);
    } finally {
      setBuscando(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Input label={rotulo} aria-label={rotulo} placeholder={exemplo} value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } }} />
        </div>
        <Button type="button" variant="secondary" icon={Search} loading={buscando} onClick={buscar}>Buscar</Button>
      </div>
      {lista && (lista.length === 0
        ? <p className="m-0 text-xs text-[var(--text-muted)]">Nada encontrado no Asaas.</p>
        : (
          <ul className="m-0 flex max-h-48 list-none flex-col gap-1 overflow-auto p-0">
            {lista.map((c) => (
              <li key={c.codigo}>
                <button type="button" className="w-full rounded-md px-2 py-1 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  onClick={() => { onEscolher(c); setLista(null); setBusca(''); }}>
                  <strong className="text-[var(--text-main)]">{c.codigo}</strong> {c.descricao}
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

const IMPOSTOS = [
  { campo: 'iss', rotulo: 'ISS (%)' },
  { campo: 'pis', rotulo: 'PIS (%)' },
  { campo: 'cofins', rotulo: 'COFINS (%)' },
  { campo: 'csll', rotulo: 'CSLL (%)' },
  { campo: 'inss', rotulo: 'INSS (%)' },
  { campo: 'ir', rotulo: 'IR (%)' },
];

const paraForm = (c) => ({
  ...c,
  ...Object.fromEntries(IMPOSTOS.map(({ campo }) => [campo, String(c?.[campo] ?? 0).replace('.', ',')])),
});

export default function NotaFiscalPlataforma() {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [erro, setErro] = useState('');
  const [campos, setCampos] = useState([]);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(() => api.get('/admin/plataforma/asaas/nota-fiscal')
    .then((r) => { setForm(paraForm(r.data)); setErro(''); })
    .catch((e) => setErro(e.response?.data?.erro || 'Não foi possível carregar a nota fiscal.')), []);

  useEffect(() => { carregar(); }, [carregar]);

  const salvar = async (e) => {
    e.preventDefault();
    setSalvando(true);
    setCampos([]);
    try {
      // MEI nao destaca imposto: os campos somem da tela e vao zerados.
      const zerados = form.regime === 'MEI' ? { retemIss: false, ...Object.fromEntries(IMPOSTOS.map(({ campo }) => [campo, '0'])) } : {};
      const { conta: _conta, ...envio } = { ...form, ...zerados };
      const r = await api.put('/admin/plataforma/asaas/nota-fiscal', envio);
      setForm(paraForm(r.data));
      toast.success(r.data.ativo ? 'Nota fiscal ligada. As próximas mensalidades pagas saem com nota.' : 'Configuração salva. A nota fiscal está desligada.');
    } catch (err) {
      setCampos(err.response?.data?.campos || []);
      toast.error(err.response?.data?.erro || 'Não foi possível salvar.');
    } finally {
      setSalvando(false);
    }
  };

  const tem = (c) => campos.includes(c);
  const mudar = (campo) => (e) => setForm({ ...form, [campo]: e.target.value });
  const conta = form?.conta;
  const mei = form?.regime === 'MEI';

  return (
    <Painel
      id="nota-fiscal-plataforma"
      titulo="Nota fiscal da mensalidade"
      subtitulo="Emite a NFS-e de cada mensalidade paga, pelo Asaas (Emissor Nacional). Estorno cancela a nota."
      acoes={<Button variant="secondary" size="sm" icon={RefreshCw} onClick={carregar}>Atualizar</Button>}
    >
      {erro && <p role="alert" className="m-0 text-sm text-[var(--danger-text)]">{erro}</p>}
      {!form && !erro && <p className="m-0 text-sm text-[var(--text-muted)]">Carregando…</p>}
      {form && (
        <form onSubmit={salvar} className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Switch checked={Boolean(form.ativo)} onChange={(v) => setForm({ ...form, ativo: v })} ariaLabel="Emitir nota fiscal das mensalidades" />
            <span className="text-sm text-[var(--text-main)]">
              {form.ativo ? 'Ligada' : 'Desligada'}
              {form.ativo && form.ativadoEm ? ` desde ${new Date(form.ativadoEm).toLocaleDateString('pt-BR')}: só mensalidades pagas depois disso ganham nota.` : ''}
            </span>
          </div>
          {conta && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] p-3 text-sm text-[var(--text-secondary)]">
              <p className="m-0">
                Conta do Asaas: <strong className="text-[var(--text-main)]">{conta.tipoEmpresa || 'tipo não informado'}</strong>
                {conta.cidade ? ` em ${conta.cidade}` : ''}.
              </p>
              {conta.cadastroFiscal === false && (
                <p role="alert" className="m-0 mt-1 text-[var(--danger-text)]">
                  Falta o cadastro fiscal no Asaas (Notas fiscais &gt; Configurações). Sem ele não dá para ligar.
                </p>
              )}
            </div>
          )}
          <Select label="Regime da empresa" options={REGIMES} value={form.regime || 'MEI'}
            error={tem('regime') ? 'Não bate com a conta do Asaas' : undefined}
            hint={mei ? 'MEI: a nota sai sem imposto destacado (tudo é pago no DAS).' : undefined}
            onChange={(e) => setForm({ ...form, regime: e.target.value, ...(e.target.value === 'MEI' ? { retemIss: false } : {}) })} />
          <BuscaCodigo tipo="servico" exemplo="Ex.: programas de computação ou 010501" rotulo="Procurar o código do serviço no Asaas"
            onEscolher={(c) => setForm({ ...form, servicoCodigo: c.codigo, servicoNome: String(c.descricao).slice(0, 250) })} />
          <div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
            <Input label="Código do serviço" aria-label="Código de tributação nacional" placeholder="010501" value={form.servicoCodigo || ''} maxLength={30}
              error={tem('servicoCodigo') ? 'Código nacional de 6 dígitos, da lista do Asaas (ex.: 010501)' : undefined} onChange={mudar('servicoCodigo')} />
            <Input label="Nome do serviço" aria-label="Nome do serviço na prefeitura" placeholder="Licenciamento ou cessão de direito de uso de programas" value={form.servicoNome || ''} maxLength={250}
              error={tem('servicoNome') ? 'Obrigatório para ligar' : undefined} onChange={mudar('servicoNome')} />
          </div>
          <Textarea label="Descrição na nota" aria-label="Descrição na nota" rows={2} maxLength={500} value={form.descricao || ''}
            hint="{plano}, {ciclo} e {competencia} viram os dados da fatura." onChange={mudar('descricao')} />
          {!mei && (
            <>
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
                {IMPOSTOS.map(({ campo, rotulo }) => (
                  <Input key={campo} label={rotulo} aria-label={rotulo} inputMode="decimal" value={form[campo] ?? ''}
                    error={tem(campo) ? (form.regime === 'SIMPLES' && ['pis', 'cofins', 'csll'].includes(campo) ? 'No Simples fica 0' : 'De 0 a 30') : undefined} onChange={mudar(campo)} />
                ))}
              </div>
              <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                <input type="checkbox" checked={Boolean(form.retemIss)} onChange={(e) => setForm({ ...form, retemIss: e.target.checked })} />
                ISS retido pelo tomador
              </label>
            </>
          )}
          {mei && IMPOSTOS.some(({ campo }) => tem(campo)) && (
            <p role="alert" className="m-0 text-sm text-[var(--danger-text)]">No MEI as alíquotas ficam zeradas.</p>
          )}
          <fieldset className="m-0 flex flex-col gap-3 rounded-lg border border-[var(--border)] p-3">
            <legend className="px-1 text-sm font-semibold text-[var(--text-main)]">Reforma tributária (IBS/CBS)</legend>
            <p className="m-0 text-xs text-[var(--text-muted)]">
              Para licenciamento de software (subitens 1.03, 1.05 e 1.09) o grupo IBS/CBS passa a ser exigido em 1º/03/2027, também no Simples.
              Peça os códigos à contabilidade. Os três do grupo vão juntos: preenchido pela metade a nota é recusada.
            </p>
            <BuscaCodigo tipo="nbs" exemplo="Ex.: software" rotulo="Procurar o NBS no Asaas" onEscolher={(c) => setForm({ ...form, nbs: c.codigo })} />
            <BuscaCodigo tipo="classificacao" exemplo="Ex.: integral ou 000001" rotulo="Procurar a classificação tributária no Asaas (já preenche o CST)"
              onEscolher={(c) => setForm({ ...form, classificacaoTributaria: c.codigo, ...(c.cst ? { cst: c.cst } : {}) })} />
            <BuscaCodigo tipo="indicador" exemplo="Ex.: serviços ou 030101" rotulo="Procurar o indicador de operação no Asaas"
              onEscolher={(c) => setForm({ ...form, indicadorOperacao: c.codigo })} />
            <div className="grid gap-3 sm:grid-cols-4">
              <Input label="NBS" aria-label="Código NBS" placeholder="1.1103.22.00" value={form.nbs || ''} maxLength={20}
                error={tem('nbs') ? '9 dígitos, da lista do Asaas' : undefined} onChange={mudar('nbs')} />
              <Input label="CST do IBS/CBS" aria-label="CST do IBS/CBS" placeholder="000" inputMode="numeric" value={form.cst || ''} maxLength={3}
                error={tem('cst') ? '3 dígitos, da lista do Asaas' : undefined} onChange={mudar('cst')} />
              <Input label="Classificação tributária" aria-label="Classificação tributária (cClassTrib)" placeholder="000001" inputMode="numeric" value={form.classificacaoTributaria || ''} maxLength={6}
                error={tem('classificacaoTributaria') ? '6 dígitos, do mesmo CST' : undefined} onChange={mudar('classificacaoTributaria')} />
              <Input label="Indicador de operação" aria-label="Indicador de operação (cIndOp)" inputMode="numeric" value={form.indicadorOperacao || ''} maxLength={6}
                error={tem('indicadorOperacao') ? '6 dígitos, da lista do Asaas' : undefined} onChange={mudar('indicadorOperacao')} />
            </div>
          </fieldset>
          <p className="m-0 text-xs text-[var(--text-muted)]">
            Confira tudo com a contabilidade antes de ligar. Nota recusada aparece na fatura, em Assinaturas.
          </p>
          <div className="flex justify-end">
            <Button type="submit" loading={salvando}>Salvar</Button>
          </div>
        </form>
      )}
    </Painel>
  );
}
