/**
 * Etapas do pedido para o cliente (página de acompanhamento), conforme o
 * atendimento. Usa os status do Kanban de hoje e os de entrega.
 */

export interface Etapa {
  id: string
  titulo: string
}

const ETAPAS_ENTREGA: Etapa[] = [
  { id: 'recebido', titulo: 'Pedido recebido' },
  { id: 'preparo', titulo: 'Em preparo' },
  { id: 'pronto', titulo: 'Pronto para entrega' },
  { id: 'saiu', titulo: 'Saiu para entrega' },
  { id: 'fim', titulo: 'Entregue' },
]

const ETAPAS_RETIRADA: Etapa[] = [
  { id: 'recebido', titulo: 'Pedido recebido' },
  { id: 'preparo', titulo: 'Em preparo' },
  { id: 'pronto', titulo: 'Pronto para retirada' },
  { id: 'fim', titulo: 'Retirado' },
]

export const etapasDo = (entrega: boolean) => (entrega ? ETAPAS_ENTREGA : ETAPAS_RETIRADA)

/** Índice da etapa atual (-1 = aguardando pagamento ou cancelado: não mostra a trilha) */
export function etapaAtual(status: string, entrega: boolean): number {
  const etapas = etapasDo(entrega)
  const id = (() => {
    switch (status) {
      case 'Pedido criado':
        return 'recebido'
      case 'Preparando':
        return 'preparo'
      case 'Liberado':
      case 'Pronto para retirada':
        return 'pronto'
      case 'Saiu para entrega':
        return entrega ? 'saiu' : 'pronto'
      case 'Finalizado':
      case 'Entregue':
      case 'Retirado':
        return 'fim'
      default:
        return null
    }
  })()
  return id ? etapas.findIndex((e) => e.id === id) : -1
}

/** Pedido já terminou (para de atualizar a página) */
export const pedidoConcluido = (status: string, cancelado: boolean) =>
  cancelado || ['Finalizado', 'Entregue', 'Retirado', 'Cancelado'].includes(status)
