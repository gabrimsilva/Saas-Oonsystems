// Testes com dados simulados (nenhuma comunicação com a Brasil NFe).
import { describe, expect, it } from 'vitest'
import {
  codigoFormaPagamento,
  documentoValido,
  itensDaOrigem,
  montarNotaNfce,
  normalizarRetornoConsulta,
  normalizarRetornoEmissao,
  pagamentosDaOrigem,
  pendenciasDoPerfil,
  podeCancelar,
  proximaTentativa,
  ratearDiferenca,
  type EntradaNota,
  type PerfilFiscal,
} from '../../../../supabase/functions/_shared/fiscal/notaNfce'

const simples: PerfilFiscal = { ncm: '21069090', cfop: '5102', origem: 0, cst_icms: '102', cst_pis: '49', cst_cofins: '49' }
const bebida: PerfilFiscal = { ncm: '22021000', cfop: '5405', origem: 0, cst_icms: '500', cst_pis: '04', cst_cofins: '04', cest: '0300700', gtin: '7894900011517' }

function entrada(parcial: Partial<EntradaNota> = {}): EntradaNota {
  return {
    crt: 1,
    ambiente: 2,
    identificador: 'doc-1-1',
    itens: [
      { produtoId: 'p1', nome: 'X-Burger', quantidade: 2, valorTotal: 50, tipo: 'produto' },
      { produtoId: 'p2', nome: 'Coca 2L', quantidade: 1, valorTotal: 13, tipo: 'produto' },
    ],
    pagamentos: [{ forma: 'CASH', valor: 63 }],
    valorTotal: 63,
    entrega: false,
    fiscalDosProdutos: { p1: simples, p2: bebida },
    ...parcial,
  }
}

describe('codigoFormaPagamento', () => {
  it('mapeia as formas do sistema para o tPag', () => {
    expect(codigoFormaPagamento('CASH')).toBe('01')
    expect(codigoFormaPagamento('dinheiro')).toBe('01')
    expect(codigoFormaPagamento('CREDIT')).toBe('03')
    expect(codigoFormaPagamento('cartaoDebito')).toBe('04')
    expect(codigoFormaPagamento('A_PRAZO')).toBe('05')
    expect(codigoFormaPagamento('VA')).toBe('10')
    expect(codigoFormaPagamento('VR')).toBe('11')
    expect(codigoFormaPagamento('PIX')).toBe('20')
    expect(codigoFormaPagamento('PIX', true)).toBe('17')
    expect(codigoFormaPagamento('boleto?')).toBe('99')
  })
})

describe('ratearDiferenca', () => {
  it('sem diferença não gera desconto nem acréscimo', () => {
    expect(ratearDiferenca([10, 20], 30)).toEqual({ desconto: [0, 0], outras: [0, 0] })
  })
  it('desconto proporcional fecha no centavo', () => {
    const r = ratearDiferenca([10, 20, 3.33], 30)
    const soma = r.desconto.reduce((a, b) => a + b, 0)
    expect(Math.round(soma * 100)).toBe(333)
    expect(r.outras).toEqual([0, 0, 0])
  })
  it('taxa de entrega vira outras despesas', () => {
    const r = ratearDiferenca([40, 10], 57)
    expect(r.outras).toEqual([5.6, 1.4])
  })
})

