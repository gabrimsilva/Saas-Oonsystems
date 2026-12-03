/**
 * Entregadores e entregas da loja selecionada (módulo Entregadores do Food).
 * Cadastro: administradores. Disponibilidade e atribuição: qualquer usuário
 * da loja, por funções do banco que registram horário e usuário.
 */

import { supabase } from '@/lib/supabase'
import { tenantId } from '@/services/tenant'

export interface Entregador {
  id: string
  nome: string
  whatsapp: string
  ativo: boolean
  disponivel: boolean
  observacoes: string | null
  criado_em: string
}

export type StatusEntrega = 'atribuida' | 'em_rota' | 'concluida' | 'cancelada'

export interface Entrega {
  id: string
  pedido_ref: string
  codigo_pedido: string | null
  bairro: string | null
  entregador_id: string | null
  entregador_nome: string | null
  status: StatusEntrega
  atribuido_em: string | null
  saiu_em: string | null
  concluido_em: string | null
  cancelado_em: string | null
  criado_em: string
}

export const ROTULO_STATUS_ENTREGA: Record<StatusEntrega, string> = {
  atribuida: 'Aguardando saída',
  em_rota: 'Em rota',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
}

export interface FiltroEntregas {
  de?: string // yyyy-mm-dd
  ate?: string
  entregadorId?: string
  bairro?: string
  status?: StatusEntrega | ''
}

function falha(acao: string, error: { message: string; code?: string } | null): never {
  const msg = error?.message ?? 'erro desconhecido'
  if (error?.code === '23503') throw new Error('Este entregador tem entregas no histórico: desative em vez de excluir')
  if (error?.code === '23514') throw new Error(`${acao}: confira o WhatsApp (10 a 13 dígitos)`)
  if (error?.code === '42501' || /row-level security/i.test(msg)) throw new Error(`${acao}: sem permissão`)
  throw new Error(`${acao}: ${msg}`)
}

const CAMPOS_ENTREGA = 'id, pedido_ref, codigo_pedido, bairro, entregador_id, entregador_nome, status, atribuido_em, saiu_em, concluido_em, cancelado_em, criado_em'

export const entregadoresService = {
  async listar(): Promise<Entregador[]> {
    const { data, error } = await supabase
      .from('entregadores')
      .select('id, nome, whatsapp, ativo, disponivel, observacoes, criado_em')
      .eq('estabelecimento_id', tenantId())
      .order('nome')
    if (error) falha('Erro ao carregar os entregadores', error)
    return (data ?? []) as Entregador[]
  },

  async salvar(e: Omit<Entregador, 'id' | 'criado_em'> & { id?: string }): Promise<void> {
    const linha = {
      nome: e.nome.trim(),
      whatsapp: e.whatsapp.replace(/\D/g, ''),
      ativo: e.ativo,
      disponivel: e.disponivel,
      observacoes: e.observacoes?.trim() || null,
      estabelecimento_id: tenantId(),
      atualizado_em: new Date().toISOString(),
    }
    const { error } = e.id
      ? await supabase.from('entregadores').update(linha).eq('id', e.id)
      : await supabase.from('entregadores').insert(linha)
    if (error) falha('Erro ao salvar o entregador', error)
  },

  async excluir(id: string): Promise<void> {
    const { error } = await supabase.from('entregadores').delete().eq('id', id)
    if (error) falha('Erro ao excluir o entregador', error)
  },

  async definirDisponivel(id: string, disponivel: boolean): Promise<void> {
    const { error } = await supabase.rpc('entregador_definir_disponivel', { p_entregador_id: id, p_disponivel: disponivel })
    if (error) falha('Erro ao alterar a disponibilidade', error)
  },

  /** Vincula/troca (ou desvincula com null) o entregador do pedido */
  async atribuir(pedidoId: string, entregadorId: string | null): Promise<void> {
    const { error } = await supabase.rpc('entrega_atribuir', { p_pedido_id: pedidoId, p_entregador_id: entregadorId })
    if (error) throw new Error(error.message)
  },

  /** Entregas em aberto dos pedidos do Kanban */
  async entregasAbertas(): Promise<Entrega[]> {
    const { data, error } = await supabase
      .from('entregas')
      .select(CAMPOS_ENTREGA)
      .eq('estabelecimento_id', tenantId())
      .in('status', ['atribuida', 'em_rota'])
    if (error) falha('Erro ao carregar as entregas', error)
    return (data ?? []) as Entrega[]
  },

  async historico(f: FiltroEntregas): Promise<Entrega[]> {
    let q = supabase.from('entregas').select(CAMPOS_ENTREGA).eq('estabelecimento_id', tenantId())
    if (f.de) q = q.gte('criado_em', new Date(`${f.de}T00:00:00`).toISOString())
    if (f.ate) q = q.lte('criado_em', new Date(`${f.ate}T23:59:59.999`).toISOString())
    if (f.entregadorId) q = q.eq('entregador_id', f.entregadorId)
    if (f.bairro) q = q.ilike('bairro', f.bairro)
    if (f.status) q = q.eq('status', f.status)
    const { data, error } = await q.order('criado_em', { ascending: false }).limit(1000)
    if (error) falha('Erro ao carregar o histórico', error)
    return (data ?? []) as Entrega[]
  },
}

/** Minutos entre saída e conclusão (só entregas concluídas com os dois horários) */
export function duracaoMinutos(e: Pick<Entrega, 'status' | 'saiu_em' | 'concluido_em'>): number | null {
  if (e.status !== 'concluida' || !e.saiu_em || !e.concluido_em) return null
  const min = (Date.parse(e.concluido_em) - Date.parse(e.saiu_em)) / 60000
  return min >= 0 ? Math.round(min) : null
}

/** Indicadores do histórico */
export function indicadoresEntregas(lista: Entrega[]) {
  const concluidas = lista.filter((e) => e.status === 'concluida')
  const andamento = lista.filter((e) => e.status === 'atribuida' || e.status === 'em_rota').length
  const duracoes = concluidas.map(duracaoMinutos).filter((d): d is number => d !== null)
  const media = duracoes.length ? Math.round(duracoes.reduce((a, b) => a + b, 0) / duracoes.length) : null
  const porEntregador = new Map<string, number>()
  for (const e of concluidas) {
    const nome = e.entregador_nome ?? 'Sem entregador'
    porEntregador.set(nome, (porEntregador.get(nome) ?? 0) + 1)
  }
  return {
    concluidas: concluidas.length,
    andamento,
    mediaMinutos: media,
    porEntregador: [...porEntregador].map(([nome, qtd]) => ({ nome, qtd })).sort((a, b) => b.qtd - a.qtd),
  }
}
