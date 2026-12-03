import { describe, expect, it } from 'vitest'
import { moduloNaModalidade, normalizarModalidade, recursosDa, RECURSOS_DA_MODALIDADE } from './modalidade'

describe('modalidades comerciais', () => {
  it('convencional mantém atacado, preço de atacado e venda a prazo (clientes atuais)', () => {
    expect(RECURSOS_DA_MODALIDADE.convencional).toMatchObject({ vendaAtacado: true, precoAtacado: true, vendaAPrazo: true, nomeCatalogo: 'Catálogo' })
  })

  it('Food esconde atacado e venda a prazo e chama o catálogo de Cardápio', () => {
    expect(recursosDa('food')).toMatchObject({ vendaAtacado: false, precoAtacado: false, vendaAPrazo: false, nomeCatalogo: 'Cardápio' })
  })

  it('valor desconhecido ou vazio vale como convencional', () => {
    expect(normalizarModalidade(undefined)).toBe('convencional')
    expect(normalizarModalidade('outra')).toBe('convencional')
    expect(recursosDa(null).vendaAtacado).toBe(true)
  })

  it('módulo só aparece na modalidade em que existe', () => {
    expect(moduloNaModalidade({ modalidades: ['food'] }, 'convencional')).toBe(false)
    expect(moduloNaModalidade({ modalidades: ['food'] }, 'food')).toBe(true)
    expect(moduloNaModalidade({ modalidades: ['convencional', 'food'] }, 'convencional')).toBe(true)
    expect(moduloNaModalidade({}, 'food')).toBe(true)
  })
})
