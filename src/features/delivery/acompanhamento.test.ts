import { describe, expect, it } from 'vitest'
import { etapaAtual, etapasDo, pedidoConcluido } from './acompanhamento'

describe('acompanhamento do pedido', () => {
  it('entrega passa por "Saiu para entrega"; retirada não', () => {
    expect(etapasDo(true).map((e) => e.titulo)).toEqual(['Pedido recebido', 'Em preparo', 'Pronto para entrega', 'Saiu para entrega', 'Entregue'])
    expect(etapasDo(false).map((e) => e.titulo)).toEqual(['Pedido recebido', 'Em preparo', 'Pronto para retirada', 'Retirado'])
  })

  it('converte os status do Kanban na etapa certa', () => {
    expect(etapaAtual('Pedido criado', true)).toBe(0)
    expect(etapaAtual('Preparando', false)).toBe(1)
    expect(etapaAtual('Liberado', true)).toBe(2)
    expect(etapaAtual('Saiu para entrega', true)).toBe(3)
    expect(etapaAtual('Finalizado', true)).toBe(4)
    expect(etapaAtual('Finalizado', false)).toBe(3)
    expect(etapaAtual('Aguardando pagamento', true)).toBe(-1)
  })

  it('sabe quando o pedido terminou', () => {
    expect(pedidoConcluido('Finalizado', false)).toBe(true)
    expect(pedidoConcluido('Preparando', true)).toBe(true)
    expect(pedidoConcluido('Preparando', false)).toBe(false)
  })
})
