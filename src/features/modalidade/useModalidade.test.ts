import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

vi.mock('@/services/moduloService', () => ({
  moduloService: { minhaConfiguracao: vi.fn().mockResolvedValue({ modalidade: 'food', modulos: ['pdv'] }) },
}))

import { informarModalidade, limparModalidade, useModalidade } from './useModalidade'

describe('useModalidade', () => {
  it('começa como convencional (nada escondido) e passa a Food ao carregar', async () => {
    limparModalidade()
    const { result } = renderHook(() => useModalidade())
    expect(result.current.recursos.vendaAtacado).toBe(true)
    await waitFor(() => expect(result.current.modalidade).toBe('food'))
    expect(result.current.recursos).toMatchObject({ vendaAtacado: false, precoAtacado: false, vendaAPrazo: false })
  })

  it('todas as telas recebem a mesma modalidade informada pelas permissões', async () => {
    const a = renderHook(() => useModalidade())
    const b = renderHook(() => useModalidade())
    act(() => informarModalidade('convencional'))
    expect(a.result.current.recursos.nomeCatalogo).toBe('Catálogo')
    expect(b.result.current.recursos.nomeCatalogo).toBe('Catálogo')
    act(() => informarModalidade('food'))
    expect(a.result.current.recursos.nomeCatalogo).toBe('Cardápio')
    expect(b.result.current.recursos.nomeCatalogo).toBe('Cardápio')
  })
})
