// Frete da ENTREGA DA LOJA (motoboy ou o proprio lojista):
// - na cidade: valor fixo ou por distancia (faixas de km);
// - frete gratis acima de um valor.
// Fora da cidade o envio e por transportadora (TransportadorasConfig.jsx): a
// tabela manual de valores por regiao saiu.
// A conta e feita no servidor (pedidos/frete.js). Um botao salva tudo.
import { useState } from 'react';
import clsx from 'clsx';
import { Bike, Plus, Trash2, MapPin } from 'lucide-react';
import api from '../../services/api';
import { Button, Card, Input } from '../ui';
import { UFS } from '../../utils/freteRegioes';

const num = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
const paraNum = (v) => (String(v ?? '').trim() === '' ? null : Number(String(v).replace(/\./g, '').replace(',', '.')));
const FAIXAS_EXEMPLO = [{ ateKm: '5', valor: '' }, { ateKm: '10', valor: '' }, { ateKm: '20', valor: '' }];
const nomeModo = { FIXO: 'valor fixo', DISTANCIA: 'por distância' };

// Cidade onde vale a entrega da loja (fora dela, so transportadora).
function cidadeInicial(loja) {
  const r = loja.freteRegioes;
  const o = loja.origemEntrega || {};
  return { cidade: r?.cidade || o.cidade || '', uf: r?.uf || o.uf || '' };
}

