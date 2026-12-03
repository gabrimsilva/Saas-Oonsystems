import { describe, expect, it } from 'vitest'
import { detalhesPizza, detalhesPizzaHTML } from './itemPizza'

describe('item de pizza gravado', () => {
  const item = { produto: { nome: 'Pizzas Grande', preco: 60 }, pizza: { detalhes: ['Tamanho: Grande', 'Sabores: 1/2 Calabresa, 1/2 <Mussarela>', 'Sem: Cebola'] } }

  it('lê as linhas prontas e ignora produtos comuns', () => {
    expect(detalhesPizza(item)).toHaveLength(3)
    expect(detalhesPizza({ produto: { nome: 'Coca' } })).toBeNull()
    expect(detalhesPizza(null)).toBeNull()
    expect(detalhesPizzaHTML({ produto: { nome: 'Coca' } })).toBe('')
  })

  it('monta o HTML do cupom com o rótulo em negrito e o texto escapado', () => {
    const html = detalhesPizzaHTML(item)
    expect(html).toContain('<div class="item-sub"><strong>Tamanho:</strong> Grande</div>')
    expect(html).toContain('1/2 &lt;Mussarela&gt;')
    expect(html).not.toContain('<Mussarela>')
  })
})

import { custoUnitarioPizzaParaLucro } from './itemPizza'

describe('custo da pizza nas métricas', () => {
  it('usa o custo gravado; sem custo, a pizza não gera lucro; produto comum segue a regra antiga', () => {
    expect(custoUnitarioPizzaParaLucro({ pizza: { custo_unitario: 19.5, preco_unitario: 58 }, precoUnitario: 58 })).toBe(19.5)
    expect(custoUnitarioPizzaParaLucro({ pizza: { custo_unitario: null, preco_unitario: 58 }, precoUnitario: 52.2 })).toBe(52.2)
    expect(custoUnitarioPizzaParaLucro({ pizza: { custo_unitario: null, preco_unitario: 58 } })).toBe(58)
    expect(custoUnitarioPizzaParaLucro({ produto: { custo: 3 } })).toBeUndefined()
  })
})
