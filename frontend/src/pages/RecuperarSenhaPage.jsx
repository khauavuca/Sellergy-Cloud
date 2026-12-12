// "Esqueci a senha" do lojista e da equipe. Sem token na URL: pede o e-mail e
// manda o link. Com ?t= (veio do e-mail): cria a senha nova.
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import api from '../services/api';
import { Button, Input } from '../components/ui';
import SellergyLogo from '../components/SellergyLogo';

export default function RecuperarSenhaPage() {
  const [params] = useSearchParams();
  const token = params.get('t');
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);
  const [feito, setFeito] = useState(null);

  const pedirLink = async (e) => {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post('/autenticacao/esqueci-senha', { email });
      setFeito(r.data?.mensagem || 'Se esse e-mail tiver conta, mandamos um link.');
    } catch (err) {
      setErro(err.response?.data?.erro || 'Não foi possível enviar agora. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  };

  const criarSenha = async (e) => {
    e.preventDefault();
    setErro(null);
    if (senha !== confirma) { setErro('As duas senhas não são iguais.'); return; }
    setEnviando(true);
    try {
      const r = await api.post('/autenticacao/redefinir-senha', { token, novaSenha: senha });
      setFeito(r.data?.mensagem || 'Senha nova criada. Entre com ela.');
    } catch (err) {
      setErro(err.response?.data?.erro || 'Não foi possível trocar a senha agora.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)] px-4 py-10">
      <div className="w-full max-w-sm">
        <Link to="/" className="inline-flex items-center gap-2.5 mb-8"><SellergyLogo /></Link>
        <h1 className="text-2xl font-bold text-[var(--text-main)] m-0">
          {token ? 'Criar senha nova' : 'Esqueci a senha'}
        </h1>
        <p className="text-sm text-[var(--text-muted)] mt-2 mb-6">
          {token
            ? 'Escolha a senha nova da sua conta.'
            : 'Informe o e-mail da sua conta. Mandamos um link para você criar uma senha nova.'}
        </p>

        {feito ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--success-soft,var(--primary-soft))] p-4 text-sm text-[var(--text-main)]">
              <CheckCircle2 size={18} className="flex-shrink-0 text-[var(--primary)] mt-0.5" aria-hidden="true" />
              <span>{feito}</span>
            </div>
            <Button variant="primary" onClick={() => navigate('/app/login')}>Ir para o login</Button>
          </div>
        ) : (
          <form onSubmit={token ? criarSenha : pedirLink} className="flex flex-col gap-4">
            {token ? (
              <>
                <Input label="Senha nova" type="password" autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} required hint="Use pelo menos 8 caracteres." />
                <Input label="Repita a senha nova" type="password" autoComplete="new-password" value={confirma} onChange={(e) => setConfirma(e.target.value)} required />
              </>
            ) : (
              <Input label="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            )}
            {erro && (
              <div role="alert" className="flex items-start gap-2 text-sm text-[var(--danger)]">
                <AlertCircle size={16} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
                <span>{erro}</span>
              </div>
            )}
            <Button type="submit" variant="primary" loading={enviando}>
              {token ? 'Salvar senha nova' : 'Mandar o link'}
            </Button>
            <Link to="/app/login" className="text-sm text-center font-semibold text-[var(--text-secondary)] hover:underline">Voltar para o login</Link>
          </form>
        )}
      </div>
    </div>
  );
}
