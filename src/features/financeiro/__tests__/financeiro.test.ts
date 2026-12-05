import { describe, expect, it } from 'vitest'
import {
  contasEmAlerta,
  diasParaVencer,
  formatarDocumento,
  lancamentoParcela,
  resumoLancamentos,
  situacao,
  type ContaPagar,
  type ParcelaVenda,
} from '../financeiroService'
import { documentoValido, totaisPorFornecedor } from '../telas/FornecedoresPage'
import { lerResumo, situacaoDiferenca } from '@/features/caixa/caixaService'
import { filtrarMenu } from '@/components/layout/navegacao'

const hoje = new Date(2026, 11, 10, 15, 0) // 10/12/2026 à tarde

const conta = (p: Partial<ContaPagar>): ContaPagar => ({
  id: 'x', fornecedor_id: null, descricao: 'c', categoria: 'outros', documento_numero: null, valor: 100,
  vencimento: '2026-12-10', recorrencia: 'unica', pago_em: null, valor_pago: null, forma: null, observacao: null,
  conta_anterior_id: null, ...p,
})

describe('vencimentos', () => {
  it('conta dias pela data local, sem fuso', () => {
    expect(diasParaVencer('2026-12-10', hoje)).toBe(0)
    expect(diasParaVencer('2026-12-17', hoje)).toBe(7)
    expect(diasParaVencer('2026-12-09', hoje)).toBe(-1)
  })
  it('situação: quitada, vencida, hoje, próxima (até 7 dias) e a vencer', () => {
    expect(situacao('2026-12-01', '2026-12-02', hoje)).toBe('quitada')
    expect(situacao('2026-12-09', null, hoje)).toBe('vencida')
    expect(situacao('2026-12-10', null, hoje)).toBe('hoje')
    expect(situacao('2026-12-17', null, hoje)).toBe('proxima')
    expect(situacao('2026-12-18', null, hoje)).toBe('a_vencer')
  })
  it('alerta do menu conta vencidas e as que vencem em até 7 dias (não as pagas)', () => {
    const lista = [
      conta({ vencimento: '2026-12-01' }),
      conta({ vencimento: '2026-12-15' }),
      conta({ vencimento: '2026-12-30' }),
      conta({ vencimento: '2026-12-11', pago_em: '2026-12-10', valor_pago: 100 }),
    ]
    expect(contasEmAlerta(lista, hoje)).toBe(2)
  })
})

describe('resumo', () => {
  it('soma vencidas, próximas, 30 dias, em aberto e quitado no mês (valor pago)', () => {
    const r = resumoLancamentos([
      { valor: 50, vencimento: '2026-12-05', quitadaEm: null, valorQuitado: null },
      { valor: 30, vencimento: '2026-12-12', quitadaEm: null, valorQuitado: null },
      { valor: 20, vencimento: '2027-01-05', quitadaEm: null, valorQuitado: null },
      { valor: 100, vencimento: '2026-12-01', quitadaEm: '2026-12-03', valorQuitado: 105 },
      { valor: 70, vencimento: '2026-11-01', quitadaEm: '2026-11-02', valorQuitado: 70 },
    ], '2026-12', hoje)
    expect(r.vencidas).toEqual({ qtd: 1, valor: 50 })
    expect(r.proximas).toEqual({ qtd: 1, valor: 30 })
    expect(r.em30).toEqual({ qtd: 2, valor: 50 })
    expect(r.emAberto).toEqual({ qtd: 3, valor: 100 })
    expect(r.quitadoNoMes).toEqual({ qtd: 1, valor: 105 })
  })
  it('parcela de venda paga usa a data do pagamento', () => {
    const p: ParcelaVenda = { id: 'p', sale_id: 's', numero_parcela: 1, valor: 40, data_vencimento: '2026-12-20', pago: true,
      pago_em: '2026-12-08T13:00:00Z', venda_numero: '10', cliente: null, total_parcelas: 2 }
    expect(lancamentoParcela(p)).toEqual({ valor: 40, vencimento: '2026-12-20', quitadaEm: '2026-12-08', valorQuitado: 40 })
    expect(lancamentoParcela({ ...p, pago: false, pago_em: null }).quitadaEm).toBeNull()
  })
})

describe('fornecedores', () => {
  it('valida CPF e CNPJ (vazio é aceito)', () => {
    expect(documentoValido('')).toBe(true)
    expect(documentoValido('529.982.247-25')).toBe(true)
    expect(documentoValido('11.222.333/0001-81')).toBe(true)
    expect(documentoValido('11.222.333/0001-82')).toBe(false)
    expect(documentoValido('111.111.111-11')).toBe(false)
    expect(documentoValido('1234')).toBe(false)
  })
  it('formata documento', () => {
    expect(formatarDocumento('11222333000181')).toBe('11.222.333/0001-81')
    expect(formatarDocumento('52998224725')).toBe('529.982.247-25')
  })
  it('totais por fornecedor: em aberto, vencido e pago', () => {
    const t = totaisPorFornecedor([
      conta({ fornecedor_id: 'a', valor: 100, vencimento: '2026-12-01' }),
      conta({ fornecedor_id: 'a', valor: 50, vencimento: '2026-12-20' }),
      conta({ fornecedor_id: 'a', valor: 80, pago_em: '2026-11-10', valor_pago: 82 }),
      conta({ fornecedor_id: null, valor: 999 }),
    ], hoje)
    expect(t.get('a')).toEqual({ emAberto: 150, vencido: 100, pago12m: 82, contas: 3 })
    expect(t.size).toBe(1)
  })
})

describe('caixa', () => {
  it('diferença do fechamento por centavos', () => {
    expect(situacaoDiferenca(0.001)).toBe('confere')
    expect(situacaoDiferenca(5)).toBe('sobra')
    expect(situacaoDiferenca(-0.5)).toBe('falta')
  })
  it('lê o resumo do banco (números em texto)', () => {
    const r = lerResumo({ abertura: '150.00', formas: { CASH: '20.5' }, canais: {}, quantidade_vendas: 2, total_vendas: '20.5',
      vendas_dinheiro: '20.5', suprimentos: 0, sangrias: '10', esperado_dinheiro: '160.50' })
    expect(r.abertura).toBe(150)
    expect(r.formas.CASH).toBe(20.5)
    expect(r.esperado_dinheiro).toBe(160.5)
    expect(r.valor_contado).toBeUndefined()
  })
})

describe('menu Financeiro', () => {
  const itemFinanceiro = (pode: (p: string) => boolean) =>
    filtrarMenu(pode).flatMap((g) => g.itens).find((i) => i.id === 'metricas')

  it('abre nas Métricas quando permitido', () => {
    expect(itemFinanceiro(() => true)?.destino).toBe('metricas')
    expect(itemFinanceiro(() => true)?.titulo).toBe('Financeiro')
  })
  it('sem Métricas, mas com Contas a receber, abre direto nessa aba', () => {
    expect(itemFinanceiro((p) => p === 'contas-receber')?.destino).toBe('contas-receber')
  })
  it('sem nenhuma aba, o item some', () => {
    expect(itemFinanceiro((p) => p === 'pdv')).toBeUndefined()
  })
})
