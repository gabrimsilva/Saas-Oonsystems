/**
 * WhatsApp do entregador e links de navegação (sem API paga: wa.me, Google
 * Maps e Waze públicos). Abrir o WhatsApp não envia nada nem muda o status:
 * o operador confirma o envio no próprio WhatsApp.
 */

export interface PedidoParaEntrega {
  codigo_pedido?: string | null
  pedido_id: string
  cliente_nome?: string | null
  cliente_sobrenome?: string | null
  cliente_endereco?: string | null
  cliente_numero?: string | null
  cliente_bairro?: string | null
  cliente_cidade?: string | null
  cliente_estado?: string | null
  cliente_cep?: string | null
  cliente_complemento?: string | null
  cliente_referencia?: string | null
  forma_pagamento?: string | null
  mercado_pago_status?: string | null
  precisa_troco?: boolean | null
  valor_troco?: number | null
  total: number
}

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const FORMAS: Record<string, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_debito: 'Cartão de débito',
  cartao_credito: 'Cartão de crédito',
}

/** Telefone para wa.me: só dígitos e com 55 (aceita com ou sem DDI) */
export function telefoneWhatsApp(telefone: string): string | null {
  let d = (telefone ?? '').replace(/\D/g, '')
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2)
  if (d.length < 10 || d.length > 11) return null
  return `55${d}`
}

/** Endereço em uma linha (para mapas); null se faltar rua, número ou cidade */
export function enderecoCompleto(p: PedidoParaEntrega): string | null {
  if (!p.cliente_endereco?.trim() || !p.cliente_numero?.trim() || !p.cliente_cidade?.trim()) return null
  return [
    `${p.cliente_endereco.trim()}, ${p.cliente_numero.trim()}`,
    p.cliente_bairro?.trim(),
    [p.cliente_cidade.trim(), p.cliente_estado?.trim()].filter(Boolean).join(' - '),
    p.cliente_cep?.replace(/\D/g, '').length === 8 ? p.cliente_cep : null,
  ].filter(Boolean).join(', ')
}

export function linksNavegacao(p: PedidoParaEntrega): { googleMaps: string; waze: string } | null {
  const destino = enderecoCompleto(p)
  if (!destino) return null
  const cod = encodeURIComponent(destino)
  return {
    googleMaps: `https://www.google.com/maps/dir/?api=1&destination=${cod}`,
    waze: `https://waze.com/ul?q=${cod}&navigate=yes`,
  }
}

/** Pago online (Mercado Pago aprovado) ou valor a receber na entrega */
export function situacaoPagamento(p: PedidoParaEntrega): { pago: boolean; aReceber: number } {
  if (p.mercado_pago_status === 'approved') return { pago: true, aReceber: 0 }
  return { pago: false, aReceber: p.total }
}

/** Mensagem para o entregador (campos vazios são omitidos) */
export function mensagemEntregador(p: PedidoParaEntrega, nomeEstabelecimento: string): string {
  const { pago, aReceber } = situacaoPagamento(p)
  const nav = linksNavegacao(p)
  const forma = FORMAS[p.forma_pagamento ?? ''] ?? p.forma_pagamento ?? ''
  const cliente = [p.cliente_nome, p.cliente_sobrenome].filter(Boolean).join(' ').trim()
  const cidadeUf = [p.cliente_cidade, p.cliente_estado].filter(Boolean).join('/')
  const linhas: Array<string | null> = [
    '🛵 *NOVO PEDIDO PARA ENTREGA*',
    '',
    nomeEstabelecimento ? `*Estabelecimento:* ${nomeEstabelecimento}` : null,
    `*Pedido:* #${p.codigo_pedido || p.pedido_id}`,
    '*Status:* Pronto para retirada',
    cliente ? `*Cliente:* ${cliente}` : null,
    '',
    '📍 *Endereço:*',
    p.cliente_endereco ? `${p.cliente_endereco}${p.cliente_numero ? `, ${p.cliente_numero}` : ''}` : 'Endereço não informado',
    [p.cliente_bairro, cidadeUf].filter(Boolean).join(' — ') || null,
    p.cliente_complemento ? `*Complemento:* ${p.cliente_complemento}` : null,
    p.cliente_referencia ? `*Referência:* ${p.cliente_referencia}` : null,
    '',
    pago ? '💳 *Pagamento:* Pago online' : `💳 *Pagamento:* ${forma || 'Na entrega'}`,
    !pago ? `*Valor a receber:* ${reais(aReceber)}` : null,
    !pago && p.precisa_troco && p.valor_troco ? `*Troco para:* ${reais(p.valor_troco)}` : null,
    ...(nav ? ['', '🗺️ *Navegação:*', `Google Maps: ${nav.googleMaps}`, `Waze: ${nav.waze}`] : []),
  ]
  // Junta e tira linhas em branco repetidas
  return linhas
    .filter((l): l is string => l !== null)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function linkWhatsAppEntregador(telefone: string, mensagem: string): string | null {
  const numero = telefoneWhatsApp(telefone)
  return numero ? `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}` : null
}

/** "12 min", "1 h 05 min" */
export function tempoDecorrido(desdeISO: string | null | undefined, agora: number = Date.now()): string | null {
  if (!desdeISO) return null
  const min = Math.max(0, Math.floor((agora - new Date(desdeISO).getTime()) / 60000))
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}
