// Janela "Entrar" do cliente final: WhatsApp -> codigo de 6 digitos -> (1a vez)
// nome, aniversario e e-mail. Sem senha. Usada na loja, na agenda e em /conta.
import { useEffect, useRef, useState } from 'react';
import { X, MessageCircle, Loader2 } from 'lucide-react';
import { contaApi, salvarSessao, atualizarConta } from '../../services/contaCliente';

const mascara = (v) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
};

const campoCls = 'w-full h-12 px-3.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-base text-[var(--text-main)]';
const botaoCls = 'w-full h-12 rounded-xl bg-[var(--primary)] text-[var(--text-on-primary)] text-[15px] font-semibold disabled:opacity-60 inline-flex items-center justify-center gap-2';

/**
 * @param {{ slug:string, motivo?:string, aberto:boolean, onFechar:()=>void, onPronto?:(conta)=>void, telefoneInicial?:string }} p
 */
export default function EntrarCliente({ slug, motivo, aberto, onFechar, onPronto, telefoneInicial = '' }) {
  const [passo, setPasso] = useState('telefone');
  const [telefone, setTelefone] = useState(mascara(telefoneInicial));
  const [codigo, setCodigo] = useState('');
  const [perfil, setPerfil] = useState({ nome: '', dataNascimento: '', email: '', lembretes: true });
  const [espera, setEspera] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(null);
  const codigoRef = useRef(null);

  useEffect(() => {
    if (espera <= 0) return undefined;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  useEffect(() => { if (passo === 'codigo') codigoRef.current?.focus(); }, [passo]);

  if (!aberto) return null;

  const pedir = async (e) => {
    e?.preventDefault();
    setErro(null);
    if (telefone.replace(/\D/g, '').length < 10) { setErro('Digite o WhatsApp com DDD.'); return; }
    setCarregando(true);
    try {
      await contaApi.pedirCodigo(telefone, slug);
      setPasso('codigo');
      setEspera(60);
    } catch (err) {
      setErro(err.response?.data?.erro || 'Não deu pra mandar o código. Tente de novo.');
    } finally {
      setCarregando(false);
    }
  };

  const confirmar = async (e) => {
    e?.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      const r = await contaApi.entrar(telefone, codigo, slug);
      salvarSessao(r.data.token, r.data.conta);
      if (r.data.conta.completa) { onPronto?.(r.data.conta); onFechar(); return; }
      setPerfil((p) => ({ ...p, nome: r.data.conta.nome || '', dataNascimento: r.data.conta.dataNascimento || '', email: r.data.conta.email || '' }));
      setPasso('perfil');
    } catch (err) {
      setErro(err.response?.data?.erro || 'Não deu pra entrar. Tente de novo.');
    } finally {
      setCarregando(false);
    }
  };

  const salvarPerfil = async (e) => {
    e.preventDefault();
    setErro(null);
    if (perfil.nome.trim().length < 2) { setErro('Diga seu nome.'); return; }
    setCarregando(true);
    try {
      const r = await contaApi.salvar(perfil);
      atualizarConta(r.data);
      onPronto?.(r.data);
      onFechar();
    } catch (err) {
      setErro(err.response?.data?.erro || 'Não deu pra salvar. Tente de novo.');
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="entrar-titulo">
      <div className="w-full sm:max-w-sm bg-[var(--bg-card)] rounded-t-3xl sm:rounded-3xl p-5 pb-7 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <h2 id="entrar-titulo" className="text-lg font-semibold text-[var(--text-main)]">
              {passo === 'perfil' ? 'Quase lá' : passo === 'codigo' ? 'Digite o código' : 'Entre com seu WhatsApp'}
            </h2>
            <p className="text-sm text-[var(--text-muted)] mt-0.5">
              {passo === 'perfil' ? 'Só na primeira vez. Vale em todas as lojas e agendas Sellergy.'
                : passo === 'codigo' ? `Mandamos 6 números pro WhatsApp ${telefone}.`
                  : (motivo || 'Sem senha: mandamos um código no seu WhatsApp.')}
            </p>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="w-10 h-10 -mr-2 -mt-1 grid place-items-center rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)]"><X size={20} /></button>
        </div>

        {passo === 'telefone' && (
          <form onSubmit={pedir} className="space-y-3">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]" htmlFor="ec-tel">WhatsApp</label>
            <input id="ec-tel" className={campoCls} type="tel" inputMode="tel" autoComplete="tel" placeholder="(62) 98123-4567" value={telefone} onChange={(e) => setTelefone(mascara(e.target.value))} />
            <button type="submit" className={botaoCls} disabled={carregando}>
              {carregando ? <Loader2 size={18} className="animate-spin" /> : <MessageCircle size={18} />} Receber código
            </button>
          </form>
        )}

        {passo === 'codigo' && (
          <form onSubmit={confirmar} className="space-y-3">
            <input
              ref={codigoRef}
              className={`${campoCls} text-center text-2xl tracking-[0.5em] font-semibold`}
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="Código de 6 números"
              placeholder="••••••"
              value={codigo}
              onChange={(e) => { const c = e.target.value.replace(/\D/g, '').slice(0, 6); setCodigo(c); }}
            />
            <button type="submit" className={botaoCls} disabled={carregando || codigo.length !== 6}>
              {carregando && <Loader2 size={18} className="animate-spin" />} Entrar
            </button>
            <div className="flex justify-between text-sm">
              <button type="button" onClick={() => { setPasso('telefone'); setCodigo(''); }} className="min-h-11 text-[var(--text-secondary)]">Trocar número</button>
              <button type="button" onClick={pedir} disabled={espera > 0 || carregando} className="min-h-11 font-semibold text-[var(--text-main)] disabled:text-[var(--text-muted)] disabled:font-normal">
                {espera > 0 ? `Reenviar em ${espera}s` : 'Reenviar código'}
              </button>
            </div>
          </form>
        )}

        {passo === 'perfil' && (
          <form onSubmit={salvarPerfil} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1" htmlFor="ec-nome">Nome</label>
              <input id="ec-nome" className={campoCls} autoComplete="name" value={perfil.nome} onChange={(e) => setPerfil({ ...perfil, nome: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1" htmlFor="ec-nasc">Data de nascimento</label>
              <input id="ec-nasc" className={campoCls} type="date" max={new Date().toLocaleDateString('en-CA')} value={perfil.dataNascimento} onChange={(e) => setPerfil({ ...perfil, dataNascimento: e.target.value })} />
              <span className="block text-xs text-[var(--text-muted)] mt-1">Pra você ganhar presente no aniversário.</span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1" htmlFor="ec-email">E-mail <span className="font-normal text-[var(--text-muted)]">(opcional)</span></label>
              <input id="ec-email" className={campoCls} type="email" autoComplete="email" placeholder="voce@email.com" value={perfil.email} onChange={(e) => setPerfil({ ...perfil, email: e.target.value })} />
            </div>
            <label className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
              <input type="checkbox" className="mt-1" checked={perfil.lembretes} onChange={(e) => setPerfil({ ...perfil, lembretes: e.target.checked })} />
              Quero lembretes dos meus horários e pedidos
            </label>
            <button type="submit" className={botaoCls} disabled={carregando}>
              {carregando && <Loader2 size={18} className="animate-spin" />} Salvar
            </button>
          </form>
        )}

        {erro && <p role="alert" className="text-sm text-[var(--danger-text)]">{erro}</p>}
      </div>
    </div>
  );
}
