'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

/**
 * Busca da lista de clientes. O termo vai para `?q=` (a tela filtra no
 * servidor) depois de uma pausa na digitação, sem perder a aba escolhida.
 */
export function BuscaClientes({ inicial }: { inicial: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [valor, setValor] = useState(inicial);
  const enviado = useRef(inicial);

  useEffect(() => {
    const termo = valor.trim();
    if (termo === enviado.current) return;
    const espera = setTimeout(() => {
      enviado.current = termo;
      const q = new URLSearchParams(params.toString());
      if (termo) q.set('q', termo);
      else q.delete('q');
      const texto = q.toString();
      router.replace(texto ? `/app?${texto}` : '/app', { scroll: false });
    }, 300);
    return () => clearTimeout(espera);
  }, [valor, params, router]);

  return (
    <input
      type="search"
      className="campo-busca"
      placeholder="Buscar..."
      aria-label="Buscar cliente"
      value={valor}
      onChange={(ev) => setValor(ev.target.value)}
    />
  );
}
