import { describe, expect, it } from 'vitest'
import {
  chaveMontagem,
  descreverMontagem,
  ingredientesRemoviveis,
  montagemVazia,
  precoAPartirDe,
  precoDaMontagem,
  saboresDisponiveis,
  tamanhosDaLinha,
  validarMontagem,
  type CardapioPizza,
} from './montagem'

const C: CardapioPizza = {
  regra_preco: 'maior',
  tamanhos: [
    { id: 'broto', nome: 'Broto', diametro_cm: 25, fatias: 4, max_sabores: 1 },
    { id: 'grande', nome: 'Grande', diametro_cm: 35, fatias: 8, max_sabores: 2 },
  ],
  categorias: [{ id: 'trad', nome: 'Tradicionais' }, { id: 'doce', nome: 'Doces' }],
  sabores: [
    { id: 'calab', nome: 'Calabresa', descricao: null, imagem: null, categoria_id: 'trad',
      precos: [{ tamanho_id: 'broto', preco: 30 }, { tamanho_id: 'grande', preco: 50 }],
      ingredientes: [{ id: 'ceb', nome: 'Cebola', removivel: true }, { id: 'mus', nome: 'Mussarela', removivel: false }] },
    { id: 'port', nome: 'Portuguesa', descricao: null, imagem: null, categoria_id: 'trad',
      precos: [{ tamanho_id: 'grande', preco: 58 }],
      ingredientes: [{ id: 'ceb', nome: 'Cebola', removivel: true }, { id: 'ovo', nome: 'Ovo', removivel: true }] },
    { id: 'choc', nome: 'Chocolate', descricao: null, imagem: null, categoria_id: 'doce',
      precos: [{ tamanho_id: 'broto', preco: 28 }], ingredientes: [] },
  ],
  complementos: [
    { id: 'catu', tipo: 'borda', nome: 'Catupiry', descricao: null, max_quantidade: 1, precos: [{ tamanho_id: 'grande', preco: 8 }] },
    { id: 'trad', tipo: 'borda', nome: 'Tradicional', descricao: null, max_quantidade: 1, precos: [{ tamanho_id: 'grande', preco: 0 }, { tamanho_id: 'broto', preco: 0 }] },
    { id: 'bacon', tipo: 'adicional', nome: 'Bacon', descricao: null, max_quantidade: 2, precos: [{ tamanho_id: 'grande', preco: 5 }] },
  ],
  linhas: [{ produto_id: 'salgadas', categorias: ['trad'] }, { produto_id: 'todas', categorias: [] }],
}

const m = (p: Partial<ReturnType<typeof montagemVazia>>) => ({ ...montagemVazia('grande'), ...p })

describe('montagem da pizza', () => {
  it('a linha limita as categorias de sabor e o tamanho limita os sabores', () => {
    expect(saboresDisponiveis(C, 'salgadas', 'grande').map((s) => s.id)).toEqual(['calab', 'port'])
    expect(saboresDisponiveis(C, 'todas', 'broto').map((s) => s.id)).toEqual(['calab', 'choc'])
    expect(tamanhosDaLinha(C, 'salgadas').map((t) => t.id)).toEqual(['broto', 'grande'])
  })

  it('valida limite de sabores, disponibilidade, borda, adicionais e ingredientes', () => {
    expect(validarMontagem(C, 'salgadas', m({ sabores: [] }))).toMatch(/ao menos um sabor/)
    expect(validarMontagem(C, 'salgadas', m({ tamanho_id: 'broto', sabores: ['calab', 'choc'] }))).toMatch(/até 1/)
    expect(validarMontagem(C, 'salgadas', m({ sabores: ['calab', 'calab'] }))).toMatch(/repetido/)
    expect(validarMontagem(C, 'salgadas', m({ tamanho_id: 'broto', sabores: ['choc'] }))).toMatch(/não está disponível/)
    expect(validarMontagem(C, 'todas', m({ tamanho_id: 'broto', sabores: ['calab'], borda_id: 'catu' }))).toMatch(/borda/)
    expect(validarMontagem(C, 'salgadas', m({ sabores: ['calab'], adicionais: [{ id: 'bacon', quantidade: 3 }] }))).toMatch(/de 1 a 2/)
    expect(validarMontagem(C, 'salgadas', m({ sabores: ['calab'], removidos: ['mus'] }))).toMatch(/retirado/)
    expect(validarMontagem(C, 'salgadas', m({ sabores: ['calab', 'port'], borda_id: 'catu', adicionais: [{ id: 'bacon', quantidade: 2 }], removidos: ['ovo'] }))).toBeNull()
  })

  it('calcula o preço ao vivo pela regra da loja', () => {
    const pizza = m({ sabores: ['calab', 'port'], borda_id: 'catu', adicionais: [{ id: 'bacon', quantidade: 2 }] })
    expect(precoDaMontagem(C, 'salgadas', pizza, 2)).toMatchObject({ base: 58, unitario: 76, total: 152 })
    expect(precoDaMontagem({ ...C, regra_preco: 'media' }, 'salgadas', pizza, 1)).toMatchObject({ base: 54, unitario: 72 })
    expect(precoDaMontagem(C, 'salgadas', m({ sabores: [] }))).toBeNull()
  })

  it('mostra o menor preço da linha e descreve a pizza para o carrinho', () => {
    expect(precoAPartirDe(C, 'salgadas')).toBe(30)
    expect(precoAPartirDe(C, 'todas')).toBe(28)
    expect(ingredientesRemoviveis(C, ['calab', 'port']).map((i) => i.id)).toEqual(['ceb', 'ovo'])
    expect(descreverMontagem(C, m({ sabores: ['calab', 'port'], borda_id: 'catu', adicionais: [{ id: 'bacon', quantidade: 1 }], removidos: ['ceb'], observacoes: ' bem assada ' }))).toEqual([
      'Grande: 1/2 Calabresa, 1/2 Portuguesa',
      'Borda: Catupiry',
      'Adicionais: 1x Bacon',
      'Sem: Cebola',
      'Obs.: bem assada',
    ])
  })

  it('pizzas iguais têm a mesma chave, em qualquer ordem de escolha', () => {
    expect(chaveMontagem(m({ sabores: ['port', 'calab'] }))).toBe(chaveMontagem(m({ sabores: ['calab', 'port'] })))
    expect(chaveMontagem(m({ sabores: ['calab'] }))).not.toBe(chaveMontagem(m({ sabores: ['calab'], borda_id: 'catu' })))
  })
})
