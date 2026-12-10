// Transportadoras da loja online (Melhor Envio): conectar a conta do lojista,
// escolher quais transportadoras/servicos aparecem pro cliente no checkout,
// de onde saem os pacotes e o pacote padrao (pra produto sem peso e medidas).
// O frete e pago com o saldo do lojista no Melhor Envio; o Sellergy nao guarda
// dinheiro de frete. A conta de cotacao e de compra roda no servidor.
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Truck, Loader2, AlertCircle, CheckCircle2, ExternalLink, Wallet, Settings2, MapPin, Package } from 'lucide-react';
import api from '../../services/api';
import { Button, Card, Input, useToast } from '../ui';
import ConfirmarAcao from '../conta/ConfirmarAcao';
import Modal, { RodapeModal } from '../Modal';
import LogoTransportadora from './LogoTransportadora';
import { erroDaApi, fmtBRL } from './util';

const ABAS = [{ v: 'transportadoras', t: 'Transportadoras' }, { v: 'remetente', t: 'De onde sai' }, { v: 'pacote', t: 'Pacote e prazo' }];
const txt = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
const REM_VAZIO = { nome: '', documento: '', telefone: '', email: '', cep: '', rua: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' };

function formDe(config, loja) {
  const o = loja?.origemEntrega || {};
  const r = config?.remetente || {};
  const p = config?.pacotePadrao || {};
  return {
    servicos: new Set(config?.servicos || []),
    remetente: { ...REM_VAZIO, nome: loja?.nomeLoja || '', cep: o.cep || '', rua: o.rua || '', numero: o.numero || '', bairro: o.bairro || '', cidade: o.cidade || '', uf: o.uf || '', ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ''])) },
    pacote: { pesoGramas: txt(p.pesoGramas), alturaCm: txt(p.alturaCm), larguraCm: txt(p.larguraCm), comprimentoCm: txt(p.comprimentoCm) },
    diasPostagem: txt(config?.diasPostagem ?? 1),
    declararValor: config ? config.declararValor !== false : true,
  };
}

