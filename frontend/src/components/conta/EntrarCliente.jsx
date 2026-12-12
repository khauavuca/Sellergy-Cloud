// "Entrar ou criar conta" do cliente final (loja, agenda e /conta).
//   numero -> ja tem conta?  sim: senha          -> pronto
//                            nao: nome, e-mail, aniversario, senha -> codigo no WhatsApp (1 vez) -> pronto
//   "Esqueci a senha": codigo no WhatsApp -> nova senha -> pronto
// inline: tela da propria pagina (checkout); senao, janela por cima.
import { useEffect, useRef, useState } from 'react';
import { X, MessageCircle, Loader2, Eye, EyeOff } from 'lucide-react';
import { contaApi, salvarSessao } from '../../services/contaCliente';

const mascara = (v) => {
  const d = String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
};

const campoCls = (erro) => `w-full h-12 px-3.5 rounded-xl border bg-[var(--bg-card)] text-base text-[var(--text-main)] ${erro ? 'border-[var(--danger)]' : 'border-[var(--border-main)]'}`;
const botaoCls = 'w-full h-12 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] text-[15px] font-semibold disabled:opacity-60 inline-flex items-center justify-center gap-2';
const rotuloCls = 'block text-xs font-semibold text-[var(--text-secondary)] mb-1';

const TITULOS = {
  telefone: ['Entre ou crie sua conta', 'Comece pelo seu WhatsApp.'],
  senha: ['Bem-vindo de volta', 'Digite sua senha.'],
  cadastro: ['Crie sua conta', 'Uma vez só. Vale em todas as lojas e agendas Sellergy.'],
  codigo: ['Confirme seu WhatsApp', null],
  esqueci: ['Digite o código', null],
  novaSenha: ['Crie uma senha nova', 'Pra entrar das próximas vezes.'],
};

