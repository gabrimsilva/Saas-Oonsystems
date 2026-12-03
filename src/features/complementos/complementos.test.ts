import { describe, expect, it } from 'vitest'
import {
  adicionalDe, chaveComplementos, definirQuantidade, detalhesDe, entradaVazia, faltaNosComplementos,
  normalizarMapa, regraDoGrupo, type GrupoComplemento,
} from './complementos'

const ponto: GrupoComplemento = {
  id: 'g1', nome: 'Ponto da carne', descricao: null, minimo: 1, maximo: 1, permite_repetir: false,
  opcoes: [{ id: 'mal', nome: 'Mal passado', preco: 0 }, { id: 'ao', nome: 'Ao ponto', preco: 0 }],
}
const adicionais: GrupoComplemento = {
  id: 'g2', nome: 'Adicionais', descricao: null, minimo: 0, maximo: 5, permite_repetir: true,
  opcoes: [{ id: 'bacon', nome: 'Bacon', preco: 4.5 }, { id: 'cheddar', nome: 'Cheddar', preco: 3 }],
}
const grupos = [ponto, adicionais]

describe('complementos', () => {
  it('escolha única troca a opção marcada', () => {
    let e = definirQuantidade(ponto, entradaVazia(), 'mal', 1)
    e = definirQuantidade(ponto, e, 'ao', 1)
    expect(e.escolhas).toEqual([{ opcao_id: 'ao', quantidade: 1 }])
  })

  it('respeita o máximo do grupo e a repetição', () => {
    let e = definirQuantidade(adicionais, entradaVazia(), 'bacon', 4)
    e = definirQuantidade(adicionais, e, 'cheddar', 3)
    expect(e.escolhas).toEqual([{ opcao_id: 'bacon', quantidade: 4 }, { opcao_id: 'cheddar', quantidade: 1 }])
    const semRepetir = { ...adicionais, permite_repetir: false }
    expect(definirQuantidade(semRepetir, entradaVazia(), 'bacon', 3).escolhas).toEqual([{ opcao_id: 'bacon', quantidade: 1 }])
    expect(definirQuantidade(adicionais, e, 'bacon', 0).escolhas).toEqual([{ opcao_id: 'cheddar', quantidade: 1 }])
  })

  it('avisa o obrigatório e calcula como o banco (2x Bacon + Cheddar = 12)', () => {
    let e = definirQuantidade(adicionais, entradaVazia(), 'bacon', 2)
    e = definirQuantidade(adicionais, e, 'cheddar', 1)
    expect(faltaNosComplementos(grupos, e)).toBe('Escolha 1 opção em "Ponto da carne"')
    e = { ...definirQuantidade(ponto, e, 'ao', 1), observacao: ' sem cebola ' }
    expect(faltaNosComplementos(grupos, e)).toBeNull()
    expect(adicionalDe(grupos, e)).toBe(12)
    expect(detalhesDe(grupos, e)).toEqual(['Ponto da carne: Ao ponto', 'Adicionais: 2x Bacon, Cheddar', 'Obs: sem cebola'])
    expect(faltaNosComplementos(grupos, { ...e, observacao: 'a'.repeat(201) })).toMatch(/200/)
    expect(faltaNosComplementos(grupos, { ...e, escolhas: [...e.escolhas, { opcao_id: 'sumiu', quantidade: 1 }] })).toMatch(/saiu do cardápio/)
  })

  it('mesma escolha em outra ordem tem a mesma chave', () => {
    const a = { escolhas: [{ opcao_id: 'b', quantidade: 1 }, { opcao_id: 'a', quantidade: 2 }], observacao: 'x ' }
    const b = { escolhas: [{ opcao_id: 'a', quantidade: 2 }, { opcao_id: 'b', quantidade: 1 }], observacao: 'x' }
    expect(chaveComplementos(a)).toBe(chaveComplementos(b))
  })

  it('rótulos de regra e leitura da vitrine', () => {
    expect(regraDoGrupo(ponto)).toBe('Obrigatório · escolha 1')
    expect(regraDoGrupo(adicionais)).toBe('Opcional · até 5')
    expect(regraDoGrupo({ ...adicionais, minimo: 2 })).toBe('Obrigatório · de 2 a 5')
    expect(normalizarMapa(null)).toBeNull()
    expect(normalizarMapa({ p1: [{ id: 'g', nome: 'G', minimo: '1', maximo: '2', opcoes: [{ id: 'o', nome: 'O', preco: '2.50' }] }] })).toEqual({
      p1: [{ id: 'g', nome: 'G', descricao: null, minimo: 1, maximo: 2, permite_repetir: false, opcoes: [{ id: 'o', nome: 'O', preco: 2.5 }] }],
    })
  })
})
