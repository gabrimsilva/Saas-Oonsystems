import { describe, expect, it, vi } from 'vitest'
vi.mock('@/services', () => ({ configuracaoService: { buscarPorChave: vi.fn() } }))
vi.mock('@/lib/qzTrayService', () => ({ qzTrayService: { printHTML: vi.fn() } }))
import { htmlViaEntrega } from './viaEntrega'

const base = {
  pedido_id: 'CAT-1', codigo_pedido: 'A12', cliente_nome: 'Ana', cliente_sobrenome: 'Souza', cliente_telefone: '41999990000',
  cliente_endereco: 'Rua <b>XV</b>', cliente_numero: '10', cliente_bairro: 'Centro', cliente_cidade: 'Curitiba', cliente_estado: 'PR',
  cliente_referencia: 'Portão azul', forma_pagamento: 'dinheiro', precisa_troco: true, valor_troco: 100, total: 57.5,
  itens: [{ quantidade: 2, produto: { nome: 'X-Burger' }, complementos: { detalhes: ['Adicionais: 2x Bacon'] } }],
}

describe('via do entregador', () => {
  it('mostra o que cobrar, o troco a levar e os itens, com texto escapado', () => {
    const html = htmlViaEntrega(base, 'Lanchonete', 'João')
    expect(html).toContain('COBRAR R$')
    expect(html).toContain('57,50')
    expect(html).toContain('levar R$')
    expect(html).toContain('42,50')
    expect(html).toContain('2x X-Burger')
    expect(html).toContain('Adicionais: 2x Bacon')
    expect(html).toContain('Rua &lt;b&gt;XV&lt;/b&gt;')
    expect(html).not.toContain('<b>XV</b>')
    expect(html).toContain('Entregador: João')
  })

  it('pedido pago online não cobra', () => {
    const html = htmlViaEntrega({ ...base, mercado_pago_status: 'approved' }, 'Lanchonete')
    expect(html).toContain('PAGO ONLINE')
    expect(html).not.toContain('COBRAR')
  })
})