describe('itensDaOrigem e pagamentosDaOrigem', () => {
  it('usa o valor final do item (pizza, combo e produto)', () => {
    const itens = itensDaOrigem([
      { produto: { id: 'a', nome: 'Pizza' }, quantidade: 1, precoUnitario: 60, precoTotal: 60, pizza: { tamanho_nome: 'Grande' } },
      { produto: { id: 'b', nome: 'Combo casal' }, quantidade: 2, precoUnitario: 30, combo: {} },
      { produto: { id: 'c', nome: 'Brinde' }, quantidade: 1, precoTotal: 0 },
    ])
    expect(itens).toEqual([
      { produtoId: 'a', nome: 'Pizza Grande', quantidade: 1, valorTotal: 60, tipo: 'pizza' },
      { produtoId: 'b', nome: 'Combo casal', quantidade: 2, valorTotal: 60, tipo: 'combo' },
    ])
  })
  it('pagamento dividido gera duas formas', () => {
    expect(
      pagamentosDaOrigem({ total: 50, forma_pagamento_dividido: true, pagamento_1_tipo: 'PIX', pagamento_1_valor: 20, pagamento_2_tipo: 'CASH', pagamento_2_valor: 30 }),
    ).toEqual([{ forma: 'PIX', valor: 20 }, { forma: 'CASH', valor: 30 }])
  })
  it('dinheiro com troco guarda o valor recebido', () => {
    expect(pagamentosDaOrigem({ payment_method: 'CASH', total: 63, needs_change: true, change_amount: 100 })[0].valorRecebido).toBe(100)
  })
})

describe('pendenciasDoPerfil', () => {
  it('não aceita produto sem cadastro fiscal', () => {
    expect(pendenciasDoPerfil(null, 1)).toEqual(['sem informações fiscais'])
  })
  it('aponta campos que faltam sem inventar valores', () => {
    expect(pendenciasDoPerfil({ ncm: '123' }, 3)).toEqual(['NCM', 'CFOP', 'origem da mercadoria', 'CST do ICMS', 'CST do PIS', 'CST da COFINS'])
  })
  it('CFOP fora da NFC-e é recusado', () => {
    expect(pendenciasDoPerfil({ ...simples, cfop: '5949' }, 1)).toContain('CFOP 5949 não é aceito na NFC-e')
  })
  it('CSOSN no regime normal é recusado', () => {
    expect(pendenciasDoPerfil(simples, 3)[0]).toMatch(/CST 102/)
  })
  it('regra de tributação da Brasil NFe dispensa CST e alíquotas', () => {
    expect(pendenciasDoPerfil({ ncm: '21069090', codigo_tributacao: 'LANCHES' }, 3)).toEqual([])
  })
  it('CST 00 exige alíquota', () => {
    expect(pendenciasDoPerfil({ ...simples, cst_icms: '00' }, 3)).toContain('alíquota do ICMS')
  })
})

describe('documentoValido', () => {
  it('valida CPF e CNPJ', () => {
    expect(documentoValido('529.982.247-25')).toBe(true)
    expect(documentoValido('111.111.111-11')).toBe(false)
    expect(documentoValido('11.222.333/0001-81')).toBe(true)
    expect(documentoValido('11.222.333/0001-80')).toBe(false)
  })
})