export default function TransportadorasConfig({ loja, podeEditar }) {
  const toast = useToast();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [form, setForm] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [confirmar, setConfirmar] = useState(false);
  const [buscandoCep, setBuscandoCep] = useState(false);
  // A configuracao abre numa janela, em 3 abas, pra tela da loja nao virar um rolo sem fim.
  const [aberto, setAberto] = useState(false);
  const [aba, setAba] = useState('transportadoras');

  const aplicar = useCallback((d) => { setDados(d); setForm(formDe(d.config, loja)); setErro(null); }, [loja]);
  useEffect(() => {
    api.get('/frete/melhor-envio').then((r) => aplicar(r.data)).catch((e) => setErro(erroDaApi(e, 'Não deu pra carregar as transportadoras.')));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carrega uma vez
  }, []);

  if (erro) return <Card padding="md"><p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{erro}</p></Card>;
  if (!dados || !form) return <Card padding="md"><div className="grid place-items-center py-6"><Loader2 className="animate-spin text-[var(--text-muted)]" aria-label="Carregando" /></div></Card>;
  // Instalacao sem o aplicativo do Melhor Envio configurado.
  if (!dados.disponivel) {
    return <Card padding="md"><p className="flex items-start gap-2 text-sm text-[var(--text-secondary)]"><Truck size={18} className="mt-0.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />A entrega por envio ainda não foi liberada nesta conta. Fale com o suporte ou use a entrega própria por enquanto.</p></Card>;
  }

  const { conta } = dados;
  const conectada = conta.conectada === true;
  const desab = !podeEditar || !conectada;
  const rem = form.remetente;
  const mudarRem = (k, v) => setForm((f) => ({ ...f, remetente: { ...f.remetente, [k]: v } }));
  const mudarPacote = (k, v) => setForm((f) => ({ ...f, pacote: { ...f.pacote, [k]: v } }));
  const alternar = (ids, ligar) => setForm((f) => {
    const s = new Set(f.servicos);
    for (const id of ids) { if (ligar) s.add(id); else s.delete(id); }
    return { ...f, servicos: s };
  });

  const conectar = async () => {
    setOcupado('conectar');
    try {
      const r = await api.post('/frete/melhor-envio/conectar');
      // Vai pro Melhor Envio autorizar; a volta cai em /app/pedidos/melhor-envio.
      window.location.assign(r.data.url);
    } catch (e) {
      toast.error(erroDaApi(e, 'Não deu pra abrir o Melhor Envio agora.'));
      setOcupado(null);
    }
  };

  const desconectar = async () => {
    try {
      const r = await api.delete('/frete/melhor-envio');
      aplicar(r.data);
      toast.success('Conta desconectada. A loja parou de oferecer transportadora.');
      return true;
    } catch (e) {
      toast.error(erroDaApi(e));
      return false;
    }
  };

  const buscarCep = async (cep) => {
    const d = cep.replace(/\D/g, '');
    if (d.length !== 8) return;
    setBuscandoCep(true);
    try {
      const r = await api.get(`/publico/loja/cep/${d}`);
      if (r.data.encontrado) setForm((f) => ({ ...f, remetente: { ...f.remetente, rua: r.data.rua || f.remetente.rua, bairro: r.data.bairro || f.remetente.bairro, cidade: r.data.cidade, uf: r.data.uf } }));
    } catch { /* digita na mao */ } finally { setBuscandoCep(false); }
  };

  const salvar = async (e) => {
    e.preventDefault();
    setOcupado('salvar');
    try {
      const r = await api.put('/frete/melhor-envio/config', {
        servicos: [...form.servicos],
        remetente: rem,
        pacotePadrao: form.pacote,
        diasPostagem: form.diasPostagem,
        declararValor: form.declararValor,
      });
      aplicar(r.data);
      toast.success(form.servicos.size ? 'Transportadoras salvas. Já aparecem no checkout da loja.' : 'Salvo. Nenhuma transportadora ligada.');
      setAberto(false);
    } catch (err) {
      // Leva pra aba onde esta o que falta.
      if (err.response?.data?.campo === 'pacotePadrao') setAba('pacote');
      toast.error(erroDaApi(err));
    } finally {
      setOcupado(null);
    }
  };

  // O que esta salvo (o cartao mostra so o resumo; a edicao e na janela).
  const painelME = dados.teste ? 'https://app-sandbox.melhorenvio.com.br' : 'https://app.melhorenvio.com.br';
  const salvo = dados.config || {};
  const idsSalvos = new Set(salvo.servicos || []);
  const ligadas = dados.transportadoras.filter((t) => t.servicos.some((x) => idsSalvos.has(x.id)));
  const pp = salvo.pacotePadrao || {};
  const temPacote = pp.pesoGramas > 0 && pp.alturaCm > 0 && pp.larguraCm > 0 && pp.comprimentoCm > 0;
  const pendencias = [
    !ligadas.length && 'escolher as transportadoras',
    !salvo.remetente?.cep && 'informar de onde saem os pacotes',
    !temPacote && 'definir o pacote padrão',
  ].filter(Boolean);
  const abrir = (qual) => { setForm(formDe(dados.config, loja)); setAba(qual); setAberto(true); };
  const fechar = () => { setAberto(false); setForm(formDe(dados.config, loja)); };

  return (
    <Card padding="md">
      <div className="flex items-start gap-3">
        <Truck size={20} className="text-[var(--text-muted)] mt-0.5" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-[var(--text-main)]">Transportadoras</h2>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">Correios, Jadlog, Loggi e outras pelo Melhor Envio. O cliente escolhe no checkout e você imprime a etiqueta no pedido.</p>
        </div>
      </div>

      {/* Conta */}
      <section className="mt-4 rounded-xl bg-[var(--bg-subtle)] p-4">
        {conectada ? (
          <div className="flex flex-wrap items-center gap-3">
            <CheckCircle2 size={18} className="text-[var(--success)] shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-[180px]">
              <p className="text-sm font-semibold text-[var(--text-main)]">Conta conectada{dados.teste ? ' (ambiente de teste)' : ''}</p>
              <p className="text-xs text-[var(--text-muted)]">{[conta.contaNome, conta.contaEmail].filter(Boolean).join(' · ') || 'Melhor Envio'}</p>
            </div>
            {conta.saldo !== null && conta.saldo !== undefined && (
              <p className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)]"><Wallet size={15} aria-hidden="true" />Saldo pra etiquetas: <b className="tabular-nums text-[var(--text-main)]">{fmtBRL(conta.saldo)}</b></p>
            )}
            {podeEditar && <Button variant="ghost" size="sm" onClick={() => setConfirmar(true)}>Desconectar</Button>}
            {/* Atalhos pro painel do Melhor Envio: o saldo e posto la, nao aqui. */}
            <div className="basis-full flex flex-wrap gap-x-4 gap-y-1 pt-2 border-t border-[var(--border-subtle)]">
              <a href={`${painelME}/melhor-carteira`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 min-h-9 text-sm font-semibold text-[var(--primary)] hover:underline"><Wallet size={15} aria-hidden="true" />Colocar saldo<ExternalLink size={13} aria-hidden="true" /></a>
              <a href={painelME} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 min-h-9 text-sm font-semibold text-[var(--primary)] hover:underline">Abrir minha conta no Melhor Envio<ExternalLink size={13} aria-hidden="true" /></a>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[200px]">
              <p className="text-sm font-semibold text-[var(--text-main)]">{conta.reconectar ? 'A conexão venceu. Conecte de novo.' : 'Conecte sua conta do Melhor Envio'}</p>
              <p className="text-xs text-[var(--text-muted)]">A etiqueta é paga com o saldo da sua conta lá. Não tem conta? Crie na hora, é grátis.</p>
            </div>
            {podeEditar
              ? <Button icon={ExternalLink} loading={ocupado === 'conectar'} onClick={conectar} className="min-h-11">{conta.reconectar ? 'Conectar de novo' : 'Conectar Melhor Envio'}</Button>
              : <p className="text-xs text-[var(--text-muted)]">Só o dono ou um administrador conecta.</p>}
          </div>
        )}
      </section>

      {conectada && (
        <section className="mt-3 rounded-xl border border-[var(--border-main)] p-4 space-y-3">
          {pendencias.length > 0 && (
            <p role="status" className="m-0 flex items-start gap-2 rounded-lg bg-[var(--warning-soft)] px-3 py-2 text-[13px] text-[var(--warning-text)]">
              <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />Falta {pendencias.join(', ')}. Sem isso a loja não oferece o envio.
            </p>
          )}
          <div className="flex items-start gap-2.5 text-sm">
            <Truck size={16} className="mt-0.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="m-0 font-semibold text-[var(--text-main)]">{ligadas.length ? `${ligadas.length} ${ligadas.length === 1 ? 'transportadora ligada' : 'transportadoras ligadas'}` : 'Nenhuma transportadora ligada'}</p>
              {ligadas.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {ligadas.map((t) => <LogoTransportadora key={t.id} logo={t.logo} nome={t.nome} className="w-12 h-8" />)}
                </div>
              )}
            </div>
          </div>
          <p className="m-0 flex items-start gap-2.5 text-sm text-[var(--text-secondary)]">
            <MapPin size={16} className="mt-0.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            {salvo.remetente?.cep ? `Sai de ${[salvo.remetente.cidade, salvo.remetente.uf].filter(Boolean).join('/')} · CEP ${salvo.remetente.cep}` : 'Endereço de saída não informado'}
          </p>
          <p className="m-0 flex items-start gap-2.5 text-sm text-[var(--text-secondary)]">
            <Package size={16} className="mt-0.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            {temPacote ? `Pacote padrão: ${salvo.pacotePadrao.pesoGramas} g · ${[salvo.pacotePadrao.alturaCm, salvo.pacotePadrao.larguraCm, salvo.pacotePadrao.comprimentoCm].join(' x ')} cm` : 'Pacote padrão não definido'}
          </p>
          <Button icon={Settings2} variant={pendencias.length ? 'primary' : 'secondary'} className="min-h-11" onClick={() => abrir(!ligadas.length ? 'transportadoras' : !salvo.remetente?.cep ? 'remetente' : !temPacote ? 'pacote' : 'transportadoras')}>
            {podeEditar ? 'Configurar transportadoras' : 'Ver configuração'}
          </Button>
          {!loja.aceitaEntrega && <p className="m-0 text-xs text-[var(--warning-text)]">A opção “Entrega” está desligada na loja: ligue pra transportadora aparecer no checkout.</p>}
        </section>
      )}

      <Modal isOpen={aberto} onClose={fechar} title="Transportadoras" description="Vale pra loja online. O frete é cotado na hora, pelo CEP do cliente." size="xl">
        <div role="tablist" aria-label="Configuração das transportadoras" className="inline-flex flex-wrap gap-1 p-1 mb-3 bg-[var(--bg-subtle)] rounded-xl">
          {ABAS.map((a) => (
            <button key={a.v} type="button" role="tab" aria-selected={aba === a.v} onClick={() => setAba(a.v)}
              className={clsx('min-h-10 px-3.5 rounded-lg text-sm font-semibold', aba === a.v ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-muted)]')}>
              {a.t}
            </button>
          ))}
        </div>
        <form id="form-transportadoras" onSubmit={salvar}>
          <fieldset disabled={desab} className="border-0 p-0 m-0">
            {aba === 'transportadoras' && (
              <>
            {/* Transportadoras */}
            <section className="rounded-xl bg-[var(--bg-subtle)] p-4 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-main)]">Quais você usa</h3>
                <p className="text-xs text-[var(--text-muted)]">Só as ligadas aparecem pro cliente, com a logo, o preço e o prazo de cada uma.</p>
              </div>
              {dados.transportadoras.length === 0 && <p className="text-sm text-[var(--text-muted)]">Não deu pra buscar a lista agora. Recarregue a página em instantes.</p>}
              <ul className="m-0 p-0 list-none grid sm:grid-cols-2 gap-2">
                {dados.transportadoras.map((t) => {
                  const ids = t.servicos.map((s) => s.id);
                  const ligados = ids.filter((id) => form.servicos.has(id)).length;
                  return (
                    <li key={t.id} className={clsx('rounded-xl border bg-[var(--bg-card)] p-3', ligados ? 'border-[var(--primary)]' : 'border-[var(--border-main)]')}>
                      <label className="flex items-center gap-3 cursor-pointer min-h-11">
                        <input type="checkbox" className="w-4 h-4" checked={ligados === ids.length} ref={(el) => { if (el) el.indeterminate = ligados > 0 && ligados < ids.length; }} onChange={(e) => alternar(ids, e.target.checked)} aria-label={`Usar ${t.nome}`} />
                        <LogoTransportadora logo={t.logo} nome={t.nome} className="w-16 h-10" />
                        <span className="text-sm font-semibold text-[var(--text-main)]">{t.nome}</span>
                      </label>
                      <div className="mt-2 flex flex-wrap gap-1.5 pl-7">
                        {t.servicos.map((s) => (
                          <label key={s.id} className={clsx('inline-flex items-center gap-1.5 min-h-8 px-2.5 rounded-full border text-xs cursor-pointer', form.servicos.has(s.id) ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)] font-semibold' : 'border-[var(--border-main)] text-[var(--text-secondary)]')}>
                            <input type="checkbox" className="sr-only" checked={form.servicos.has(s.id)} onChange={(e) => alternar([s.id], e.target.checked)} />
                            {s.nome}
                          </label>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
              </>
            )}
            {aba === 'remetente' && (
              <>
            {/* Remetente */}
            <section className="rounded-xl bg-[var(--bg-subtle)] p-4 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-main)]">De onde saem os pacotes</h3>
                <p className="text-xs text-[var(--text-muted)]">Vai na etiqueta como remetente e é a origem da cotação.</p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <Input label="Nome de quem envia" value={rem.nome} onChange={(e) => mudarRem('nome', e.target.value)} maxLength={80} />
                <Input label="CPF ou CNPJ" inputMode="numeric" value={rem.documento} onChange={(e) => mudarRem('documento', e.target.value)} maxLength={18} hint="A transportadora exige na declaração de conteúdo." />
                <Input label="Telefone com DDD" inputMode="tel" value={rem.telefone} onChange={(e) => mudarRem('telefone', e.target.value)} maxLength={16} />
                <Input label="E-mail (opcional)" type="email" value={rem.email} onChange={(e) => mudarRem('email', e.target.value)} maxLength={120} />
                <Input label="CEP" inputMode="numeric" placeholder="00000-000" value={rem.cep} hint={buscandoCep ? 'Buscando…' : undefined} onChange={(e) => { mudarRem('cep', e.target.value); buscarCep(e.target.value); }} maxLength={9} />
                <Input label="Rua" value={rem.rua} onChange={(e) => mudarRem('rua', e.target.value)} maxLength={120} />
                <Input label="Número" value={rem.numero} onChange={(e) => mudarRem('numero', e.target.value)} maxLength={20} />
                <Input label="Complemento (opcional)" value={rem.complemento} onChange={(e) => mudarRem('complemento', e.target.value)} maxLength={60} />
                <Input label="Bairro" value={rem.bairro} onChange={(e) => mudarRem('bairro', e.target.value)} maxLength={80} />
                <div className="grid grid-cols-[1fr_5rem] gap-3">
                  <Input label="Cidade" value={rem.cidade} onChange={(e) => mudarRem('cidade', e.target.value)} maxLength={80} />
                  <Input label="UF" value={rem.uf} onChange={(e) => mudarRem('uf', e.target.value.toUpperCase())} maxLength={2} />
                </div>
              </div>
            </section>
              </>
            )}
            {aba === 'pacote' && (
              <>
            {/* Pacote padrao */}
            <section className="rounded-xl bg-[var(--bg-subtle)] p-4 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-main)]">Pacote padrão</h3>
                <p className="text-xs text-[var(--text-muted)]">Obrigatório. Vale pro produto que não tem peso e medidas próprios no cadastro (Estoque › editar).</p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Input label="Peso (g)" inputMode="numeric" placeholder="300" value={form.pacote.pesoGramas} onChange={(e) => mudarPacote('pesoGramas', e.target.value)} />
                <Input label="Altura (cm)" inputMode="decimal" placeholder="4" value={form.pacote.alturaCm} onChange={(e) => mudarPacote('alturaCm', e.target.value)} />
                <Input label="Largura (cm)" inputMode="decimal" placeholder="12" value={form.pacote.larguraCm} onChange={(e) => mudarPacote('larguraCm', e.target.value)} />
                <Input label="Comprimento (cm)" inputMode="decimal" placeholder="17" value={form.pacote.comprimentoCm} onChange={(e) => mudarPacote('comprimentoCm', e.target.value)} />
              </div>
              <div className="grid sm:grid-cols-2 gap-3 items-end">
                <Input label="Dias pra postar" inputMode="numeric" value={form.diasPostagem} onChange={(e) => setForm((f) => ({ ...f, diasPostagem: e.target.value }))} hint="Somados ao prazo que o cliente vê." />
                <label className="flex items-start gap-2.5 min-h-11 text-sm text-[var(--text-main)] cursor-pointer">
                  <input type="checkbox" className="mt-1 w-4 h-4" checked={form.declararValor} onChange={(e) => setForm((f) => ({ ...f, declararValor: e.target.checked }))} />
                  <span>Declarar o valor dos produtos<span className="block text-xs text-[var(--text-muted)]">Cobre extravio até o valor do pedido. Deixa o frete um pouco mais caro.</span></span>
                </label>
              </div>
            </section>
              </>
            )}
          </fieldset>
        </form>
        <RodapeModal>
          <Button variant="secondary" type="button" onClick={fechar}>{podeEditar ? 'Cancelar' : 'Fechar'}</Button>
          {podeEditar && <Button variant="primary" type="submit" form="form-transportadoras" loading={ocupado === 'salvar'}>Salvar</Button>}
        </RodapeModal>
      </Modal>

      <ConfirmarAcao
        isOpen={confirmar}
        onClose={() => setConfirmar(false)}
        titulo="Desconectar o Melhor Envio"
        rotuloConfirmar="Desconectar"
        onConfirmar={async () => { const ok = await desconectar(); if (ok) setConfirmar(false); return ok; }}
      >
        <p className="text-sm text-[var(--text-secondary)]">A loja para de oferecer transportadora no checkout e você não consegue comprar nem imprimir etiquetas por aqui até conectar de novo. Os pedidos já feitos continuam no quadro.</p>
      </ConfirmarAcao>
    </Card>
  );
}
