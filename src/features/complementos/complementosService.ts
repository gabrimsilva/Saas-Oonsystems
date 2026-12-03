/**
 * Complementos (módulo opcional, OonSystems Food): cadastro de grupos e
 * opções, vínculo com produtos, vitrine e preço oficial.
 * A segurança está no banco: RLS por loja, só administradores gravam e nada
 * funciona sem o módulo ligado para o cliente.
 */

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { tenantId } from '@/services/tenant'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { normalizarMapa, type EntradaComplementos, type MapaComplementos } from './complementos'

export interface OpcaoCadastro {
  id?: string
  nome: string
  preco: number
  ativo: boolean
}

export interface GrupoCadastro {
  id: string
  nome: string
  descricao: string | null
  minimo: number
  maximo: number
  permite_repetir: boolean
  ativo: boolean
  ordem: number
  opcoes: Array<OpcaoCadastro & { id: string }>
  /** Produtos que mostram este grupo */
  produtos: string[]
}

export type GrupoParaSalvar = Omit<GrupoCadastro, 'id' | 'opcoes'> & { id?: string; opcoes: OpcaoCadastro[] }

/** Cópia gravada no item (complementos_precificar) + o que foi escolhido */
export interface ComplementosDoItem {
  versao: number
  uid: string
  entrada: EntradaComplementos & { produto_id: string }
  produto: { id: string; nome: string }
  detalhes: string[]
  adicional_unitario: number
  quantidade: number
  total_adicional: number
}

function falha(acao: string, error: { message: string; code?: string } | null): never {
  const msg = error?.message ?? 'erro desconhecido'
  if (error?.code === '23514') throw new Error(`${acao}: confira mínimo, máximo e preços`)
  if (error?.code === '42501' || /row-level security/i.test(msg)) {
    throw new Error(`${acao}: sem permissão (só administradores, com o módulo Complementos ligado)`)
  }
  throw new Error(`${acao}: ${msg}`)
}

/** Erro de cadastro (mensagem para a pessoa) ou null */
export function validarGrupo(g: GrupoParaSalvar): string | null {
  if (!g.nome.trim()) return 'Informe o nome do grupo'
  if (g.nome.trim().length > 80) return 'Nome do grupo com mais de 80 caracteres'
  if (!Number.isInteger(g.minimo) || g.minimo < 0 || g.minimo > 50) return 'Mínimo deve ser de 0 a 50'
  if (!Number.isInteger(g.maximo) || g.maximo < 1 || g.maximo > 50) return 'Máximo deve ser de 1 a 50'
  if (g.maximo < g.minimo) return 'O máximo não pode ser menor que o mínimo'
  if (g.opcoes.length === 0) return 'Cadastre ao menos uma opção'
  for (const o of g.opcoes) {
    if (!o.nome.trim()) return 'Toda opção precisa de nome'
    if (o.nome.trim().length > 80) return `Opção "${o.nome.slice(0, 20)}…" com mais de 80 caracteres`
    if (!Number.isFinite(o.preco) || o.preco < 0 || o.preco > 99999) return `Preço inválido em "${o.nome}"`
  }
  const ativas = g.opcoes.filter((o) => o.ativo).length
  if (g.ativo && g.minimo > 0 && ativas < (g.permite_repetir ? 1 : g.minimo)) {
    return `Grupo obrigatório precisa de ${g.permite_repetir ? '1 opção ativa' : `${g.minimo} opções ativas`}`
  }
  return null
}