function CampoSenha({ id, valor, onChange, erro, autoComplete }) {
  const [ver, setVer] = useState(false);
  return (
    <div className="relative">
      <input id={id} className={`${campoCls(erro)} pr-12`} type={ver ? 'text' : 'password'} autoComplete={autoComplete} value={valor} onChange={(e) => onChange(e.target.value)} />
      <button type="button" onClick={() => setVer(!ver)} aria-label={ver ? 'Esconder senha' : 'Mostrar senha'} className="absolute right-1 top-1 w-10 h-10 grid place-items-center text-[var(--text-muted)]">
        {ver ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

/**
 * @param {{ slug:string, motivo?:string, aberto?:boolean, inline?:boolean, onFechar?:()=>void, onPronto?:(conta)=>void, telefoneInicial?:string }} p
 */
export default function EntrarCliente({ slug, motivo, aberto = true, inline = false, onFechar, onPronto, telefoneInicial = '' }) {
  const [passo, setPasso] = useState('telefone');
  const [tokenTroca, setTokenTroca] = useState(null);
  const [telefone, setTelefone] = useState(mascara(telefoneInicial));
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [cad, setCad] = useState({ nome: '', email: '', dataNascimento: '', senha: '' });
  const [espera, setEspera] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(null);
  const [campos, setCampos] = useState([]);
  const codigoRef = useRef(null);

  useEffect(() => {
    if (espera <= 0) return undefined;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);
  useEffect(() => { if (passo === 'codigo' || passo === 'esqueci') codigoRef.current?.focus(); }, [passo]);

  if (!aberto) return null;

  const rodar = async (fn) => {
    setErro(null);
    setCampos([]);
    setCarregando(true);
    try {
      await fn();
    } catch (err) {
      setErro(err.response?.data?.erro || 'Algo deu errado. Tente de novo.');
      setCampos(err.response?.data?.campos || []);
    } finally {
      setCarregando(false);
    }
  };

  const pronto = (token, conta) => {
    salvarSessao(token, conta);
    onPronto?.(conta);
    onFechar?.();
  };

  const mandarCodigo = async (proximo) => {
    await contaApi.pedirCodigo(telefone, slug);
    setCodigo('');
    setEspera(60);
    setPasso(proximo);
  };

  const continuar = (e) => {
    e.preventDefault();
    if (telefone.replace(/\D/g, '').length < 10) { setErro('Digite o WhatsApp com DDD.'); setCampos(['telefone']); return; }
    rodar(async () => {
      const r = await contaApi.situacao(telefone);
      setPasso(r.data.temConta ? 'senha' : 'cadastro');
    });
  };

  const entrarSenha = (e) => {
    e.preventDefault();
    rodar(async () => {
      const r = await contaApi.login(telefone, senha, slug);
      pronto(r.data.token, r.data.conta);
    });
  };

  const criar = (e) => {
    e.preventDefault();
    const faltam = [];
    if (cad.nome.trim().length < 2) faltam.push('nome');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cad.email.trim())) faltam.push('email');
    if (cad.senha.length < 6) faltam.push('senha');
    if (faltam.length) { setCampos(faltam); setErro(faltam.includes('senha') && faltam.length === 1 ? 'A senha precisa de pelo menos 6 caracteres.' : 'Confira os campos destacados.'); return; }
    rodar(() => mandarCodigo('codigo'));
  };

  const confirmarCadastro = (e) => {
    e.preventDefault();
    rodar(async () => {
      const r = await contaApi.cadastrar({ telefone, codigo, slug, ...cad });
      pronto(r.data.token, r.data.conta);
    });
  };

  const confirmarEsqueci = (e) => {
    e.preventDefault();
    rodar(async () => {
      const r = await contaApi.entrar(telefone, codigo, slug);
      // Guarda o token so aqui: salvar a sessao agora faria a tela de fora
      // (loja/agenda) ver o cliente logado e fechar antes da senha nova.
      setTokenTroca(r.data.token);
      setSenha('');
      setPasso('novaSenha');
    });
  };

  const salvarNovaSenha = (e) => {
    e.preventDefault();
    if (senha.length < 6) { setErro('A senha precisa de pelo menos 6 caracteres.'); setCampos(['senha']); return; }
    rodar(async () => {
      const r = await contaApi.salvar({ senha }, tokenTroca);
      pronto(tokenTroca, r.data);
    });
  };

  const [titulo, subtituloFixo] = TITULOS[passo];
  const subtitulo = passo === 'telefone' && motivo ? motivo
    : passo === 'codigo' || passo === 'esqueci' ? `Mandamos 6 números pro WhatsApp ${telefone}.` : subtituloFixo;
  const errado = (c) => campos.includes(c);

  const reenviar = (
    <div className="flex justify-between text-sm">
      <button type="button" onClick={() => { setPasso(passo === 'codigo' ? 'cadastro' : 'senha'); setErro(null); }} className="min-h-11 text-[var(--text-secondary)]">Voltar</button>
      <button type="button" onClick={() => rodar(() => mandarCodigo(passo))} disabled={espera > 0 || carregando} className="min-h-11 font-semibold text-[var(--text-main)] disabled:text-[var(--text-muted)] disabled:font-normal">
        {espera > 0 ? `Reenviar em ${espera}s` : 'Reenviar código'}
      </button>
    </div>
  );

  const campoCodigo = (
    <input ref={codigoRef} className={`${campoCls(errado('codigo'))} text-center text-2xl tracking-[0.5em] font-semibold`} inputMode="numeric" autoComplete="one-time-code"
      aria-label="Código de 6 números" placeholder="••••••" value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))} />
  );

  const conteudo = (
    <>
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h2 id="entrar-titulo" className="text-lg font-semibold text-[var(--text-main)]">{titulo}</h2>
          {subtitulo && <p className="text-sm text-[var(--text-muted)] mt-0.5">{subtitulo}</p>}
        </div>
        {!inline && onFechar && (
          <button type="button" onClick={onFechar} aria-label="Fechar" className="w-10 h-10 -mr-2 -mt-1 grid place-items-center rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)]"><X size={20} /></button>
        )}
      </div>

      {passo !== 'telefone' && passo !== 'novaSenha' && (
        <div className="flex items-center justify-between rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2 text-sm">
          <span className="text-[var(--text-secondary)]">WhatsApp <strong className="text-[var(--text-main)]">{telefone}</strong></span>
          <button type="button" onClick={() => { setPasso('telefone'); setErro(null); setCampos([]); }} className="min-h-11 font-semibold text-[var(--text-main)]">Trocar</button>
        </div>
      )}

      {passo === 'telefone' && (
        <form onSubmit={continuar} className="space-y-3" noValidate>
          <div>
            <label className={rotuloCls} htmlFor="ec-tel">WhatsApp</label>
            <input id="ec-tel" className={campoCls(errado('telefone'))} type="tel" inputMode="tel" autoComplete="tel" placeholder="(62) 98123-4567" value={telefone} onChange={(e) => setTelefone(mascara(e.target.value))} />
          </div>
          <button type="submit" className={botaoCls} disabled={carregando}>{carregando && <Loader2 size={18} className="animate-spin" />} Continuar</button>
        </form>
      )}

      {passo === 'senha' && (
        <form onSubmit={entrarSenha} className="space-y-3" noValidate>
          <div>
            <label className={rotuloCls} htmlFor="ec-senha">Senha</label>
            <CampoSenha id="ec-senha" valor={senha} onChange={setSenha} erro={errado('senha')} autoComplete="current-password" />
          </div>
          <button type="submit" className={botaoCls} disabled={carregando || !senha}>{carregando && <Loader2 size={18} className="animate-spin" />} Entrar</button>
          <button type="button" onClick={() => rodar(() => mandarCodigo('esqueci'))} disabled={carregando} className="w-full min-h-11 text-sm font-semibold text-[var(--text-secondary)]">Esqueci a senha</button>
        </form>
      )}

      {passo === 'cadastro' && (
        <form onSubmit={criar} className="space-y-3" noValidate>
          <div>
            <label className={rotuloCls} htmlFor="ec-nome">Nome</label>
            <input id="ec-nome" className={campoCls(errado('nome'))} autoComplete="name" value={cad.nome} onChange={(e) => setCad({ ...cad, nome: e.target.value })} />
          </div>
          <div>
            <label className={rotuloCls} htmlFor="ec-email">E-mail</label>
            <input id="ec-email" className={campoCls(errado('email'))} type="email" autoComplete="email" placeholder="voce@email.com" value={cad.email} onChange={(e) => setCad({ ...cad, email: e.target.value })} />
          </div>
          <div>
            <label className={rotuloCls} htmlFor="ec-nasc">Data de nascimento <span className="font-normal text-[var(--text-muted)]">(opcional)</span></label>
            <input id="ec-nasc" className={campoCls(errado('dataNascimento'))} type="date" max={new Date().toLocaleDateString('en-CA')} value={cad.dataNascimento} onChange={(e) => setCad({ ...cad, dataNascimento: e.target.value })} />
            <span className="block text-xs text-[var(--text-muted)] mt-1">Pra ganhar presente no aniversário.</span>
          </div>
          <div>
            <label className={rotuloCls} htmlFor="ec-nova">Crie uma senha</label>
            <CampoSenha id="ec-nova" valor={cad.senha} onChange={(v) => setCad({ ...cad, senha: v })} erro={errado('senha')} autoComplete="new-password" />
            <span className="block text-xs text-[var(--text-muted)] mt-1">Pelo menos 6 caracteres.</span>
          </div>
          <button type="submit" className={botaoCls} disabled={carregando}>
            {carregando ? <Loader2 size={18} className="animate-spin" /> : <MessageCircle size={18} />} Criar conta
          </button>
          <p className="text-xs text-[var(--text-muted)] text-center">Mandamos um código no seu WhatsApp pra confirmar o número.</p>
        </form>
      )}

      {passo === 'codigo' && (
        <form onSubmit={confirmarCadastro} className="space-y-3" noValidate>
          {campoCodigo}
          <button type="submit" className={botaoCls} disabled={carregando || codigo.length !== 6}>{carregando && <Loader2 size={18} className="animate-spin" />} Confirmar e criar conta</button>
          {reenviar}
        </form>
      )}

      {passo === 'esqueci' && (
        <form onSubmit={confirmarEsqueci} className="space-y-3" noValidate>
          {campoCodigo}
          <button type="submit" className={botaoCls} disabled={carregando || codigo.length !== 6}>{carregando && <Loader2 size={18} className="animate-spin" />} Continuar</button>
          {reenviar}
        </form>
      )}

      {passo === 'novaSenha' && (
        <form onSubmit={salvarNovaSenha} className="space-y-3" noValidate>
          <CampoSenha id="ec-trocar" valor={senha} onChange={setSenha} erro={errado('senha')} autoComplete="new-password" />
          <button type="submit" className={botaoCls} disabled={carregando}>{carregando && <Loader2 size={18} className="animate-spin" />} Salvar senha</button>
        </form>
      )}

      {erro && <p role="alert" className="text-sm text-[var(--danger-text)]">{erro}</p>}
    </>
  );

  if (inline) {
    return <section aria-labelledby="entrar-titulo" className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4">{conteudo}</section>;
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="entrar-titulo">
      <div className="w-full sm:max-w-sm bg-[var(--bg-card)] rounded-t-3xl sm:rounded-3xl p-5 pb-7 space-y-4 max-h-[92vh] overflow-y-auto">{conteudo}</div>
    </div>
  );
}
