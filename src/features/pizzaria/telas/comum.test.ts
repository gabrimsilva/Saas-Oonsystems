import { describe, expect, it } from 'vitest'
import { resumoPrecos, validarGrade } from './comum'
import type { PizzaTamanho } from '../pizzariaService'

const tam = (id: string, nome: string): PizzaTamanho => ({ id, nome, diametro_cm: null, fatias: null, max_sabores: 2, ordem: 0, ativo: true })

describe('grade de preços por tamanho', () => {
  it('exige ao menos um tamanho e preço maior que zero nos sabores', () => {
    expect(validarGrade([], false)).toMatch(/ao menos um tamanho/)
    expect(validarGrade([{ tamanho_id: 'a', preco: 0, custo: null, disponivel: true }], false)).toMatch(/preço/)
    expect(validarGrade([{ tamanho_id: 'a', preco: 40, custo: null, disponivel: true }], false)).toBeNull()
  })

  it('borda e adicional podem ser grátis', () => {
    expect(validarGrade([{ tamanho_id: 'a', preco: 0, custo: 0, disponivel: true }], true)).toBeNull()
  })

  it('resume os preços na ordem dos tamanhos', () => {
    const t = [tam('b', 'Broto'), tam('g', 'Grande')]
    const r = resumoPrecos(t, [
      { tamanho_id: 'g', preco: 55, custo: null, disponivel: true },
      { tamanho_id: 'b', preco: 30, custo: null, disponivel: true },
    ])
    expect(r.replace(/\s/g, ' ')).toBe('Broto R$ 30,00 · Grande R$ 55,00')
    expect(resumoPrecos(t, [])).toBe('Sem preço')
  })
})