export const complementosService = {
  async listarGrupos(): Promise<GrupoCadastro[]> {
    const estab = tenantId()
    const [{ data: grupos, error }, { data: opcoes, error: e2 }, { data: vinculos, error: e3 }] = await Promise.all([
      supabase.from('complemento_grupos').select('id, nome, descricao, minimo, maximo, permite_repetir, ativo, ordem')
        .eq('estabelecimento_id', estab).order('ordem').order('nome'),
      supabase.from('complemento_opcoes').select('id, grupo_id, nome, preco, ativo, ordem')
        .eq('estabelecimento_id', estab).order('ordem').order('nome'),
      supabase.from('produto_complemento_grupos').select('produto_id, grupo_id').eq('estabelecimento_id', estab),
    ])
    if (error) falha('Erro ao carregar os grupos', error)
    if (e2) falha('Erro ao carregar as opções', e2)
    if (e3) falha('Erro ao carregar os produtos dos grupos', e3)
    return (grupos ?? []).map((g) => ({
      ...g,
      minimo: Number(g.minimo),
      maximo: Number(g.maximo),
      opcoes: (opcoes ?? []).filter((o) => o.grupo_id === g.id).map((o) => ({ id: o.id, nome: o.nome, preco: Number(o.preco), ativo: o.ativo })),
      produtos: (vinculos ?? []).filter((v) => v.grupo_id === g.id).map((v) => v.produto_id),
    }))
  },

  /** Produtos comuns da loja (os que podem ter complementos) */
  async listarProdutos(): Promise<Array<{ id: string; nome: string; categoria_nome: string | null; ativo: boolean }>> {
    const { data, error } = await supabase
      .from('produtos')
      .select('id, nome, categoria_nome, ativo, tipo')
      .eq('estabelecimento_id', tenantId())
      .order('nome')
    if (error) falha('Erro ao carregar os produtos', error)
    return (data ?? []).filter((p) => (p.tipo ?? 'simples') === 'simples').map(({ tipo: _t, ...p }) => p)
  },

  /**
   * Grava o grupo, as opções (mantém o id das que ficaram: carrinhos e
   * comandas abertas continuam válidos) e os produtos ligados.
   */
  async salvarGrupo(g: GrupoParaSalvar): Promise<void> {
    const erro = validarGrupo(g)
    if (erro) throw new Error(erro)
    const estab = tenantId()
    const linha = {
      nome: g.nome.trim(),
      descricao: g.descricao?.trim() || null,
      minimo: g.minimo,
      maximo: g.maximo,
      permite_repetir: g.permite_repetir,
      ativo: g.ativo,
      ordem: g.ordem,
      estabelecimento_id: estab,
      atualizado_em: new Date().toISOString(),
    }
    const { data, error } = g.id
      ? await supabase.from('complemento_grupos').update(linha).eq('id', g.id).select('id').single()
      : await supabase.from('complemento_grupos').insert(linha).select('id').single()
    if (error) falha('Erro ao salvar o grupo', error)
    const grupoId = (data as { id: string }).id

    // Opções: remove as que saíram, atualiza as que ficaram, cria as novas
    const manter = g.opcoes.filter((o) => o.id).map((o) => o.id as string)
    let apagar = supabase.from('complemento_opcoes').delete().eq('grupo_id', grupoId)
    if (manter.length) apagar = apagar.not('id', 'in', `(${manter.join(',')})`)
    const { error: erroApagar } = await apagar
    if (erroApagar) falha('Erro ao salvar as opções', erroApagar)
    for (const [ordem, o] of g.opcoes.entries()) {
      const dados = { nome: o.nome.trim(), preco: Math.round(o.preco * 100) / 100, ativo: o.ativo, ordem }
      const { error: erroOp } = o.id
        ? await supabase.from('complemento_opcoes').update(dados).eq('id', o.id).eq('grupo_id', grupoId)
        : await supabase.from('complemento_opcoes').insert({ ...dados, grupo_id: grupoId, estabelecimento_id: estab })
      if (erroOp) falha('Erro ao salvar as opções', erroOp)
    }

    // Produtos ligados ao grupo
    const { error: erroVinc } = await supabase.from('produto_complemento_grupos').delete().eq('grupo_id', grupoId)
    if (erroVinc) falha('Erro ao salvar os produtos do grupo', erroVinc)
    if (g.produtos.length) {
      const { error: erroIns } = await supabase.from('produto_complemento_grupos').insert(
        g.produtos.map((produto_id) => ({ produto_id, grupo_id: grupoId, estabelecimento_id: estab, ordem: g.ordem })),
      )
      if (erroIns) falha('Erro ao salvar os produtos do grupo', erroIns)
    }
  },

  async excluirGrupo(id: string): Promise<void> {
    const { error } = await supabase.from('complemento_grupos').delete().eq('id', id)
    if (error) falha('Erro ao excluir o grupo', error)
  },

  /** Grupos por produto (vitrine); null = loja sem o módulo */
  async buscarDoCardapio(estabelecimentoId: string): Promise<MapaComplementos | null> {
    const { data, error } = await supabase.rpc('catalogo_complementos', { p_estabelecimento_id: estabelecimentoId })
    if (error) {
      console.error('Erro ao carregar os complementos:', error)
      return null
    }
    return normalizarMapa(data)
  },
}

const novoUid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `cp-${Date.now()}-${Math.random().toString(36).slice(2)}`

/** Pede ao banco o valor oficial dos complementos e as linhas (erro com a mensagem do banco) */
export async function precificarComplementos(produtoId: string, entrada: EntradaComplementos, quantidade: number, uid?: string): Promise<ComplementosDoItem> {
  const e = { produto_id: produtoId, escolhas: entrada.escolhas, observacao: entrada.observacao.trim() }
  const { data, error } = await supabase.rpc('complementos_precificar', {
    p_estabelecimento_id: tenantId(),
    p_entrada: { ...e, quantidade },
  })
  if (error) throw new Error(error.message)
  const r = data as Record<string, unknown>
  return {
    ...(r as unknown as ComplementosDoItem),
    uid: uid ?? novoUid(),
    entrada: e,
    adicional_unitario: Number(r.adicional_unitario),
    total_adicional: Number(r.total_adicional),
  }
}

/** Grupos por produto da loja atual (PDV e comandas); null sem o módulo */
export function useComplementosVenda() {
  const { estabelecimentoAtual } = useEstabelecimento()
  const estab = estabelecimentoAtual?.id
  const [mapa, setMapa] = useState<MapaComplementos | null>(null)
  const carregar = useCallback(async () => {
    if (!estab) return
    setMapa(await complementosService.buscarDoCardapio(estab))
  }, [estab])
  useEffect(() => { void carregar() }, [carregar])
  return { mapa, recarregar: carregar }
}
