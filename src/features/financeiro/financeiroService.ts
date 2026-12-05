/**
 * Financeiro da loja: fornecedores, contas a pagar e contas a receber.
 * Contas a pagar e fornecedores vêm com o módulo Métricas; contas a receber é
 * um módulo à parte. As regras de vencimento são as mesmas das contas da
 * plataforma (vencida, vence hoje, em até 7 dias).
 */

import { supabase } from '@/lib/supabase'
import { tenantId } from '@/services/tenant'

export type Recorrencia = 'unica' | 'mensal' | 'anual'
export type FormaQuitacao = 'pix' | 'boleto' | 'cartao' | 'transferencia' | 'dinheiro' | 'outro'
export type CategoriaPagar =
  | 'mercadorias' | 'aluguel' | 'contas_consumo' | 'pessoal' | 'impostos'
  | 'servicos' | 'manutencao' | 'marketing' | 'taxas' | 'outros'
export type CategoriaReceber = 'vendas' | 'servicos' | 'convenio' | 'aluguel' | 'reembolso' | 'outros'

export const ROTULO_CATEGORIA_PAGAR: Record<CategoriaPagar, string> = {
  mercadorias: 'Mercadorias e insumos',
  aluguel: 'Aluguel',
  contas_consumo: 'Água, luz, gás e internet',
  pessoal: 'Pessoal e salários',
  impostos: 'Impostos',
  servicos: 'Serviços de terceiros',
  manutencao: 'Manutenção',
  marketing: 'Marketing',
  taxas: 'Taxas e tarifas',
  outros: 'Outros',
}

export const ROTULO_CATEGORIA_RECEBER: Record<CategoriaReceber, string> = {
  vendas: 'Vendas',
  servicos: 'Serviços',
  convenio: 'Convênio',
  aluguel: 'Aluguel',
  reembolso: 'Reembolso',
  outros: 'Outros',
}

export const ROTULO_RECORRENCIA: Record<Recorrencia, string> = { unica: 'Única', mensal: 'Mensal', anual: 'Anual' }

export const ROTULO_FORMA: Record<FormaQuitacao, string> = {
  pix: 'PIX',
  boleto: 'Boleto',
  cartao: 'Cartão',
  transferencia: 'Transferência',
  dinheiro: 'Dinheiro',
  outro: 'Outro',
}

export interface Fornecedor {
  id: string
  nome: string
  documento: string | null
  contato: string | null
  telefone: string | null
  email: string | null
  categoria_padrao: CategoriaPagar | null
  prazo_pagamento_dias: number | null
  observacoes: string | null
  ativo: boolean
  criado_em: string
}

export type DadosFornecedor = Omit<Fornecedor, 'id' | 'criado_em'>

export interface ContaPagar {
  id: string
  fornecedor_id: string | null
  descricao: string
  categoria: CategoriaPagar
  documento_numero: string | null
  valor: number
  vencimento: string
  recorrencia: Recorrencia
  pago_em: string | null
  valor_pago: number | null
  forma: FormaQuitacao | null
  observacao: string | null
  conta_anterior_id: string | null
}

export type DadosContaPagar = Pick<ContaPagar,
  'fornecedor_id' | 'descricao' | 'categoria' | 'documento_numero' | 'valor' | 'vencimento' | 'recorrencia' | 'observacao'>

export interface ContaReceber {
  id: string
  descricao: string
  cliente_nome: string | null
  cliente_telefone: string | null
  categoria: CategoriaReceber
  documento_numero: string | null
  valor: number
  vencimento: string
  recorrencia: Recorrencia
  recebido_em: string | null
  valor_recebido: number | null
  forma: FormaQuitacao | null
  observacao: string | null
  conta_anterior_id: string | null
}

export type DadosContaReceber = Pick<ContaReceber,
  'descricao' | 'cliente_nome' | 'cliente_telefone' | 'categoria' | 'documento_numero' | 'valor' | 'vencimento' | 'recorrencia' | 'observacao'>

/** Parcela de venda A Prazo (já existente no PDV) */
export interface ParcelaVenda {
  id: string
  sale_id: string
  numero_parcela: number
  valor: number
  data_vencimento: string
  pago: boolean
  pago_em: string | null
  venda_numero: string | null
  cliente: string | null
  total_parcelas: number | null
}

// ------------------------------------------------------------------ regras
export type Situacao = 'quitada' | 'vencida' | 'hoje' | 'proxima' | 'a_vencer'

