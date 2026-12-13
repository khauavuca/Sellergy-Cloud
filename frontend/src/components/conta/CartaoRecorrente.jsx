import { useState } from 'react';
import { CreditCard } from 'lucide-react';
import api from '../../services/api';
import { Button, useToast } from '../ui';
import FormCartaoMercadoPago from './FormCartaoMercadoPago';

const TEXTO = {
  ATIVO: 'A mensalidade é cobrada no seu cartão sozinha, pelo Mercado Pago. Você não precisa fazer nada a cada fatura.',
  PENDENTE: 'O cadastro do cartão não foi concluído. Cadastre de novo para a cobrança sair sozinha. Enquanto isso, a fatura pode ser paga por Pix.',
  PAUSADO: 'A cobrança no cartão está pausada no Mercado Pago. Cadastre o cartão de novo para voltar a cobrar sozinha.',
};

/**
 * Cartão de crédito todo mês (Mercado Pago), dentro de Meu plano. O cartão é
 * digitado aqui mesmo, em campos do Mercado Pago (FormCartaoMercadoPago).
 *   cartao: { situacao: 'ATIVO'|'PENDENTE'|'PAUSADO'|null, chavePublica: string|null, valor: number }
 */
export default function CartaoRecorrente({ cartao, onMudou }) {
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const { situacao, chavePublica, valor } = cartao;

  const voltarProPix = async () => {
    setSaindo(true);
    try {
      await api.delete('/conta/cartao');
      toast.success('Pronto. As próximas faturas são pagas por Pix.');
      onMudou?.();
    } catch (e) {
      toast.error(e.response?.data?.erro || 'Não foi possível mudar agora.');
    } finally {
      setSaindo(false);
    }
  };

  const cadastrado = () => {
    toast.success('Cartão cadastrado.');
    setAberto(false);
    onMudou?.();
  };

  return (
    <div className="px-4 py-3 border-t border-[var(--border-subtle)] space-y-3">
      <p className="m-0 flex gap-2 text-[13px] text-[var(--text-secondary)]">
        <CreditCard size={16} className="flex-shrink-0 mt-px" aria-hidden="true" />
        <span>{TEXTO[situacao] || 'Prefere não gerar um Pix a cada mês? Cadastre um cartão de crédito e a mensalidade é cobrada nele sozinha.'}</span>
      </p>

      {aberto && chavePublica && (
        <div className="max-w-md space-y-2">
          <FormCartaoMercadoPago chavePublica={chavePublica} valor={valor} onCadastrado={cadastrado} />
          <Button size="sm" variant="secondary" onClick={() => setAberto(false)}>Agora não</Button>
        </div>
      )}

      {!aberto && (
        <div className="flex flex-wrap gap-2">
          {chavePublica && (
            <Button size="sm" variant={situacao === 'ATIVO' || !situacao ? 'secondary' : 'primary'} onClick={() => setAberto(true)}>
              {situacao === 'ATIVO' ? 'Trocar o cartão' : situacao ? 'Cadastrar cartão' : 'Pagar no cartão todo mês'}
            </Button>
          )}
          {situacao && (
            <Button size="sm" variant="secondary" loading={saindo} onClick={voltarProPix}>Voltar para o Pix</Button>
          )}
        </div>
      )}
    </div>
  );
}
