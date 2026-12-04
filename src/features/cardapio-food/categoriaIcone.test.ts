import { describe, expect, it } from 'vitest'
import { CupSoda, Gift, Hamburger, IceCreamCone, Pizza, UtensilsCrossed } from 'lucide-react'
import { iconeDaCategoria } from './categoriaIcone'

describe('iconeDaCategoria', () => {
  it('reconhece o tipo pelo nome, sem acento nem caixa', () => {
    expect(iconeDaCategoria('Pizzas Tradicionais')).toBe(Pizza)
    expect(iconeDaCategoria('HAMBÚRGUERES')).toBe(Hamburger)
    expect(iconeDaCategoria('Bebidas')).toBe(CupSoda)
    expect(iconeDaCategoria('Açaí e sorvetes')).toBe(IceCreamCone)
    expect(iconeDaCategoria('Combos da semana')).toBe(Gift)
  })
  it('sem palavra conhecida usa talheres', () => {
    expect(iconeDaCategoria('Especiais do chef')).toBe(UtensilsCrossed)
  })
})
