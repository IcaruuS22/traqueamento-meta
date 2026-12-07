'use client';

import { useState } from 'react';

export function CopiarPlano({ texto }: { texto: string }) {
  const [aviso, setAviso] = useState('');

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setAviso('Copiado');
    } catch {
      setAviso('Não foi possível copiar');
    }
    setTimeout(() => setAviso(''), 2500);
  }

  return (
    <button type="button" className="btn btn-secondary btn-sm" onClick={copiar}>
      {aviso || 'Copiar plano'}
    </button>
  );
}
