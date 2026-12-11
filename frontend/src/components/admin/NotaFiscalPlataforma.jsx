// Nota fiscal da mensalidade (NFS-e pelo Asaas). Fica em Integracoes, logo
// abaixo da cobranca dos planos. Ver backend/src/assinatura/notaFiscal.js.
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { Painel, Button, Input, Switch, Textarea, useToast } from '../ui';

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
      const r = await api.put('/admin/plataforma/asaas/nota-fiscal', form);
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

  return (
    <Painel
      id="nota-fiscal-plataforma"
      titulo="Nota fiscal da mensalidade"
      subtitulo="Emite a NFS-e de cada mensalidade paga, pelo Asaas. A conta do Asaas precisa já ter o cadastro na prefeitura (inscrição municipal e certificado)."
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
          <div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
            <Input label="Código do serviço" aria-label="Código do serviço na prefeitura" placeholder="1.05" value={form.servicoCodigo || ''} maxLength={30}
              error={tem('servicoCodigo') ? 'Obrigatório para ligar' : undefined} onChange={mudar('servicoCodigo')} />
            <Input label="Nome do serviço" aria-label="Nome do serviço na prefeitura" placeholder="Licenciamento ou cessão de direito de uso de programas" value={form.servicoNome || ''} maxLength={250}
              error={tem('servicoNome') ? 'Obrigatório para ligar' : undefined} onChange={mudar('servicoNome')} />
          </div>
          <Textarea label="Descrição na nota" aria-label="Descrição na nota" rows={2} maxLength={500} value={form.descricao || ''}
            hint="{plano}, {ciclo} e {competencia} viram os dados da fatura." onChange={mudar('descricao')} />
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
            {IMPOSTOS.map(({ campo, rotulo }) => (
              <Input key={campo} label={rotulo} aria-label={rotulo} inputMode="decimal" value={form[campo] ?? ''}
                error={tem(campo) ? 'De 0 a 30' : undefined} onChange={mudar(campo)} />
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
            <input type="checkbox" checked={Boolean(form.retemIss)} onChange={(e) => setForm({ ...form, retemIss: e.target.checked })} />
            ISS retido pelo tomador
          </label>
          <p className="m-0 text-xs text-[var(--text-muted)]">
            Confira o código do serviço e as alíquotas com a contabilidade. Nota recusada pela prefeitura aparece na fatura, em Assinaturas.
          </p>
          <div className="flex justify-end">
            <Button type="submit" loading={salvando}>Salvar</Button>
          </div>
        </form>
      )}
    </Painel>
  );
}
