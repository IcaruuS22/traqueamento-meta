// Os dois controles são persistidos com os demais eventos desativados do site.
export function origemCompra(desligados: readonly string[]) {
  if (desligados.includes('PurchaseGG')) return 'ggcheckout';
  if (desligados.includes('Purchase')) return 'webhook';
  return 'padrao';
}

export function confirmaRecebimento(resposta: unknown) {
  return (resposta as { events_received?: unknown } | null)?.events_received === 1;
}

// Apenas para o histórico local. Nenhum desses estados gera Purchase.
export function eventoFinanceiro(status: string, evento: string | null) {
  switch (status || evento?.split('.').pop()) {
    case 'expired': return 'PaymentExpired';
    case 'pending':
    case 'generated': return 'PaymentPending';
    case 'refunded': return 'PaymentRefunded';
    case 'charged_back': return 'PaymentChargeback';
    default: return null;
  }
}
