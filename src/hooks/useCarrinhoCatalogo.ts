import { useCallback, useEffect, useState } from "react"
import { chaveLocalDoEstabelecimento } from "@/services/tenant"
import type { TipoVenda } from "@/services/lojaOnlineService"
import { chaveMontagem, type MontagemPizza } from "@/features/pizzaria/montagem"
import { chaveCombo, type EntradaCombo } from "@/features/pizzaria/combos"
import { chaveComplementos, type EntradaComplementos } from "@/features/complementos/complementos"

export interface ItemCarrinhoCatalogo {
  produtoId: string
  varianteId: string | null
  varianteNome: string | null
  quantidade: number
  /** Pizza montada (módulo Pizzaria); o preço é recalculado no servidor */
  pizza?: MontagemPizza | null
  /** Combo fechado montado (módulo Pizzaria); preço fixo conferido no servidor */
  combo?: EntradaCombo | null
  /** Complementos e observação do item (módulo Complementos); valor conferido no servidor */
  complementos?: EntradaComplementos | null
}

export const chaveItem = (item: Pick<ItemCarrinhoCatalogo, "produtoId" | "varianteId"> & { pizza?: MontagemPizza | null; combo?: EntradaCombo | null; complementos?: EntradaComplementos | null }) =>
  item.pizza ? `${item.produtoId}:pizza:${chaveMontagem(item.pizza)}`
    : item.combo ? `${item.produtoId}:combo:${chaveCombo(item.combo)}`
    : `${item.produtoId}:${item.varianteId ?? ""}${item.complementos ? `:compl:${chaveComplementos(item.complementos)}` : ""}`

function ler<T>(chave: string, padrao: T): T {
  try {
    const bruto = localStorage.getItem(chave)
    return bruto ? (JSON.parse(bruto) as T) : padrao
  } catch {
    return padrao
  }
}

function gravar(chave: string, valor: unknown) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor))
  } catch {
    /* navegador sem storage: carrinho vive só na memória */
  }
}

/**
 * Carrinho do catálogo público de UMA loja (guardado por estabelecimento no
 * navegador). Guarda só IDs e quantidades; os preços são sempre calculados a
 * partir dos produtos carregados — e recalculados no servidor.
 */
export function useCarrinhoCatalogo(estabelecimentoId: string | null) {
  const chaveStorage = chaveLocalDoEstabelecimento("carrinho_catalogo", estabelecimentoId)
  const [itens, setItens] = useState<ItemCarrinhoCatalogo[]>(() => {
    const salvos = ler<ItemCarrinhoCatalogo[]>(chaveStorage, [])
    return Array.isArray(salvos) ? salvos.filter(i => i?.produtoId && i.quantidade > 0) : []
  })

  const chaveModo = chaveLocalDoEstabelecimento("modo_venda", estabelecimentoId)
  const [modo, setModo] = useState<TipoVenda>(() => (ler<TipoVenda>(chaveModo, "varejo") === "atacado" ? "atacado" : "varejo"))

  useEffect(() => gravar(chaveStorage, itens), [chaveStorage, itens])
  useEffect(() => gravar(chaveModo, modo), [chaveModo, modo])

  const adicionar = useCallback((novo: ItemCarrinhoCatalogo) => {
    setItens(atuais => {
      const chave = chaveItem(novo)
      const existente = atuais.find(i => chaveItem(i) === chave)
      if (existente) {
        return atuais.map(i => (chaveItem(i) === chave ? { ...i, quantidade: i.quantidade + novo.quantidade } : i))
      }
      return [...atuais, novo]
    })
  }, [])

  const alterarQuantidade = useCallback((chave: string, quantidade: number) => {
    setItens(atuais =>
      quantidade <= 0
        ? atuais.filter(i => chaveItem(i) !== chave)
        : atuais.map(i => (chaveItem(i) === chave ? { ...i, quantidade } : i))
    )
  }, [])

  /** Troca um item por outro (pizza editada no carrinho); junta se ficar igual a outra */
  const substituir = useCallback((chaveAntiga: string, novo: ItemCarrinhoCatalogo) => {
    setItens(atuais => {
      const semAntigo = atuais.filter(i => chaveItem(i) !== chaveAntiga)
      const chave = chaveItem(novo)
      const igual = semAntigo.find(i => chaveItem(i) === chave)
      if (igual) return semAntigo.map(i => (chaveItem(i) === chave ? { ...i, quantidade: Math.min(i.quantidade + novo.quantidade, 99) } : i))
      const posicao = atuais.findIndex(i => chaveItem(i) === chaveAntiga)
      const lista = [...semAntigo]
      lista.splice(posicao < 0 ? lista.length : posicao, 0, novo)
      return lista
    })
  }, [])

  const remover = useCallback((chave: string) => {
    setItens(atuais => atuais.filter(i => chaveItem(i) !== chave))
  }, [])

  const limpar = useCallback(() => setItens([]), [])

  /** Remove itens de produtos que saíram do catálogo */
  const manterApenas = useCallback((produtoIds: Set<string>) => {
    setItens(atuais => {
      const filtrados = atuais.filter(i => produtoIds.has(i.produtoId))
      return filtrados.length === atuais.length ? atuais : filtrados
    })
  }, [])

  const quantidadeTotal = itens.reduce((soma, i) => soma + i.quantidade, 0)

  return { itens, modo, setModo, adicionar, alterarQuantidade, substituir, remover, limpar, manterApenas, quantidadeTotal }
}
