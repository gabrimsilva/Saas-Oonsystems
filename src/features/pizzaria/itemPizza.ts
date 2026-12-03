/**
 * Leitura do item de pizza gravado no pedido/venda/comanda (cópia feita pelo
 * banco em pizza_precificar). Pedidos antigos e produtos comuns não têm.
 */

/** Linhas prontas (tamanho, sabores, borda, adicionais, "Sem:", observação) ou null */
export function detalhesPizza(item: unknown): string[] | null {
  const detalhes = (item as { pizza?: { detalhes?: unknown } } | null)?.pizza?.detalhes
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
  const i = item as { pizza?: { custo_unitario?: unknown; preco_unitario?: unknown }; precoUnitario?: unknown; preco_unitario?: unknown } | null
  if (!i?.pizza || typeof i.pizza !== 'object') return undefined
  const custo = i.pizza.custo_unitario
  if (custo !== null && custo !== undefined && custo !== '' && Number.isFinite(Number(custo))) return Number(custo)
  return Number(i.precoUnitario ?? i.preco_unitario ?? i.pizza.preco_unitario) || 0
}
