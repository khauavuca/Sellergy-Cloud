// Volta da autorizacao do Melhor Envio (OAuth2): pega o `code` e o `state` da
// URL, entrega pro servidor (que confere o state com a sessao logada e guarda
// o acesso cifrado) e vai pra Loja online. O code e de uso unico e sai da URL
// na hora (replace), pra nao ficar no historico.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, AlertCircle } from 'lucide-react';
import api from '../services/api';
import { Button } from '../components/ui';
import { erroDaApi } from '../components/pedidos/util';

export default function MelhorEnvioRetornoPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Lidos uma vez, na montagem (a URL e limpa logo em seguida).
  const [inicio] = useState(() => ({ code: params.get('code'), state: params.get('state'), recusou: Boolean(params.get('error')) }));
  const incompleto = inicio.recusou || !inicio.code || !inicio.state;
  const [erroApi, setErroApi] = useState(null);
  const erro = incompleto ? 'A autorização não foi concluída no Melhor Envio. Você pode tentar de novo.' : erroApi;
  const feito = useRef(false);

  useEffect(() => {
    if (feito.current) return;
    feito.current = true;
    // Tira o code da barra de endereco antes de qualquer coisa.
    window.history.replaceState(null, '', '/app/pedidos/melhor-envio');
    if (incompleto) return;
    api.post('/frete/melhor-envio/concluir', { code: inicio.code, state: inicio.state })
      .then(() => navigate('/app/pedidos?aba=loja', { replace: true }))
      .catch((e) => setErroApi(erroDaApi(e, 'Não deu pra concluir a conexão. Tente de novo.')));
  }, [inicio, incompleto, navigate]);

  return (
    <div className="min-h-[50vh] grid place-items-center p-6">
      {erro ? (
        <div className="max-w-sm text-center space-y-3">
          <AlertCircle className="mx-auto text-[var(--danger)]" aria-hidden="true" />
          <p role="alert" className="text-sm text-[var(--text-main)]">{erro}</p>
          <Button onClick={() => navigate('/app/pedidos?aba=loja', { replace: true })}>Voltar pra Loja online</Button>
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm text-[var(--text-secondary)]"><Loader2 className="animate-spin" size={18} aria-hidden="true" />Conectando sua conta do Melhor Envio…</p>
      )}
    </div>
  );
}
