import { describe, expect, it } from 'vitest'
import { enderecoCompleto, linksNavegacao, linkWhatsAppEntregador, mensagemEntregador, telefoneWhatsApp, tempoDecorrido, type PedidoParaEntrega } from './mensagem'

const pedido: PedidoParaEntrega = {
  codigo_pedido: '123', pedido_id: 'CAT-123', cliente_nome: 'Ana', cliente_sobrenome: 'Souza',
  cliente_endereco: 'Rua das Flores', cliente_numero: '45', cliente_bairro: 'Centro', cliente_cidade: 'Curitiba',
  cliente_estado: 'PR', cliente_cep: '80010-000', cliente_complemento: 'Apto 2', cliente_referencia: 'Portão azul',
  forma_pagamento: 'dinheiro', mercado_pago_status: null, precisa_troco: true, valor_troco: 100, total: 57,
}

describe('mensagem para o entregador', () => {
  it('normaliza o telefone para o wa.me', () => {
    expect(telefoneWhatsApp('(41) 99999-0001')).toBe('5541999990001')
    expect(telefoneWhatsApp('5541999990001')).toBe('5541999990001')
    expect(telefoneWhatsApp('123')).toBeNull()
  })

  it('monta a mensagem com valor a receber e troco; pago online não pede valor', () => {
    const m = mensagemEntregador(pedido, 'Pizzaria Boa')
    expect(m).toContain('*Pedido:* #123')
    expect(m).toContain('Rua das Flores, 45')
    expect(m).toContain('Centro — Curitiba/PR')
    expect(m).toContain('*Referência:* Portão azul')
    expect(m).toMatch(/\*Valor a receber:\* R\$\s57,00/)
    expect(m).toMatch(/\*Troco para:\* R\$\s100,00/)
    expect(m).toContain('Google Maps: https://www.google.com/maps/dir/?api=1&destination=')
    const pago = mensagemEntregador({ ...pedido, mercado_pago_status: 'approved' }, 'Pizzaria Boa')
    expect(pago).toContain('Pago online')
    expect(pago).not.toContain('Valor a receber')
    expect(pago).not.toContain('Troco')
  })

  it('omite campos vazios e não gera links com endereço incompleto', () => {
    const m = mensagemEntregador({ ...pedido, cliente_complemento: null, cliente_referencia: null, precisa_troco: false, cliente_numero: null }, '')
    expect(m).not.toContain('Complemento')
    expect(m).not.toContain('Referência')
    expect(m).not.toContain('Troco')
    expect(m).not.toContain('Navegação')
    expect(m).not.toContain('Estabelecimento')
    expect(linksNavegacao({ ...pedido, cliente_numero: '' })).toBeNull()
  })

  it('links públicos com o endereço codificado', () => {
    expect(enderecoCompleto(pedido)).toBe('Rua das Flores, 45, Centro, Curitiba - PR, 80010-000')
    const l = linksNavegacao(pedido)!
    expect(l.waze).toBe(`https://waze.com/ul?q=${encodeURIComponent('Rua das Flores, 45, Centro, Curitiba - PR, 80010-000')}&navigate=yes`)
    expect(linkWhatsAppEntregador('41999990001', 'Olá & tchau')).toBe('https://wa.me/5541999990001?text=Ol%C3%A1%20%26%20tchau')
  })

  it('tempo decorrido', () => {
    const agora = Date.parse('2026-12-03T20:00:00Z')
    expect(tempoDecorrido('2026-12-03T19:48:00Z', agora)).toBe('12 min')
    expect(tempoDecorrido('2026-12-03T18:55:00Z', agora)).toBe('1 h 05 min')
    expect(tempoDecorrido(null)).toBeNull()
  })
})
