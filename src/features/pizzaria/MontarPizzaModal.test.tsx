import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MontarPizzaModal from './MontarPizzaModal'
import type { CardapioPizza } from './montagem'

const C: CardapioPizza = {
  regra_preco: 'maior',
  tamanhos: [
    { id: 'm', nome: 'Média', diametro_cm: 30, fatias: 6, max_sabores: 2 },
    { id: 'g', nome: 'Grande', diametro_cm: 35, fatias: 8, max_sabores: 3 },
  ],
  categorias: [],
  sabores: [
    { id: 'cal', nome: 'Calabresa', descricao: null, imagem: null, categoria_id: null, precos: [{ tamanho_id: 'm', preco: 40 }, { tamanho_id: 'g', preco: 50 }], ingredientes: [{ id: 'ceb', nome: 'Cebola', removivel: true }] },
    { id: 'por', nome: 'Portuguesa', descricao: null, imagem: null, categoria_id: null, precos: [{ tamanho_id: 'm', preco: 45 }, { tamanho_id: 'g', preco: 58 }], ingredientes: [] },
    { id: 'fra', nome: 'Frango', descricao: null, imagem: null, categoria_id: null, precos: [{ tamanho_id: 'g', preco: 55 }], ingredientes: [] },
  ],
  complementos: [{ id: 'cat', tipo: 'borda', nome: 'Catupiry', descricao: null, max_quantidade: 1, precos: [{ tamanho_id: 'g', preco: 8 }] }],
  linhas: [{ produto_id: 'p', categorias: [] }],
}

// Muitos cliques simulados: com a suíte inteira rodando, passa dos 5 s padrão
describe('modal de montagem da pizza', { timeout: 20000 }, () => {
  it('monta a pizza com preço ao vivo e devolve a montagem', async () => {
    const onConfirmar = vi.fn()
    const user = userEvent.setup()
    render(<MontarPizzaModal cardapio={C} linha={{ id: 'p', nome: 'Pizzas' }} onConfirmar={onConfirmar} onFechar={() => {}} />)

    // Sem tamanho não confirma
    await user.click(screen.getByRole('button', { name: /Adicionar/ }))
    expect(onConfirmar).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha o tamanho')

    await user.click(screen.getByRole('radio', { name: /Grande/ }))
    await user.click(screen.getByRole('checkbox', { name: /Calabresa/ }))
    await user.click(screen.getByRole('checkbox', { name: /Portuguesa/ }))
    await user.click(screen.getByRole('radio', { name: /Catupiry/ }))
    await user.click(screen.getByRole('checkbox', { name: 'Cebola' }))
    expect(screen.getByRole('button', { name: /Adicionar/ })).toHaveTextContent('R$ 66,00')

    await user.click(screen.getByRole('button', { name: 'Aumentar pizzas' }))
    expect(screen.getByRole('button', { name: /Adicionar/ })).toHaveTextContent('R$ 132,00')

    await user.click(screen.getByRole('button', { name: /Adicionar/ }))
    expect(onConfirmar).toHaveBeenCalledWith(
      { tamanho_id: 'g', sabores: ['cal', 'por'], borda_id: 'cat', adicionais: [], removidos: ['ceb'], observacoes: '' },
      2,
    )
  })

  it('ao trocar para um tamanho menor tira o que não cabe nele', async () => {
    const user = userEvent.setup()
    const onConfirmar = vi.fn()
    render(
      <MontarPizzaModal
        cardapio={C}
        linha={{ id: 'p', nome: 'Pizzas' }}
        inicial={{ montagem: { tamanho_id: 'g', sabores: ['cal', 'por', 'fra'], borda_id: 'cat', adicionais: [], removidos: [], observacoes: '' }, quantidade: 1 }}
        rotuloConfirmar="Salvar"
        onConfirmar={onConfirmar}
        onFechar={() => {}}
      />,
    )
    await user.click(screen.getByRole('radio', { name: /Média/ }))
    await user.click(screen.getByRole('button', { name: /Salvar/ }))
    expect(onConfirmar).toHaveBeenCalledWith(expect.objectContaining({ tamanho_id: 'm', sabores: ['cal', 'por'], borda_id: null }), 1)
  })
})
