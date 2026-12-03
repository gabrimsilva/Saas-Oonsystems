import { describe, expect, it } from 'vitest'
import { filtrarMenu } from '@/components/layout/navegacao'

const temPizzaria = (pode: (p: string) => boolean) =>
  filtrarMenu(pode).some((g) => g.itens.some((i) => i.id === 'pizzaria'))

describe('menu da Pizzaria', () => {
  it('aparece em Catálogo e estoque quando as telas estão liberadas', () => {
    const grupo = filtrarMenu(() => true).find((g) => g.itens.some((i) => i.id === 'pizzaria'))
    expect(grupo?.titulo).toBe('Catálogo e estoque')
    const item = grupo!.itens.find((i) => i.id === 'pizzaria')!
    expect(item.submenu?.map((s) => s.titulo)).toEqual(['Pizzas no cardápio', 'Tamanhos', 'Sabores', 'Bordas', 'Adicionais', 'Combos', 'Configurações'])
  })

  it('some inteiro sem permissão (módulo desligado ou perfil Operador)', () => {
    expect(temPizzaria((p) => !p.startsWith('pizzaria-'))).toBe(false)
  })
})
