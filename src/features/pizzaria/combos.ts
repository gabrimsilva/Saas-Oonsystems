/**
 * Combos fechados (módulo Pizzaria): o cliente monta as pizzas (sabores e
 * ingredientes a tirar, sem borda e sem adicionais) e escolhe as opções;
 * o preço é o do combo. O banco (combo_precificar) confere tudo.
 */

import { montagemVazia, validarMontagem, type CardapioPizza, type MontagemPizza } from './montagem'

export interface ItemComboCardapio {
  id: string
  tipo: 'pizza' | 'produto' | 'escolha'
  quantidade: number
  rotulo: string | null
  produto: { id: string; nome: string } | null
  tamanho: { id: string; nome: string; max_sabores: number } | null
  opcoes: Array<{ id: string; nome: string }> | null
}

export interface ComboCardapio {
  id: string
  nome: string
  descricao: string | null
  imagem: string | null
  preco: number
  itens: ItemComboCardapio[]
}

/** O que o cliente escolheu (vai para o servidor) */
export interface EntradaCombo {
  combo_id: string
  itens: Array<{ item_id: string; pizzas?: MontagemPizza[]; escolhas?: string[] }>
}

export function normalizarCombos(bruto: unknown): ComboCardapio[] {
  if (!Array.isArray(bruto)) return []
  return (bruto as ComboCardapio[]).map((c) => ({ ...c, preco: Number(c.preco) || 0, itens: c.itens ?? [] }))
}

/** Entrada inicial: pizzas vazias no tamanho do combo, escolhas em branco */
export function entradaVazia(c: ComboCardapio): EntradaCombo {
  return {
    combo_id: c.id,
    itens: c.itens
      .filter((i) => i.tipo !== 'produto')
      .map((i) =>
        i.tipo === 'pizza'
          ? { item_id: i.id, pizzas: Array.from({ length: i.quantidade }, () => montagemVazia(i.tamanho?.id ?? '')) }
          : { item_id: i.id, escolhas: Array.from({ length: i.quantidade }, () => '') },
      ),
  }
}

/** O que falta para fechar o combo, ou null */
export function faltaNoCombo(c: ComboCardapio, e: EntradaCombo, cardapio: CardapioPizza | null): string | null {
  for (const item of c.itens) {
    const dado = e.itens.find((x) => x.item_id === item.id)
    if (item.tipo === 'escolha') {
      const escolhas = dado?.escolhas ?? []
      if (escolhas.length !== item.quantidade || escolhas.some((id) => !item.opcoes?.some((o) => o.id === id))) {
        return `Escolha: ${item.rotulo}`
      }
    }
    if (item.tipo === 'pizza') {
      const pizzas = dado?.pizzas ?? []
      if (pizzas.length !== item.quantidade) return 'Monte as pizzas do combo'
      for (const p of pizzas) {
        if (p.borda_id || p.adicionais.length) return 'Combo fechado: sem borda e sem adicionais'
        if (!cardapio || validarMontagem(cardapio, item.produto!.id, { ...p, tamanho_id: item.tamanho!.id })) return 'Monte as pizzas do combo'
      }
    }
  }
  return null
}

/** Texto curto para o carrinho */
export function descreverCombo(c: ComboCardapio, e: EntradaCombo, cardapio: CardapioPizza | null): string[] {
  const nomeSabor = (id: string) => cardapio?.sabores.find((s) => s.id === id)?.nome ?? '?'
  const linhas: string[] = []
  for (const item of c.itens) {
    const dado = e.itens.find((x) => x.item_id === item.id)
    if (item.tipo === 'produto') linhas.push(`${item.quantidade}x ${item.produto?.nome}`)
    if (item.tipo === 'escolha') {
      for (const id of dado?.escolhas ?? []) linhas.push(`1x ${item.opcoes?.find((o) => o.id === id)?.nome ?? '?'}`)
    }
    if (item.tipo === 'pizza') {
      for (const p of dado?.pizzas ?? []) {
        const n = p.sabores.length
        linhas.push(`Pizza ${item.tamanho?.nome}: ${p.sabores.map((s) => (n > 1 ? `1/${n} ${nomeSabor(s)}` : nomeSabor(s))).join(', ')}`)
      }
    }
  }
  return linhas
}

/** Chave estável para juntar combos iguais no carrinho */
export function chaveCombo(e: EntradaCombo): string {
  return JSON.stringify(
    [...e.itens]
      .sort((a, b) => a.item_id.localeCompare(b.item_id))
      .map((i) => [i.item_id, (i.escolhas ?? []).slice().sort(), (i.pizzas ?? []).map((p) => [[...p.sabores].sort(), [...p.removidos].sort(), p.observacoes.trim()])]),
  )
}
