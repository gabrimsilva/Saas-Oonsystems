/**
 * Caixa do PDV: abertura (fundo de troco), suprimento, sangria e fechamento
 * com conferência do dinheiro. As contas (vendas por forma, esperado em
 * dinheiro) são feitas no banco (caixa_resumo), que também grava o fechamento.
 */

import { supabase } from '@/lib/supabase'
import { tenantId } from '@/services/tenant'

export interface SessaoCaixa {
  id: string
  status: 'aberto' | 'fechado'
  aberto_por_nome: string | null
  aberto_em: string
  valor_abertura: number
  observacao_abertura: string | null
  fechado_por_nome: string | null
  fechado_em: string | null
  valor_contado: number | null
  valor_esperado: number | null
  diferenca: number | null
  resumo: ResumoCaixa | null
  observacao_fechamento: string | null
}

export interface MovimentoCaixa {
  id: string
  tipo: 'suprimento' | 'sangria'
  valor: number
  motivo: string | null
  criado_por_nome: string | null
  criado_em: string
}

export interface ResumoCaixa {
  abertura: number
  /** CASH, PIX, DEBIT, CREDIT, OUTROS */
  formas: Record<string, number>
  /** PDV, DELIVERY, COMANDA... */
  canais: Record<string, number>
  quantidade_vendas: number
  total_vendas: number
  vendas_dinheiro: number
  suprimentos: number
  sangrias: number
  esperado_dinheiro: number
  valor_contado?: number
  diferenca?: number
}

export const ROTULO_FORMA_CAIXA: Record<string, string> = {
  CASH: 'Dinheiro',
  PIX: 'PIX',
  DEBIT: 'Cartão de débito',
  CREDIT: 'Cartão de crédito',
  OUTROS: 'Outras formas',
}

export const ROTULO_CANAL_CAIXA: Record<string, string> = {
  PDV: 'PDV (balcão)',
  DELIVERY: 'Delivery / pedidos online',
  COMANDA: 'Comandas',
}

const n = (v: unknown) => Number(v) || 0

/** Números do jsonb vêm como texto às vezes: normaliza */
export function lerResumo(r: unknown): ResumoCaixa {
  const o = (r ?? {}) as Record<string, unknown>
  const mapa = (x: unknown) => Object.fromEntries(Object.entries((x ?? {}) as Record<string, unknown>).map(([k, v]) => [k, n(v)]))
  return {
    abertura: n(o.abertura),
    formas: mapa(o.formas),
    canais: mapa(o.canais),
    quantidade_vendas: n(o.quantidade_vendas),
    total_vendas: n(o.total_vendas),
    vendas_dinheiro: n(o.vendas_dinheiro),
    suprimentos: n(o.suprimentos),
    sangrias: n(o.sangrias),
    esperado_dinheiro: n(o.esperado_dinheiro),
    valor_contado: o.valor_contado === undefined ? undefined : n(o.valor_contado),
    diferenca: o.diferenca === undefined ? undefined : n(o.diferenca),
  }
}

/** Diferença do fechamento: sobra (+), falta (−) ou confere */
export function situacaoDiferenca(diferenca: number): 'confere' | 'sobra' | 'falta' {
  const c = Math.round(diferenca * 100)
  return c === 0 ? 'confere' : c > 0 ? 'sobra' : 'falta'
}

const normalizarSessao = (s: SessaoCaixa): SessaoCaixa => ({
  ...s,
  valor_abertura: n(s.valor_abertura),
  valor_contado: s.valor_contado === null ? null : n(s.valor_contado),
  valor_esperado: s.valor_esperado === null ? null : n(s.valor_esperado),
  diferenca: s.diferenca === null ? null : n(s.diferenca),
  resumo: s.resumo ? lerResumo(s.resumo) : null,
})

const falha = (msg: string, e: { message?: string } | null) => {
  if (e) throw new Error(e.message && !/permission|42501/i.test(e.message) ? e.message : msg)
}

export const caixaService = {
  /** Caixa aberto da loja (ou null). Lança erro se as tabelas não existirem. */
  async caixaAberto(): Promise<SessaoCaixa | null> {
    const { data, error } = await supabase
      .from('caixa_sessoes').select('*').eq('estabelecimento_id', tenantId()).eq('status', 'aberto').maybeSingle()
    falha('Não foi possível consultar o caixa', error)
    return data ? normalizarSessao(data as SessaoCaixa) : null
  },

  async exigirCaixaAberto(): Promise<boolean> {
    const { data } = await supabase.from('caixa_config').select('exigir_caixa_aberto').eq('estabelecimento_id', tenantId()).maybeSingle()
    return !!data?.exigir_caixa_aberto
  },

  async definirExigirCaixaAberto(exigir: boolean): Promise<void> {
    const { error } = await supabase
      .from('caixa_config')
      .upsert({ estabelecimento_id: tenantId(), exigir_caixa_aberto: exigir, atualizado_em: new Date().toISOString() })
    falha('Não foi possível salvar a configuração do caixa', error)
  },

  async abrir(valor: number, observacao?: string): Promise<string> {
    const { data, error } = await supabase.rpc('caixa_abrir', { p_estabelecimento_id: tenantId(), p_valor: valor, p_observacao: observacao || null })
    falha('Não foi possível abrir o caixa', error)
    return data as string
  },

  async movimentar(sessaoId: string, tipo: 'suprimento' | 'sangria', valor: number, motivo?: string): Promise<void> {
    const { error } = await supabase.rpc('caixa_movimentar', { p_sessao_id: sessaoId, p_tipo: tipo, p_valor: valor, p_motivo: motivo || null })
    falha(`Não foi possível registrar a ${tipo}`, error)
  },

  async resumo(sessaoId: string): Promise<ResumoCaixa> {
    const { data, error } = await supabase.rpc('caixa_resumo', { p_sessao_id: sessaoId })
    falha('Não foi possível calcular o resumo do caixa', error)
    return lerResumo(data)
  },

  async fechar(sessaoId: string, valorContado: number, observacao?: string): Promise<ResumoCaixa> {
    const { data, error } = await supabase.rpc('caixa_fechar', { p_sessao_id: sessaoId, p_valor_contado: valorContado, p_observacao: observacao || null })
    falha('Não foi possível fechar o caixa', error)
    return lerResumo(data)
  },

  async movimentos(sessaoId: string): Promise<MovimentoCaixa[]> {
    const { data, error } = await supabase.from('caixa_movimentos').select('*').eq('sessao_id', sessaoId).order('criado_em')
    falha('Não foi possível carregar os movimentos', error)
    return ((data ?? []) as MovimentoCaixa[]).map((m) => ({ ...m, valor: n(m.valor) }))
  },

  async historico(limite = 60): Promise<SessaoCaixa[]> {
    const { data, error } = await supabase
      .from('caixa_sessoes').select('*').eq('estabelecimento_id', tenantId()).order('aberto_em', { ascending: false }).limit(limite)
    falha('Não foi possível carregar o histórico de caixas', error)
    return ((data ?? []) as SessaoCaixa[]).map(normalizarSessao)
  },
}
