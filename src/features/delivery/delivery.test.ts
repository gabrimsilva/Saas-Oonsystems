import { describe, expect, it } from 'vitest'
import {
  bloqueioDosPedidos, ENDERECO_VAZIO, faltaNoEndereco, faltaParaMinimo, formatarCepDigitado,
  normalizarConfigDelivery, taxaDeEntrega, textoPrevisao, type ConfigDeliveryPublica,
} from './delivery'

const cfg = (p: Partial<ConfigDeliveryPublica> = {}): ConfigDeliveryPublica => ({
  aceita_entrega: true, aceita_retirada: true, tipo_taxa: 'fixa', taxa_fixa: 7, pedido_minimo_entrega: 30,
  previsao_entrega_min: 45, previsao_retirada_min: 20, bloquear_fora_horario: true, pausado: false,
  mensagem_pausa: null, aberto_agora: true, bairros: [{ id: 'b1', nome: 'Centro', taxa: 5.5 }], ...p,
})
const end = { ...ENDERECO_VAZIO, rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR' }

describe('delivery no checkout (mesmas regras do servidor)', () => {
  it('normaliza números que chegam como texto do banco', () => {
    const c = normalizarConfigDelivery({ aceita_entrega: true, taxa_fixa: '6.50', pedido_minimo_entrega: '30', bairros: [{ id: 'x', nome: 'Centro', taxa: '4' }] })!
    expect(c.taxa_fixa).toBe(6.5)
    expect(c.bairros[0].taxa).toBe(4)
    expect(normalizarConfigDelivery(null)).toBeNull()
  })

  it('taxa fixa, por bairro e retirada sem taxa', () => {
    expect(taxaDeEntrega(cfg(), 'entrega', null)).toBe(7)
    expect(taxaDeEntrega(cfg({ tipo_taxa: 'bairro' }), 'entrega', 'b1')).toBe(5.5)
    expect(taxaDeEntrega(cfg({ tipo_taxa: 'bairro' }), 'entrega', null)).toBeNull()
    expect(taxaDeEntrega(cfg(), 'retirada', null)).toBe(0)
    expect(taxaDeEntrega(null, 'entrega', null)).toBe(0)
  })

  it('pedido mínimo só na entrega', () => {
    expect(faltaParaMinimo(cfg(), 'entrega', 25)).toBe(5)
    expect(faltaParaMinimo(cfg(), 'entrega', 30)).toBe(0)
    expect(faltaParaMinimo(cfg(), 'retirada', 5)).toBe(0)
  })

  it('endereço obrigatório e bairro da lista quando a taxa é por bairro', () => {
    expect(faltaNoEndereco(cfg(), end)).toBeNull()
    expect(faltaNoEndereco(cfg(), { ...end, numero: '' })).toMatch(/número/)
    expect(faltaNoEndereco(cfg(), { ...end, uf: 'Paraná' })).toMatch(/UF/)
    expect(faltaNoEndereco(cfg({ tipo_taxa: 'bairro' }), end)).toMatch(/bairros atendidos/)
    expect(faltaNoEndereco(cfg({ tipo_taxa: 'bairro' }), { ...end, bairro_id: 'b1' })).toBeNull()
    expect(faltaNoEndereco(cfg(), { ...end, cep: '123' })).toMatch(/CEP/)
  })

  it('loja pausada ou fechada bloqueia; previsão e CEP formatados', () => {
    expect(bloqueioDosPedidos(cfg({ pausado: true, mensagem_pausa: 'Voltamos às 19h' }))).toBe('Voltamos às 19h')
    expect(bloqueioDosPedidos(cfg({ aberto_agora: false }))).toMatch(/fechada/)
    expect(bloqueioDosPedidos(cfg({ aberto_agora: false, bloquear_fora_horario: false }))).toBeNull()
    expect(textoPrevisao(cfg(), 'entrega')).toBe('Entrega em até 45 min')
    expect(textoPrevisao(cfg({ previsao_retirada_min: null }), 'retirada')).toBeNull()
    expect(formatarCepDigitado('80010000')).toBe('80010-000')
  })
})