// soGratis: a loja entrega por envio (transportadoras); daqui so vale o frete gratis.
export default function FreteConfig({ loja, salvar, salvando, podeEditar, soGratis = false }) {
  const [modo, setModo] = useState(loja.freteModo || 'FIXO');
  const [fixo, setFixo] = useState(num(loja.freteEntrega));
  const [faixas, setFaixas] = useState(loja.freteFaixas?.length ? loja.freteFaixas.map((f) => ({ ateKm: num(f.ateKm), valor: num(f.valor) })) : FAIXAS_EXEMPLO);
  const o = loja.origemEntrega || {};
  const [origem, setOrigem] = useState({ cep: o.cep || '', rua: o.rua || '', numero: o.numero || '', bairro: o.bairro || '', cidade: o.cidade || '', uf: o.uf || '' });
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [reg, setReg] = useState(() => cidadeInicial(loja));
  const [gratis, setGratis] = useState(num(loja.freteGratisAcima));
  const desab = !podeEditar || !loja.aceitaEntrega;
  const modoSalvo = loja.freteModo || 'FIXO';

  const buscarCep = async (cep) => {
    const d = cep.replace(/\D/g, '');
    if (d.length !== 8 || !loja.slug) return;
    setBuscandoCep(true);
    try {
      const r = await api.get(`/publico/loja/cep/${d}`);
      if (r.data.encontrado) {
        setOrigem((x) => ({ ...x, rua: r.data.rua || x.rua, bairro: r.data.bairro || x.bairro, cidade: r.data.cidade, uf: r.data.uf }));
        setReg((x) => (x.cidade ? x : { ...x, cidade: r.data.cidade, uf: r.data.uf }));
      }
    } catch { /* digita na mao */ } finally { setBuscandoCep(false); }
  };

  const mudarFaixa = (i, campo, v) => setFaixas((l) => l.map((f, j) => (j === i ? { ...f, [campo]: v } : f)));
  const enviar = (e) => {
    e.preventDefault();
    if (soGratis) { salvar({ freteGratisAcima: paraNum(gratis) }); return; }
    const corpo = {
      freteModo: modo,
      freteGratisAcima: paraNum(gratis),
      // So a cidade da loja: com ela, a entrega propria vale so la dentro.
      freteRegioes: { ativo: Boolean(reg.cidade.trim() && reg.uf), cidade: reg.cidade, uf: reg.uf },
    };
    if (modo === 'FIXO') corpo.freteEntrega = paraNum(fixo);
    else {
      corpo.freteFaixas = faixas.filter((f) => f.ateKm !== '' || f.valor !== '');
      corpo.origemEntrega = { ...origem, cep: origem.cep.replace(/\D/g, '') };
    }
    salvar(corpo);
  };

  const ordenadas = [...faixas].filter((f) => f.ateKm).sort((a, b) => Number(a.ateKm.replace(',', '.')) - Number(b.ateKm.replace(',', '.')));

  return (
    <Card padding="md">
      <div className="flex items-start gap-3">
        <Bike size={20} className="text-[var(--text-muted)] mt-0.5" />
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-[var(--text-main)]">Frete da entrega</h2>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">{!loja.aceitaEntrega ? 'Ligue "Entrega" ao lado para configurar.' : soGratis ? 'O valor e o prazo vêm das transportadoras, pelo CEP do cliente.' : 'O cliente vê o valor pelo endereço, antes de fechar o pedido.'}</p>
        </div>
      </div>

      <form onSubmit={enviar} className="mt-4 space-y-3">
        <fieldset disabled={desab} className="space-y-3 border-0 p-0 m-0">
          {/* Na cidade */}
          {!soGratis && <section className="rounded-xl bg-[var(--bg-subtle)] p-4 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-main)]">Na sua cidade</h3>
              <p className="text-xs text-[var(--text-muted)]">Motoboy ou você mesmo.</p>
            </div>
            <div className="grid grid-cols-[1fr_80px] gap-2 max-w-sm">
              <Input label="Cidade da loja" value={reg.cidade} onChange={(e) => setReg((x) => ({ ...x, cidade: e.target.value }))} placeholder="São Paulo" hint="A entrega da loja vale só nela." />
              <label className="flex flex-col gap-1 text-sm font-medium text-[var(--text-main)]">
                UF
                <select value={reg.uf} onChange={(e) => setReg((x) => ({ ...x, uf: e.target.value }))} className="h-11 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-2 text-sm">
                  <option value="">—</option>
                  {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </label>
            </div>
            <div role="radiogroup" aria-label="Como cobrar o frete na cidade" className="grid grid-cols-2 gap-2">
              {[{ v: 'FIXO', t: 'Valor fixo', d: 'O mesmo pra qualquer endereço.' }, { v: 'DISTANCIA', t: 'Por distância', d: 'Por faixas de km, de carro.' }].map((m) => (
                <button key={m.v} type="button" role="radio" aria-checked={modo === m.v} onClick={() => setModo(m.v)}
                  className={clsx('text-left p-3 rounded-xl border bg-[var(--bg-card)]', modo === m.v ? 'border-[var(--primary)] ring-1 ring-[var(--primary)]' : 'border-[var(--border-main)]')}>
                  <span className="flex items-center gap-2 text-sm font-semibold text-[var(--text-main)]">{m.t}{m.v === modoSalvo && loja.aceitaEntrega && <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary)]">Em uso</span>}</span>
                  <span className="block text-xs text-[var(--text-muted)]">{m.d}</span>
                </button>
              ))}
            </div>
            {modo !== modoSalvo && (
              <p role="status" className="m-0 rounded-lg bg-[var(--warning-bg,#FFF4DF)] px-3 py-2 text-[13px] text-[var(--warning-text,#9A5B00)]">
                Hoje a loja cobra {nomeModo[modoSalvo]}. Ao salvar, passa a cobrar {nomeModo[modo]} e o {nomeModo[modoSalvo]} fica desligado.
              </p>
            )}

            {modo === 'FIXO' ? (
              <Input label="Frete (R$)" inputMode="decimal" placeholder="0,00 = grátis" value={fixo} onChange={(e) => setFixo(e.target.value)} hint="Valor por pedido." />
            ) : (
              <>
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-[var(--text-main)]">Faixas</p>
                  {faixas.map((f, i) => (
                    <div key={i} className="flex items-end gap-2">
                      <Input label={i === 0 ? 'Até (km)' : undefined} aria-label={`Faixa ${i + 1}: até quantos km`} inputMode="decimal" placeholder="10" value={f.ateKm} onChange={(e) => mudarFaixa(i, 'ateKm', e.target.value)} />
                      <Input label={i === 0 ? 'Valor (R$)' : undefined} aria-label={`Faixa ${i + 1}: valor`} inputMode="decimal" placeholder="0,00" value={f.valor} onChange={(e) => mudarFaixa(i, 'valor', e.target.value)} />
                      <button type="button" onClick={() => setFaixas((l) => l.filter((_, j) => j !== i))} disabled={faixas.length <= 1} aria-label={`Tirar faixa ${i + 1}`}
                        className="w-11 h-11 shrink-0 grid place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-card)] disabled:opacity-30"><Trash2 size={16} /></button>
                    </div>
                  ))}
                  {faixas.length < 10 && <Button type="button" variant="ghost" size="sm" icon={Plus} onClick={() => setFaixas((l) => [...l, { ateKm: '', valor: '' }])}>Adicionar faixa</Button>}
                  {ordenadas.length > 0 && (
                    <p className="text-xs text-[var(--text-muted)]">
                      {ordenadas.map((f, i) => `${i === 0 ? 'até' : `de ${ordenadas[i - 1].ateKm} a`} ${f.ateKm} km: R$ ${f.valor || '0'}`).join(' · ')} · {`acima de ${ordenadas[ordenadas.length - 1].ateKm} km não entrega.`}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5"><MapPin size={14} /> De onde saem as entregas</p>
                  {o.lat && <p className="text-xs text-[var(--success-text,var(--text-muted))]">Endereço encontrado no mapa.</p>}
                  <div className="grid grid-cols-[140px_1fr] gap-2">
                    <Input label="CEP" inputMode="numeric" placeholder="00000-000" value={origem.cep} hint={buscandoCep ? 'Buscando…' : undefined}
                      onChange={(e) => { const c = e.target.value.replace(/\D/g, '').slice(0, 8); setOrigem((x) => ({ ...x, cep: c })); if (c.length === 8) buscarCep(c); }} />
                    <Input label="Rua" value={origem.rua} onChange={(e) => setOrigem((x) => ({ ...x, rua: e.target.value }))} />
                  </div>
                  <div className="grid grid-cols-[100px_1fr_1fr_64px] gap-2">
                    <Input label="Número" value={origem.numero} onChange={(e) => setOrigem((x) => ({ ...x, numero: e.target.value }))} />
                    <Input label="Bairro" value={origem.bairro} onChange={(e) => setOrigem((x) => ({ ...x, bairro: e.target.value }))} />
                    <Input label="Cidade" value={origem.cidade} onChange={(e) => setOrigem((x) => ({ ...x, cidade: e.target.value }))} />
                    <Input label="UF" maxLength={2} value={origem.uf} onChange={(e) => setOrigem((x) => ({ ...x, uf: e.target.value.toUpperCase() }))} />
                  </div>
                </div>
              </>
            )}
          </section>}

          {/* Frete gratis */}
          <section className="rounded-xl bg-[var(--bg-subtle)] p-4 flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[200px]">
              <h3 className="text-sm font-semibold text-[var(--text-main)]">Frete grátis</h3>
              <p className="text-xs text-[var(--text-muted)]">{soGratis ? 'Quando os produtos somam pelo menos esse valor, a opção de envio mais barata sai grátis pro cliente (a loja paga a etiqueta). Vazio = sem frete grátis.' : 'Quando os produtos somam pelo menos esse valor. Vazio = sem frete grátis.'}</p>
            </div>
            <div className="w-40"><Input aria-label="Frete grátis acima de" label="Acima de (R$)" inputMode="decimal" placeholder="299,00" value={gratis} onChange={(e) => setGratis(e.target.value)} /></div>
          </section>
        </fieldset>
        {podeEditar && loja.aceitaEntrega && (
          <Button type="submit" variant="primary" loading={salvando} className="min-h-11">{soGratis ? 'Salvar frete grátis' : modo !== modoSalvo ? `Salvar e usar ${nomeModo[modo]}` : 'Salvar frete'}</Button>
        )}
      </form>
    </Card>
  );
}