describe('montarNotaNfce', () => {
  it('monta a NFC-e de balcão', () => {
    const r = montarNotaNfce(entrada())
    expect(r.ok).toBe(true)
    const p = r.payload as any
    expect(p.ModeloDocumento).toBe(65)
    expect(p.TipoAmbiente).toBe(2)
    expect(p.IndicadorPresenca).toBe(1)
    expect(p.IdentificadorInterno).toBe('doc-1-1')
    expect(p.ValorTotal).toBe(63)
    expect(p.Produtos).toHaveLength(2)
    expect(p.Produtos[0]).toMatchObject({ NCM: '21069090', CFOP: '5102', Quantidade: 2, ValorUnitario: 25, ValorTotal: 50, EAN: 'SEM GTIN' })
    expect(p.Produtos[0].Imposto.ICMS).toEqual({ CodSituacaoTributaria: '102' })
    expect(p.Produtos[1]).toMatchObject({ CEST: '0300700', EAN: '7894900011517' })
    expect(p.Pagamentos).toEqual([{ FormaPagamento: '01', IndicadorPagamento: 0, VlPago: 63 }])
    expect(p.Cliente).toBeUndefined()
  })

  it('desconto da comanda é rateado e informado', () => {
    const r = montarNotaNfce(entrada({ valorTotal: 56.7, pagamentos: [{ forma: 'PIX', valor: 56.7 }] }))
    const p = r.payload as any
    expect(p.ValorDesconto).toBe(6.3)
    expect(p.Produtos[0].ValorDesconto + p.Produtos[1].ValorDesconto).toBeCloseTo(6.3, 2)
    expect(p.Pagamentos[0].FormaPagamento).toBe('20')
  })

  it('dinheiro com troco e cartão em pagamento combinado', () => {
    const r = montarNotaNfce(
      entrada({ pagamentos: [{ forma: 'CASH', valor: 23, valorRecebido: 50 }, { forma: 'CREDIT', valor: 40 }] }),
    )
    const p = r.payload as any
    expect(p.Pagamentos).toEqual([
      { FormaPagamento: '01', IndicadorPagamento: 0, VlPago: 50, VlTroco: 27 },
      { FormaPagamento: '03', IndicadorPagamento: 0, VlPago: 40, TipoIntegracao: 2 },
    ])
  })

  it('entrega em domicílio identifica o destinatário', () => {
    const r = montarNotaNfce(
      entrada({
        valorTotal: 70,
        pagamentos: [{ forma: 'PIX', valor: 70, pixDinamico: true }],
        entrega: true,
        destinatario: { documento: '52998224725', nome: 'Maria', endereco: { cep: '89000-000', logradouro: 'Rua A', numero: '10', bairro: 'Centro', municipio: 'Blumenau', uf: 'sc' } },
      }),
    )
    const p = r.payload as any
    expect(p.IndicadorPresenca).toBe(4)
    expect(p.Cliente).toMatchObject({ CpfCnpj: '52998224725', NmCliente: 'Maria', Endereco: { Cep: '89000000', Uf: 'SC' } })
    expect(p.Produtos[0].ValorOutrasDespesas + p.Produtos[1].ValorOutrasDespesas).toBeCloseTo(7, 2)
  })

  it('envia a nota por e-mail só quando a loja pede e o e-mail é válido', () => {
    const base = { documento: '52998224725', email: 'maria@exemplo.com' }
    const com = montarNotaNfce(entrada({ destinatario: base, enviarEmail: true })).payload as any
    expect(com.EnviarEmail).toBe(true)
    expect(com.Cliente.Contato).toEqual({ Email: 'maria@exemplo.com' })
    const sem = montarNotaNfce(entrada({ destinatario: base })).payload as any
    expect(sem.EnviarEmail).toBeUndefined()
    const invalido = montarNotaNfce(entrada({ destinatario: { ...base, email: 'x@' }, enviarEmail: true })).payload as any
    expect(invalido.EnviarEmail).toBeUndefined()
  })

  it('pizza e combo usam o perfil padrão da loja', () => {
    const r = montarNotaNfce(
      entrada({
        itens: [
          { produtoId: 'linha', nome: 'Pizza Grande', quantidade: 1, valorTotal: 60, tipo: 'pizza' },
          { produtoId: 'combo', nome: 'Combo', quantidade: 1, valorTotal: 3, tipo: 'combo' },
        ],
        fiscalDosProdutos: {},
        perfilPizza: simples,
        perfilCombo: simples,
      }),
    )
    expect(r.ok).toBe(true)
  })

  it('não monta nota com produto sem cadastro, CPF inválido ou pagamento divergente', () => {
    const r = montarNotaNfce(
      entrada({ fiscalDosProdutos: { p1: simples }, destinatario: { documento: '12345678900' }, pagamentos: [{ forma: 'CASH', valor: 60 }] }),
    )
    expect(r.ok).toBe(false)
    expect(r.pendencias).toEqual([
      'Coca 2L: sem informações fiscais',
      'CPF/CNPJ do consumidor inválido.',
      'A soma dos pagamentos não confere com o total da venda.',
    ])
  })

  it('regime normal com CST 00 calcula o ICMS', () => {
    const r = montarNotaNfce(
      entrada({ crt: 3, fiscalDosProdutos: { p1: { ...simples, cst_icms: '00', aliquota_icms: 17, cst_pis: '01', aliquota_pis: 1.65, cst_cofins: '01', aliquota_cofins: 7.6 }, p2: { ...bebida, cst_icms: '60' } } }),
    )
    const p = r.payload as any
    expect(p.Produtos[0].Imposto.ICMS).toEqual({ CodSituacaoTributaria: '00', BaseCalculo: 50, AliquotaICMS: 17, ValorIcms: 8.5 })
    expect(p.Produtos[0].Imposto.PIS).toEqual({ CodSituacaoTributaria: '01', Aliquota: 1.65, BaseCalculo: 50 })
  })
})

