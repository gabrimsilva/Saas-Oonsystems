import { describe, expect, it } from 'vitest'
import { movimentoInvalidoFood, proximaEtapaFood } from './kanbanFood'
import { getPedidosPorStatus } from '@/utils/pedidosFiltros'

const p = (status: string, entrega = true) => ({ status, entrega_domicilio: entrega }) as never

describe('Kanban Food', () => {
  it('entrega passa por "Saiu para entrega"; retirada vai direto para Finalizado', () => {
    expect(proximaEtapaFood('Liberado', true)).toEqual({ status: 'Saiu para entrega', rotulo: 'Saiu para entrega' })
    expect(proximaEtapaFood('Liberado', false)).toEqual({ status: 'Finalizado', rotulo: 'Retirado' })
    expect(proximaEtapaFood('Saiu para entrega', true)).toEqual({ status: 'Finalizado', rotulo: 'Entregue' })
    expect(proximaEtapaFood('Finalizado', true)).toBeNull()
  })

  it('não deixa pedido de retirada ir para "Saiu para entrega"', () => {
    expect(movimentoInvalidoFood('Saiu para entrega', false)).toMatch(/retirada/)
    expect(movimentoInvalidoFood('Saiu para entrega', true)).toBeNull()
    expect(movimentoInvalidoFood('Finalizado', false)).toBeNull()
  })

  it('com a coluna de saída, "Saiu para entrega" sai de Prontos; sem ela, tudo igual a hoje', () => {
    const lista = [p('Liberado'), p('Saiu para entrega'), p('Pronto para retirada', false)]
    expect(getPedidosPorStatus(lista, 'Liberado')).toHaveLength(3)
    expect(getPedidosPorStatus(lista, 'Liberado', { colunaSaida: true })).toHaveLength(2)
    expect(getPedidosPorStatus(lista, 'Saiu para entrega', { colunaSaida: true })).toHaveLength(1)
  })
})
