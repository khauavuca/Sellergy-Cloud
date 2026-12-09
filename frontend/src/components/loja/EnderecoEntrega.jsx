// Endereço de entrega da loja online, por partes. O CEP preenche rua, bairro,
// cidade e UF (ViaCEP pela API); CEP não encontrado libera tudo pra digitar.
// Sem número (marcando a caixa ou digitando "SN"/"sem") pede quadra e lote.
import { useState } from 'react';
import api from '../../services/api';
import { Input } from '../ui';

const SEM_NUMERO = /^(s\/?n|sem( n[uú]mero)?)$/i;

const mascaraCep = (v) => {
  const d = String(v || '').replace(/\D/g, '').slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

export default function EnderecoEntrega({ valor, onChange, campos = [] }) {
  const [busca, setBusca] = useState({ estado: 'nada' }); // nada | buscando | achou | naoAchou
  const set = (mudanca) => onChange({ ...valor, ...mudanca });
  const erro = (c, texto) => (campos.includes(c) ? texto : undefined);

  const buscarCep = async (cepMascarado) => {
    const cep = cepMascarado.replace(/\D/g, '');
    if (cep.length !== 8) return;
    setBusca({ estado: 'buscando' });
    try {
      const r = await api.get(`/publico/loja/cep/${cep}`);
      if (r.data.encontrado) {
        onChange({ ...valor, cep: cepMascarado, rua: r.data.rua || valor.rua, bairro: r.data.bairro || valor.bairro, cidade: r.data.cidade, uf: r.data.uf });
        setBusca({ estado: 'achou', semRua: !r.data.rua });
      } else {
        setBusca({ estado: 'naoAchou', indisponivel: r.data.indisponivel });
      }
    } catch {
      setBusca({ estado: 'naoAchou', indisponivel: true });
    }
  };

  const alterarNumero = (texto) => {
    if (SEM_NUMERO.test(texto.trim())) set({ numero: '', semNumero: true });
    else set({ numero: texto });
  };

  // Cidade/UF vindas do CEP ficam travadas (rua e bairro podem ser ajustados).
  const cidadeTravada = busca.estado === 'achou';

  return (
    <fieldset className="space-y-3 border-0 p-0 m-0">
      <legend className="text-sm font-semibold text-[var(--text-main)] mb-2">Endereço de entrega</legend>

      <Input
        label="CEP" aria-label="CEP" inputMode="numeric" placeholder="00000-000" autoComplete="postal-code"
        value={valor.cep}
        onChange={(e) => {
          const cep = mascaraCep(e.target.value);
          set({ cep });
          if (cep.replace(/\D/g, '').length === 8) buscarCep(cep);
          else if (busca.estado !== 'nada') setBusca({ estado: 'nada' });
        }}
        hint={busca.estado === 'buscando' ? 'Buscando o endereço…'
          : busca.estado === 'naoAchou' ? (busca.indisponivel ? 'Não deu pra buscar o CEP agora. Preencha o endereço abaixo.' : 'CEP não encontrado. Preencha o endereço abaixo.')
            : undefined}
        error={erro('cep', 'Digite o CEP com 8 números.')}
        required
      />

      <Input label="Rua / avenida" aria-label="Rua" autoComplete="address-line1" value={valor.rua}
        onChange={(e) => set({ rua: e.target.value })} error={erro('rua', 'Digite a rua.')} required />

      <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
        <Input label="Número" aria-label="Número" inputMode="text" placeholder={valor.semNumero ? 'Sem número' : 'Ex.: 120'}
          value={valor.semNumero ? '' : valor.numero} disabled={valor.semNumero}
          onChange={(e) => alterarNumero(e.target.value)} error={erro('numero', 'Digite o número ou marque "Sem número".')} required={!valor.semNumero} />
        <label className="flex items-center gap-2 min-h-11 text-sm text-[var(--text-secondary)] cursor-pointer select-none">
          <input type="checkbox" checked={valor.semNumero} onChange={(e) => set({ semNumero: e.target.checked, numero: '' })} />
          Sem número
        </label>
      </div>

      {valor.semNumero && (
        <div className="grid grid-cols-2 gap-3">
          <Input label="Quadra" aria-label="Quadra" value={valor.quadra} onChange={(e) => set({ quadra: e.target.value })} error={erro('quadra', 'Digite a quadra.')} required />
          <Input label="Lote" aria-label="Lote" value={valor.lote} onChange={(e) => set({ lote: e.target.value })} error={erro('lote', 'Digite o lote.')} required />
        </div>
      )}

      <Input label="Complemento (opcional)" aria-label="Complemento" placeholder="Apto, bloco, casa…" autoComplete="address-line2"
        value={valor.complemento} onChange={(e) => set({ complemento: e.target.value })} />

      <Input label="Bairro" aria-label="Bairro" value={valor.bairro} onChange={(e) => set({ bairro: e.target.value })} error={erro('bairro', 'Digite o bairro.')} required />

      <div className="grid grid-cols-[1fr_88px] gap-3">
        <Input label="Cidade" aria-label="Cidade" autoComplete="address-level2" value={valor.cidade} disabled={cidadeTravada}
          onChange={(e) => set({ cidade: e.target.value })} error={erro('cidade', 'Digite a cidade.')} required />
        <Input label="UF" aria-label="Estado (UF)" placeholder="GO" maxLength={2} autoComplete="address-level1" value={valor.uf} disabled={cidadeTravada}
          onChange={(e) => set({ uf: e.target.value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 2) })} error={erro('uf', 'UF com 2 letras.')} required />
      </div>

      <Input label="Ponto de referência" aria-label="Ponto de referência" placeholder="Ex.: perto da praça, portão azul"
        value={valor.referencia} onChange={(e) => set({ referencia: e.target.value })} />
    </fieldset>
  );
}