describe('retornos da Brasil NFe', () => {
  it('autorizada', () => {
    const r = normalizarRetornoEmissao({
      Base64Xml: 'eG1s', Base64File: 'cGRm',
      ReturnNF: { Numero: 12, Serie: '1', ChaveNF: '4'.repeat(44), NumeroProtocolo: '135', CodStatusRespostaSefaz: 100, DsStatusRespostaSefaz: 'Autorizado o uso da NF-e', Ok: true },
      Error: null, Avisos: [],
    })
    expect(r).toMatchObject({ status: 'autorizada', numero: 12, serie: '1', codigoSefaz: 100, xmlBase64: 'eG1s', pdfBase64: 'cGRm' })
  })
  it('rejeitada pela SEFAZ', () => {
    const r = normalizarRetornoEmissao({ ReturnNF: { CodStatusRespostaSefaz: 778, DsStatusRespostaSefaz: 'NCM inexistente', Ok: false } })
    expect(r).toMatchObject({ status: 'rejeitada', codigoSefaz: 778, transitorio: false })
  })
  it('erro da API: token inválido não é passageiro, manutenção é', () => {
    expect(normalizarRetornoEmissao({ status: 2, erros: [{ codigo: 'BR0000', descricao: 'Token inválido!' }] })).toMatchObject({ status: 'rejeitada', transitorio: false })
    expect(normalizarRetornoEmissao({ status: 2, erros: [{ codigo: 'BR0003', descricao: 'Manutenção' }] })).toMatchObject({ status: 'erro_comunicacao', transitorio: true })
  })
  it('resposta vazia é falha de comunicação', () => {
    expect(normalizarRetornoEmissao(null).status).toBe('erro_comunicacao')
  })
  it('consulta encontra a nota autorizada depois de um timeout', () => {
    const r = normalizarRetornoConsulta({ Encontrada: true, Nota: { Chave: '1'.repeat(44), CodStatusResposta: 100, DsStatusResposta: 'Autorizado', NumeroProtocolo: '9' } })
    expect(r).toMatchObject({ encontrada: true, status: 'autorizada', protocolo: '9' })
    expect(normalizarRetornoConsulta({ Encontrada: false })).toMatchObject({ encontrada: false })
  })
})

describe('tentativas e cancelamento', () => {
  it('tentativas automáticas param na quinta', () => {
    const agora = new Date('2026-12-01T10:00:00Z')
    expect(proximaTentativa(0, agora)?.toISOString()).toBe('2026-12-01T10:01:00.000Z')
    expect(proximaTentativa(5, agora)).toBeNull()
  })
  it('cancelamento só em até 30 minutos', () => {
    const agora = new Date('2026-12-01T10:30:00Z')
    expect(podeCancelar('2026-12-01T10:00:00Z', agora)).toBe(true)
    expect(podeCancelar('2026-12-01T09:59:00Z', agora)).toBe(false)
    expect(podeCancelar(null, agora)).toBe(false)
  })
})