/** Até quantos dias o vencimento conta como "próximo" (alerta visual) */
export const DIAS_PROXIMO = 7
const DIA_MS = 86_400_000

const dataLocal = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(a, m - 1, d)
}

export const hojeIso = (hoje = new Date()) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-${p(hoje.getDate())}`
}

/** Dias até o vencimento pela data local (negativo = vencida) */
export function diasParaVencer(vencimento: string, hoje = new Date()): number {
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())
  return Math.round((dataLocal(vencimento).getTime() - base.getTime()) / DIA_MS)
}

export function situacao(vencimento: string, quitadaEm: string | null, hoje = new Date()): Situacao {
  if (quitadaEm) return 'quitada'
  const dias = diasParaVencer(vencimento, hoje)
  if (dias < 0) return 'vencida'
  if (dias === 0) return 'hoje'
  return dias <= DIAS_PROXIMO ? 'proxima' : 'a_vencer'
}

interface Lancamento { valor: number; vencimento: string; quitadaEm: string | null; valorQuitado: number | null }

/** Totais: vencidas, a vencer em 7 e 30 dias, quitado no mês (yyyy-mm) e total em aberto */
export function resumoLancamentos(lista: Lancamento[], mes: string, hoje = new Date()) {
  const abertos = lista.filter((l) => !l.quitadaEm)
  const soma = (xs: Lancamento[], campo: 'valor' | 'valorQuitado' = 'valor') => xs.reduce((t, l) => t + (Number(l[campo]) || 0), 0)
  const dias = (l: Lancamento) => diasParaVencer(l.vencimento, hoje)
  const vencidas = abertos.filter((l) => dias(l) < 0)
  const proximas = abertos.filter((l) => dias(l) >= 0 && dias(l) <= DIAS_PROXIMO)
  const em30 = abertos.filter((l) => dias(l) >= 0 && dias(l) <= 30)
  const quitadasNoMes = lista.filter((l) => l.quitadaEm?.startsWith(mes))
  return {
    vencidas: { qtd: vencidas.length, valor: soma(vencidas) },
    proximas: { qtd: proximas.length, valor: soma(proximas) },
    em30: { qtd: em30.length, valor: soma(em30) },
    emAberto: { qtd: abertos.length, valor: soma(abertos) },
    quitadoNoMes: { qtd: quitadasNoMes.length, valor: soma(quitadasNoMes, 'valorQuitado') },
  }
}

export const lancamentoPagar = (c: ContaPagar): Lancamento => ({ valor: c.valor, vencimento: c.vencimento, quitadaEm: c.pago_em, valorQuitado: c.valor_pago })
export const lancamentoReceber = (c: ContaReceber): Lancamento => ({ valor: c.valor, vencimento: c.vencimento, quitadaEm: c.recebido_em, valorQuitado: c.valor_recebido })
export const lancamentoParcela = (p: ParcelaVenda): Lancamento => ({
  valor: p.valor, vencimento: p.data_vencimento, quitadaEm: p.pago ? (p.pago_em ?? p.data_vencimento).slice(0, 10) : null, valorQuitado: p.pago ? p.valor : null,
})

/** Quantas contas a pagar pedem atenção (vencidas ou vencendo em até 7 dias) */
export const contasEmAlerta = (contas: Pick<ContaPagar, 'vencimento' | 'pago_em'>[], hoje = new Date()) =>
  contas.filter((c) => !c.pago_em && diasParaVencer(c.vencimento, hoje) <= DIAS_PROXIMO).length

export const somenteDigitos = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '')

export function formatarDocumento(doc: string | null): string {
  const d = somenteDigitos(doc)
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return doc ?? ''
}

export const formatarData = (iso: string | null) => (iso ? dataLocal(iso).toLocaleDateString('pt-BR') : '—')

// ---------------------------------------------------------------- banco
const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v) || 0)
const texto = (v: string | null | undefined) => (v ?? '').trim() || null
const erro = (msg: string, e: { message?: string } | null) => {
  if (e) throw new Error(e.message ? `${msg}: ${e.message}` : msg)
}

/** Pagas/recebidas dos últimos 12 meses + todas as em aberto */
const desde12Meses = () => {
  const d = new Date()
  return hojeIso(new Date(d.getFullYear() - 1, d.getMonth(), 1))
}

export const financeiroService = {
  // ------------------------------------------------------- fornecedores
  async listarFornecedores(): Promise<Fornecedor[]> {
    const { data, error } = await supabase.from('fornecedores').select('*').eq('estabelecimento_id', tenantId()).order('nome')
    erro('Não foi possível carregar os fornecedores', error)
    return (data ?? []) as Fornecedor[]
  },

  async salvarFornecedor(dados: DadosFornecedor, id?: string): Promise<Fornecedor> {
    const registro = {
      nome: dados.nome.trim(),
      documento: somenteDigitos(dados.documento) || null,
      contato: texto(dados.contato),
      telefone: texto(dados.telefone),
      email: texto(dados.email),
      categoria_padrao: dados.categoria_padrao || null,
      prazo_pagamento_dias: dados.prazo_pagamento_dias ?? null,
      observacoes: texto(dados.observacoes),
      ativo: dados.ativo,
    }
    const q = id
      ? supabase.from('fornecedores').update(registro).eq('id', id).select().single()
      : supabase.from('fornecedores').insert({ ...registro, estabelecimento_id: tenantId() }).select().single()
    const { data, error } = await q
    if (error?.code === '23505') throw new Error('Já existe um fornecedor com este CPF/CNPJ.')
    erro('Não foi possível salvar o fornecedor', error)
    return data as Fornecedor
  },

  async excluirFornecedor(id: string): Promise<void> {
    const { error } = await supabase.from('fornecedores').delete().eq('id', id)
    if (error?.code === '23503') throw new Error('Este fornecedor tem contas lançadas. Inative-o em vez de excluir.')
    erro('Não foi possível excluir o fornecedor', error)
  },

  // ------------------------------------------------------ contas a pagar
  async listarContasPagar(): Promise<ContaPagar[]> {
    const { data, error } = await supabase
      .from('contas_pagar')
      .select('*')
      .eq('estabelecimento_id', tenantId())
      .or(`pago_em.is.null,pago_em.gte.${desde12Meses()}`)
      .order('vencimento')
      .limit(3000)
    erro('Não foi possível carregar as contas a pagar', error)
    return ((data ?? []) as ContaPagar[]).map((c) => ({ ...c, valor: Number(c.valor) || 0, valor_pago: numero(c.valor_pago) }))
  },

  /** Só as em aberto (alerta do menu) */
  async contasPagarEmAberto(): Promise<Pick<ContaPagar, 'vencimento' | 'pago_em'>[]> {
    const { data, error } = await supabase
      .from('contas_pagar').select('vencimento, pago_em').eq('estabelecimento_id', tenantId()).is('pago_em', null).limit(3000)
    if (error) return []
    return (data ?? []) as Pick<ContaPagar, 'vencimento' | 'pago_em'>[]
  },

  /** Total pago no período (yyyy-mm-dd, inclusive); estabelecimento null = todos do cliente */
  async totalPagoNoPeriodo(inicio: string, fim: string, estabelecimentoId: string | null): Promise<{ pago: number; qtd: number; emAberto: number; vencidas: number } | null> {
    let pagas = supabase.from('contas_pagar').select('valor_pago').gte('pago_em', inicio).lte('pago_em', fim)
    let abertas = supabase.from('contas_pagar').select('valor, vencimento').is('pago_em', null)
    if (estabelecimentoId) {
      pagas = pagas.eq('estabelecimento_id', estabelecimentoId)
      abertas = abertas.eq('estabelecimento_id', estabelecimentoId)
    }
    const [p, a] = await Promise.all([pagas.limit(5000), abertas.limit(5000)])
    if (p.error || a.error) return null // sem acesso (operador) ou tabela ausente
    const hoje = hojeIso()
    const listaAbertas = (a.data ?? []) as Array<{ valor: number; vencimento: string }>
    return {
      pago: (p.data ?? []).reduce((t, c) => t + (Number((c as { valor_pago: number }).valor_pago) || 0), 0),
      qtd: (p.data ?? []).length,
      emAberto: listaAbertas.reduce((t, c) => t + (Number(c.valor) || 0), 0),
      vencidas: listaAbertas.filter((c) => c.vencimento < hoje).reduce((t, c) => t + (Number(c.valor) || 0), 0),
    }
  },

  async salvarContaPagar(dados: DadosContaPagar, id?: string): Promise<void> {
    const registro = {
      fornecedor_id: dados.fornecedor_id || null,
      descricao: dados.descricao.trim(),
      categoria: dados.categoria,
      documento_numero: texto(dados.documento_numero),
      valor: Math.round(dados.valor * 100) / 100,
      vencimento: dados.vencimento,
      recorrencia: dados.recorrencia,
      observacao: texto(dados.observacao),
    }
    const { error } = id
      ? await supabase.from('contas_pagar').update(registro).eq('id', id)
      : await supabase.from('contas_pagar').insert({ ...registro, estabelecimento_id: tenantId() })
    erro('Não foi possível salvar a conta', error)
  },

  async excluirContaPagar(id: string): Promise<void> {
    const { error } = await supabase.from('contas_pagar').delete().eq('id', id)
    erro('Não foi possível excluir a conta', error)
  },

  /** Registra o pagamento; recorrente cria a próxima (devolve o id dela) */
  async pagarConta(id: string, data: string, valor: number, forma: FormaQuitacao): Promise<string | null> {
    const { data: proxima, error } = await supabase.rpc('conta_pagar_quitar', { p_id: id, p_pago_em: data, p_valor: valor, p_forma: forma })
    erro('Não foi possível registrar o pagamento', error)
    return (proxima as string | null) ?? null
  },

  async desfazerPagamento(id: string): Promise<void> {
    const { error } = await supabase.rpc('conta_pagar_desfazer', { p_id: id })
    erro('Não foi possível desfazer o pagamento', error)
  },

  // ---------------------------------------------------- contas a receber
  async listarContasReceber(): Promise<ContaReceber[]> {
    const { data, error } = await supabase
      .from('contas_receber')
      .select('*')
      .eq('estabelecimento_id', tenantId())
      .or(`recebido_em.is.null,recebido_em.gte.${desde12Meses()}`)
      .order('vencimento')
      .limit(3000)
    erro('Não foi possível carregar as contas a receber', error)
    return ((data ?? []) as ContaReceber[]).map((c) => ({ ...c, valor: Number(c.valor) || 0, valor_recebido: numero(c.valor_recebido) }))
  },

  /** Parcelas das vendas A Prazo (em aberto e pagas nos últimos 12 meses) */
  async listarParcelasVendas(): Promise<ParcelaVenda[]> {
    const { data, error } = await supabase
      .from('sale_installments')
      .select('id, sale_id, numero_parcela, valor, data_vencimento, pago, pago_em, sales(sale_number, customer_name, installments_count)')
      .eq('estabelecimento_id', tenantId())
      .or(`pago.eq.false,pago_em.gte.${desde12Meses()}`)
      .order('data_vencimento')
      .limit(3000)
    erro('Não foi possível carregar as parcelas das vendas a prazo', error)
    type Linha = Omit<ParcelaVenda, 'venda_numero' | 'cliente' | 'total_parcelas'> & {
      sales: { sale_number: string | null; customer_name: string | null; installments_count: number | null } | null
    }
    return ((data ?? []) as unknown as Linha[]).map(({ sales, ...p }) => ({
      ...p,
      valor: Number(p.valor) || 0,
      venda_numero: sales?.sale_number ?? null,
      cliente: sales?.customer_name ?? null,
      total_parcelas: sales?.installments_count ?? null,
    }))
  },

  async salvarContaReceber(dados: DadosContaReceber, id?: string): Promise<void> {
    const registro = {
      descricao: dados.descricao.trim(),
      cliente_nome: texto(dados.cliente_nome),
      cliente_telefone: texto(dados.cliente_telefone),
      categoria: dados.categoria,
      documento_numero: texto(dados.documento_numero),
      valor: Math.round(dados.valor * 100) / 100,
      vencimento: dados.vencimento,
      recorrencia: dados.recorrencia,
      observacao: texto(dados.observacao),
    }
    const { error } = id
      ? await supabase.from('contas_receber').update(registro).eq('id', id)
      : await supabase.from('contas_receber').insert({ ...registro, estabelecimento_id: tenantId() })
    erro('Não foi possível salvar a conta', error)
  },

  async excluirContaReceber(id: string): Promise<void> {
    const { error } = await supabase.from('contas_receber').delete().eq('id', id)
    erro('Não foi possível excluir a conta', error)
  },

  async receberConta(id: string, data: string, valor: number, forma: FormaQuitacao): Promise<string | null> {
    const { data: proxima, error } = await supabase.rpc('conta_receber_quitar', { p_id: id, p_recebido_em: data, p_valor: valor, p_forma: forma })
    erro('Não foi possível registrar o recebimento', error)
    return (proxima as string | null) ?? null
  },

  async desfazerRecebimento(id: string): Promise<void> {
    const { error } = await supabase.rpc('conta_receber_desfazer', { p_id: id })
    erro('Não foi possível desfazer o recebimento', error)
  },
}
