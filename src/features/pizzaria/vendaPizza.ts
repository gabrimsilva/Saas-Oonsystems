/**
 * Pizza no PDV e nas comandas: cardápio da loja, cards das linhas como
 * produtos e o preço oficial (o banco calcula e devolve a cópia do item).
 * Ao gravar a venda/comanda, um gatilho no banco confere cada pizza de novo.
 */

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { tenantId } from '@/services/tenant'
import { lojaOnlineService } from '@/services/lojaOnlineService'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { pizzariaService } from './pizzariaService'
import { precoAPartirDe, type CardapioPizza, type MontagemPizza } from './montagem'
import type { ComboCardapio, EntradaCombo } from './combos'

/** Cópia gravada no item (pizza_precificar) + o que foi escolhido, para conferir e editar */
export interface PizzaDoItem {
  versao: number
  uid: string
  entrada: MontagemPizza & { produto_id: string }
  detalhes: string[]
  produto: { id: string; nome: string }
  tamanho: { id: string; nome: string }
  regra_preco: string
  sabores: Array<{ id: string; nome: string; fracao: string; preco: number }>
  borda: { id: string; nome: string; preco: number } | null
  adicionais: Array<{ id: string; nome: string; quantidade: number; preco: number }>
  removidos: Array<{ id: string; nome: string }>
  observacoes: string | null
  quantidade: number
  preco_base: number
  preco_unitario: number
  custo_unitario: number | null
  total: number
}

/** Cópia do combo gravada no item (combo_precificar) + o que foi escolhido */
export interface ComboDoItem {
  versao: number
  uid: string
  entrada: EntradaCombo
  combo: { id: string; nome: string }
  detalhes: string[]
  estoque: Array<{ produto_id: string; quantidade: number }>
  quantidade: number
  preco_unitario: number
  custo_unitario: number | null
  total: number
}

/** Pede ao banco o preço do combo e a cópia (erro com a mensagem do banco) */
export async function precificarCombo(entrada: EntradaCombo, quantidade: number, uid?: string): Promise<ComboDoItem> {
  const { data, error } = await supabase.rpc('combo_precificar', {
    p_estabelecimento_id: tenantId(),
    p_entrada: { ...entrada, quantidade },
  })
  if (error) throw new Error(error.message)
  const r = data as Record<string, unknown>
  return {
    ...(r as unknown as ComboDoItem),
    uid: uid ?? novoUid(),
    entrada,
    preco_unitario: Number(r.preco_unitario),
    custo_unitario: r.custo_unitario === null ? null : Number(r.custo_unitario),
    total: Number(r.total),
  }
}

export function comboComQuantidade(c: ComboDoItem, quantidade: number): ComboDoItem {
  return { ...c, quantidade, total: Math.round(c.preco_unitario * quantidade * 100) / 100 }
}

/** Combo no formato de produto do PDV/comandas (abre a montagem do combo) */
export interface ComboVenda {
  id: string
  nome: string
  descricao: string
  preco: number
  categoria_nome: string
  imagem_path?: string
  tipo: 'simples'
  ehCombo: true
  ativo: true
  sabores_disponiveis: false
  quantidade_sabores: 0
}

/** Linha de pizza no formato de produto do PDV/comandas */
export interface LinhaPizzaVenda {
  id: string
  nome: string
  descricao: string
  preco: number
  categoria_id?: string
  categoria_nome?: string
  imagem_path?: string
  tipo: 'pizza'
  ativo: true
  sabores_disponiveis: false
  quantidade_sabores: 0
}

const novoUid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `pz-${Date.now()}-${Math.random().toString(36).slice(2)}`

/** Pede ao banco o preço oficial e a cópia da pizza (erro com a mensagem do banco) */
export async function precificarPizza(produtoId: string, montagem: MontagemPizza, quantidade: number, uid?: string): Promise<PizzaDoItem> {
  const entrada = { ...montagem, produto_id: produtoId }
  const { data, error } = await supabase.rpc('pizza_precificar', {
    p_estabelecimento_id: tenantId(),
    p_item: { ...entrada, quantidade },
  })
  if (error) throw new Error(error.message)
  const r = data as Record<string, unknown>
  return {
    ...(r as unknown as PizzaDoItem),
    uid: uid ?? novoUid(),
    entrada,
    preco_base: Number(r.preco_base),
    preco_unitario: Number(r.preco_unitario),
    custo_unitario: r.custo_unitario === null ? null : Number(r.custo_unitario),
    total: Number(r.total),
  }
}

/** Cardápio e linhas de pizza da loja (vazio sem o módulo) */
export function useCardapioPizzaVenda() {
  const { estabelecimentoAtual } = useEstabelecimento()
  const estab = estabelecimentoAtual?.id
  const [cardapio, setCardapio] = useState<CardapioPizza | null>(null)
  const [linhas, setLinhas] = useState<LinhaPizzaVenda[]>([])
  const [combos, setCombos] = useState<ComboCardapio[]>([])

  const carregar = useCallback(async () => {
    if (!estab) return
    const [c, listaCombos] = await Promise.all([lojaOnlineService.buscarCardapioPizza(estab), lojaOnlineService.buscarCombos(estab)])
    setCardapio(c)
    setCombos(listaCombos)
    if (!c) {
      setLinhas([])
      return
    }
    try {
      const todas = await pizzariaService.listarLinhas()
      setLinhas(
        todas.flatMap((l): LinhaPizzaVenda[] => {
          const aPartirDe = l.ativo && c.linhas.some((x) => x.produto_id === l.id) ? precoAPartirDe(c, l.id) : null
          if (aPartirDe === null) return []
          return [{
            id: l.id,
            nome: l.nome,
            descricao: l.descricao ?? '',
            preco: aPartirDe,
            categoria_id: l.categoria_id ?? undefined,
            categoria_nome: l.categoria_nome ?? undefined,
            imagem_path: l.imagem_path ?? undefined,
            tipo: 'pizza',
            ativo: true,
            sabores_disponiveis: false,
            quantidade_sabores: 0,
          }]
        }),
      )
    } catch (e) {
      console.error('Erro ao carregar as pizzas do cardápio', e)
      setLinhas([])
    }
  }, [estab])

  useEffect(() => { carregar() }, [carregar])

  const produtosCombo: ComboVenda[] = combos.map((c) => ({
    id: c.id,
    nome: c.nome,
    descricao: c.descricao ?? '',
    preco: c.preco,
    categoria_nome: 'Combos',
    imagem_path: c.imagem ?? undefined,
    tipo: 'simples',
    ehCombo: true,
    ativo: true,
    sabores_disponiveis: false,
    quantidade_sabores: 0,
  }))

  return { cardapio, linhas, combos, produtosCombo, recarregar: carregar }
}

/** Nome do item no carrinho/comanda: "Pizzas salgadas Grande" */
export const nomeDoItemPizza = (linhaNome: string, pizza: PizzaDoItem) => `${linhaNome} ${pizza.tamanho.nome}`

/** Pizza gravada com a quantidade atual do item (a cópia guarda a do momento da montagem) */
export function pizzaComQuantidade(pizza: PizzaDoItem, quantidade: number): PizzaDoItem {
  return { ...pizza, quantidade, total: Math.round(pizza.preco_unitario * quantidade * 100) / 100 }
}
