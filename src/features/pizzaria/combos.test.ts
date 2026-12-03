import { describe, expect, it } from 'vitest'
import { chaveCombo, descreverCombo, entradaVazia, faltaNoCombo, type ComboCardapio } from './combos'
import { itensParaEstoque, detalhesPizza, custoUnitarioPizzaParaLucro } from './itemPizza'
import type { CardapioPizza } from './montagem'

const C: CardapioPizza = {
  regra_preco: 'maior',
  tamanhos: [{ id: 'g', nome: 'Grande', diametro_cm: null, fatias: null, max_sabores: 2 }],
  categorias: [],
  sabores: [
    { id: 'cal', nome: 'Calabresa', descricao: null, imagem: null, categoria_id: null, precos: [{ tamanho_id: 'g', preco: 50 }], ingredientes: [] },
    { id: 'cam', nome: 'Camarão', descricao: null, imagem: null, categoria_id: null, precos: [{ tamanho_id: 'g', preco: 90 }], ingredientes: [] },
  ],
  complementos: [],
  linhas: [{ produto_id: 'linha', categorias: [] }],
}
const combo: ComboCardapio = {
  id: 'c1', nome: 'Grande + Refri', descricao: null, imagem: null, preco: 69.9,
  itens: [
    { id: 'i1', tipo: 'pizza', quantidade: 1, rotulo: null, produto: { id: 'linha', nome: 'Pizzas' }, tamanho: { id: 'g', nome: 'Grande', max_sabores: 2 }, opcoes: null },
    { id: 'i2', tipo: 'produto', quantidade: 1, rotulo: null, produto: { id: 'bat', nome: 'Batata' }, tamanho: null, opcoes: null },
    { id: 'i3', tipo: 'escolha', quantidade: 1, rotulo: 'Refri 2 L', produto: null, tamanho: null, opcoes: [{ id: 'coca', nome: 'Coca' }, { id: 'guara', nome: 'Guaraná' }] },
  ],
}

describe('combo fechado', () => {
  it('pede para montar a pizza e escolher a bebida', () => {
    const e = entradaVazia(combo)
    expect(faltaNoCombo(combo, e, C)).toBe('Monte as pizzas do combo')
    e.itens[0].pizzas![0].sabores = ['cal', 'cam']
    expect(faltaNoCombo(combo, e, C)).toBe('Escolha: Refri 2 L')
    e.itens[1].escolhas = ['coca']
    expect(faltaNoCombo(combo, e, C)).toBeNull()
    expect(descreverCombo(combo, e, C)).toEqual(['Pizza Grande: 1/2 Calabresa, 1/2 Camarão', '1x Batata', '1x Coca'])
  })

  it('não aceita borda nem adicionais (combo fechado) nem opção fora da lista', () => {
    const e = entradaVazia(combo)
    e.itens[0].pizzas![0] = { ...e.itens[0].pizzas![0], sabores: ['cal'], borda_id: 'b' }
    e.itens[1].escolhas = ['coca']
    expect(faltaNoCombo(combo, e, C)).toMatch(/sem borda/)
    e.itens[0].pizzas![0].borda_id = null
    e.itens[1].escolhas = ['pepsi']
    expect(faltaNoCombo(combo, e, C)).toMatch(/Escolha/)
  })

  it('combos iguais têm a mesma chave', () => {
    const a = entradaVazia(combo); a.itens[0].pizzas![0].sabores = ['cal', 'cam']; a.itens[1].escolhas = ['coca']
    const b = entradaVazia(combo); b.itens[0].pizzas![0].sabores = ['cam', 'cal']; b.itens[1].escolhas = ['coca']
    expect(chaveCombo(a)).toBe(chaveCombo(b))
  })
})

describe('itens gravados com combo', () => {
  const comboGravado = { produto: { id: 'c1', nome: 'Combo' }, quantidade: 2, combo: { combo: { nome: 'Combo' }, detalhes: ['1x Batata'], custo_unitario: 38, preco_unitario: 69.9, estoque: [{ produto_id: 'bat', quantidade: 1 }, { produto_id: 'coca', quantidade: 1 }] } }

  it('estoque abre o combo nos produtos (vezes a quantidade); pizza não baixa', () => {
    expect(itensParaEstoque([comboGravado, { produto: { id: 'p1', nome: 'Pizza' }, quantidade: 1, pizza: {} }, { produto: { id: 'x', nome: 'Água' }, quantidade: 3 }])).toEqual([
      { produtoId: 'bat', quantidade: 2, nome: 'Combo (item)' },
      { produtoId: 'coca', quantidade: 2, nome: 'Combo (item)' },
      { produtoId: 'x', quantidade: 3, variantId: undefined, nome: 'Água' },
    ])
  })

  it('detalhes e custo do combo como na pizza', () => {
    expect(detalhesPizza(comboGravado)).toEqual(['1x Batata'])
    expect(custoUnitarioPizzaParaLucro(comboGravado)).toBe(38)
  })
})
