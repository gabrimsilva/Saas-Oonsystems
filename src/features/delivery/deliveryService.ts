/**
 * Configuração de delivery da loja selecionada (módulo Delivery do Food).
 * RLS: todos da loja leem; só administradores gravam; sem o módulo, nada.
 */

import { supabase } from '@/lib/supabase'
import { tenantId } from '@/services/tenant'

export interface ConfigDelivery {
  aceita_entrega: boolean
  aceita_retirada: boolean
  tipo_taxa: 'fixa' | 'bairro'
  taxa_fixa: number
  pedido_minimo_entrega: number
  previsao_entrega_min: number | null
  previsao_retirada_min: number | null
  bloquear_fora_horario: boolean
  pausado: boolean
  mensagem_pausa: string | null
}

export interface BairroAtendido {
  id: string
  nome: string
  taxa: number
  ativo: boolean
  ordem: number
}

export const CONFIG_DELIVERY_PADRAO: ConfigDelivery = {
  aceita_entrega: true,
  aceita_retirada: true,
  tipo_taxa: 'fixa',
  taxa_fixa: 0,
  pedido_minimo_entrega: 0,
  previsao_entrega_min: null,
  previsao_retirada_min: null,
  bloquear_fora_horario: false,
  pausado: false,
  mensagem_pausa: null,
}

function falha(acao: string, error: { message: string; code?: string } | null): never {
  const msg = error?.message ?? 'erro desconhecido'
  if (error?.code === '23505') throw new Error(`${acao}: já existe um bairro com esse nome`)
  if (/delivery_config_atendimento/.test(msg)) throw new Error('Deixe ao menos entrega ou retirada ligada')
  if (error?.code === '42501' || /row-level security/i.test(msg)) throw new Error(`${acao}: sem permissão (só administradores, com o módulo Delivery ligado)`)
  throw new Error(`${acao}: ${msg}`)
}

/** Confere antes de salvar; devolve a mensagem de erro ou null */
export function validarConfigDelivery(c: ConfigDelivery, bairrosAtivos: number): string | null {
  if (!c.aceita_entrega && !c.aceita_retirada) return 'Deixe ao menos entrega ou retirada ligada'
  if (c.aceita_entrega && c.tipo_taxa === 'bairro' && bairrosAtivos === 0) return 'Cadastre ao menos um bairro ativo para cobrar taxa por bairro'
  for (const m of [c.previsao_entrega_min, c.previsao_retirada_min]) {
    if (m !== null && (!Number.isInteger(m) || m < 1 || m > 600)) return 'A previsão deve ficar entre 1 e 600 minutos'
  }
  return null
}

export const deliveryService = {
  async obterConfig(): Promise<ConfigDelivery> {
    const { data, error } = await supabase.from('delivery_config').select('*').eq('estabelecimento_id', tenantId()).maybeSingle()
    if (error) falha('Erro ao carregar o delivery', error)
    if (!data) return { ...CONFIG_DELIVERY_PADRAO }
    return {
      aceita_entrega: data.aceita_entrega,
      aceita_retirada: data.aceita_retirada,
      tipo_taxa: data.tipo_taxa,
      taxa_fixa: Number(data.taxa_fixa) || 0,
      pedido_minimo_entrega: Number(data.pedido_minimo_entrega) || 0,
      previsao_entrega_min: data.previsao_entrega_min,
      previsao_retirada_min: data.previsao_retirada_min,
      bloquear_fora_horario: data.bloquear_fora_horario,
      pausado: data.pausado,
      mensagem_pausa: data.mensagem_pausa,
    }
  },

  async salvarConfig(c: ConfigDelivery): Promise<void> {
    const { error } = await supabase.from('delivery_config').upsert({
      ...c,
      mensagem_pausa: c.mensagem_pausa?.trim() || null,
      estabelecimento_id: tenantId(),
      atualizado_em: new Date().toISOString(),
    })
    if (error) falha('Erro ao salvar o delivery', error)
  },

  async listarBairros(): Promise<BairroAtendido[]> {
    const { data, error } = await supabase
      .from('delivery_bairros')
      .select('id, nome, taxa, ativo, ordem')
      .eq('estabelecimento_id', tenantId())
      .order('ordem')
      .order('nome')
    if (error) falha('Erro ao carregar os bairros', error)
    return ((data ?? []) as BairroAtendido[]).map((b) => ({ ...b, taxa: Number(b.taxa) || 0 }))
  },

  async salvarBairro(b: Omit<BairroAtendido, 'id'> & { id?: string }): Promise<void> {
    const linha = { nome: b.nome.trim(), taxa: b.taxa, ativo: b.ativo, ordem: b.ordem, estabelecimento_id: tenantId() }
    const { error } = b.id
      ? await supabase.from('delivery_bairros').update(linha).eq('id', b.id)
      : await supabase.from('delivery_bairros').insert(linha)
    if (error) falha('Erro ao salvar o bairro', error)
  },

  async excluirBairro(id: string): Promise<void> {
    const { error } = await supabase.from('delivery_bairros').delete().eq('id', id)
    if (error) falha('Erro ao excluir o bairro', error)
  },
}
