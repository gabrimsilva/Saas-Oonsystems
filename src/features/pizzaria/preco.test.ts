import { describe, expect, it } from 'vitest'
import { calcularPrecoPizza, emCentavos } from './preco'
import { CASOS_PRECO } from './casosPreco'

describe('preço da pizza', () => {
  for (const caso of CASOS_PRECO) {
    it(caso.nome, () => {
      expect(calcularPrecoPizza(caso.entrada)).toEqual(caso.esperado)
    })
  }

  it('recusa pizza sem sabor e quantidade inválida', () => {
    expect(() => calcularPrecoPizza({ regra: 'maior', sabores: [], quantidade: 1 })).toThrow(/sabor/)
    expect(() => calcularPrecoPizza({ regra: 'maior', sabores: [{ preco: 10, custo: null }], quantidade: 0 })).toThrow(/Quantidade/)
    expect(() => calcularPrecoPizza({ regra: 'maior', sabores: [{ preco: 10, custo: null }], quantidade: 1.5 })).toThrow(/Quantidade/)
  })

  it('converte reais em centavos sem erro de ponto flutuante', () => {
    expect(emCentavos(0.29)).toBe(29)
    expect(emCentavos('52.90')).toBe(5290)
    expect(() => emCentavos(-1)).toThrow()
  })
})
