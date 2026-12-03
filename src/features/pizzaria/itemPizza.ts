/**
 * Leitura do item de pizza gravado no pedido/venda/comanda (cópia feita pelo
 * banco em pizza_precificar). Pedidos antigos e produtos comuns não têm.
 */

/** Linhas prontas (tamanho, sabores, borda, adicionais, "Sem:", observação) ou null */
export function detalhesPizza(item: unknown): string[] | null {
  // Pizza montada, combo ou complementos (mesmo formato: linhas prontas gravadas pelo banco)
  const i = item as { pizza?: { detalhes?: unknown }; combo?: { detalhes?: unknown }; complementos?: { detalhes?: unknown } } | null
  const detalhes = i?.pizza?.detalhes ?? i?.combo?.detalhes ?? i?.complementos?.detalhes
  return Array.isArray(detalhes) ? detalhes.map(String) : null
}

const escapar = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** Mesmas linhas em HTML para cupom e impressão (texto escapado) */
export function detalhesPizzaHTML(item: unknown, classe = 'item-sub'): string {
  const linhas = detalhesPizza(item)
  if (!linhas) return ''
  return linhas
    .map((l) => {
      const i = l.indexOf(': ')
      return i > 0
        ? `<div class="${classe}"><strong>${escapar(l.slice(0, i))}:</strong> ${escapar(l.slice(i + 2))}</div>`
        : `<div class="${classe}">${escapar(l)}</div>`
    })
    .join('')
}

/**
 * Custo unitário para o lucro nas Métricas.
 * undefined = não é pizza (segue a regra dos produtos comuns).
 * Pizza com custo informado = esse custo; sem custo = o próprio preço (lucro
 * zero: custo desconhecido não vira lucro confirmado).
 */
export function custoUnitarioPizzaParaLucro(item: unknown): number | undefined {
  type Bloco = { custo_unitario?: unknown; preco_unitario?: unknown }
  const i = item as { pizza?: Bloco; combo?: Bloco; precoUnitario?: unknown; preco_unitario?: unknown } | null
  const bloco = i?.pizza ?? i?.combo
  if (!bloco || typeof bloco !== 'object') return undefined
  const custo = bloco.custo_unitario
  if (custo !== null && custo !== undefined && custo !== '' && Number.isFinite(Number(custo))) return Number(custo)
  return Number(i?.precoUnitario ?? i?.preco_unitario ?? bloco.preco_unitario) || 0
}

/**
 * Itens para validar e baixar estoque: o combo vira os produtos dele
 * (lista "estoque" gravada pelo banco); pizza não baixa; demais seguem iguais.
 */
export function itensParaEstoque(itens: unknown[]): Array<{ produtoId: string; quantidade: number; variantId?: string; nome: string }> {
  const saida: Array<{ produtoId: string; quantidade: number; variantId?: string; nome: string }> = []
  for (const bruto of itens ?? []) {
    const item = bruto as {
      produto_id?: string; produto?: { id?: string; nome?: string }; nome?: string; quantidade?: number; variantId?: string
      combo?: { estoque?: Array<{ produto_id: string; quantidade: number }>; combo?: { nome?: string } }; pizza?: unknown
    }
    const qtd = Number(item.quantidade) || 1
    if (item.combo) {
      for (const e of item.combo.estoque ?? []) {
        saida.push({ produtoId: e.produto_id, quantidade: (Number(e.quantidade) || 1) * qtd, nome: `${item.combo.combo?.nome ?? 'Combo'} (item)` })
      }
      continue
    }
    if (item.pizza) continue // pizza não baixa estoque nesta fase
    const produtoId = item.produto_id || item.produto?.id
    if (!produtoId) continue
    saida.push({ produtoId, quantidade: qtd, variantId: item.variantId || undefined, nome: item.produto?.nome || item.nome || produtoId })
  }
  return saida
}
