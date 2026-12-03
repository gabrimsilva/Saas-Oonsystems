/**
 * Kanban Food (modalidade Food com o módulo Delivery): colunas, próxima etapa
 * por tipo de atendimento e o contexto dos entregadores usado pelos cards.
 * Fora do Food o Kanban convencional segue igual (contexto ausente).
 */

import { createContext, useContext } from 'react'
import type { Entrega, Entregador } from './entregadoresService'

export interface ContextoKanbanFood {
  /** Módulo Entregadores ligado (painel de entregador nos cards) */
  comEntregadores: boolean
  entregadores: Entregador[]
  entregaDoPedido: (pedidoUuid: string) => Entrega | undefined
  atribuir: (pedidoUuid: string, entregadorId: string | null) => Promise<void>
  nomeLoja: string
}

export const KanbanFoodContext = createContext<ContextoKanbanFood | null>(null)
export const useKanbanFood = () => useContext(KanbanFoodContext)

/** Próxima etapa do botão do card (Food): retirada pula "Saiu para entrega" */
export function proximaEtapaFood(status: string, entrega: boolean): { status: string; rotulo: string } | null {
  switch (status) {
    case 'Pedido criado':
      return { status: 'Preparando', rotulo: 'Preparar' }
    case 'Preparando':
      return { status: 'Liberado', rotulo: 'Pronto' }
    case 'Liberado':
    case 'Pronto para retirada':
      return entrega ? { status: 'Saiu para entrega', rotulo: 'Saiu para entrega' } : { status: 'Finalizado', rotulo: 'Retirado' }
    case 'Saiu para entrega':
      return { status: 'Finalizado', rotulo: 'Entregue' }
    default:
      return null
  }
}

/** Movimento permitido no Food? (mensagem de erro ou null) */
export function movimentoInvalidoFood(destino: string, entrega: boolean): string | null {
  if (destino === 'Saiu para entrega' && !entrega) return 'Pedido de retirada não sai para entrega: mova para Finalizados quando o cliente retirar.'
  return null
}
