/**
 * Preço da pizza montada, para a prévia ao vivo (catálogo, PDV e comandas).
 * O preço que vale é o do banco (pizza_precificar); este cálculo segue a
 * mesma regra, em centavos inteiros, e os testes conferem os dois.
 *
 * Base: maior preço dos sabores ou a média arredondada ao centavo (metade
 * para cima). Unitário = base + borda + Σ(adicional × quantidade).
 * Custo: soma das frações dos sabores + borda + adicionais; null se faltar algum.
 */

export type RegraPreco = 'maior' | 'media'

export interface PartePreco {
  /** Em reais, como vem do banco (numeric 12,2) */
  preco: number
  custo: number | null
}

export interface EntradaPrecoPizza {
  regra: RegraPreco
  sabores: PartePreco[]
  borda?: PartePreco | null
  adicionais?: Array<PartePreco & { quantidade: number }>
  quantidade: number
}

export interface PrecoPizza {
  base: number
  unitario: number
  total: number
  /** null = algum custo não foi informado (não entra no lucro) */
  custoUnitario: number | null
}

/** Reais → centavos inteiros (aceita o que o banco devolve: 12.5, "12.50") */
export function emCentavos(valor: number | string): number {
  const n = typeof valor === 'string' ? Number(valor) : valor
  if (!Number.isFinite(n) || n < 0) throw new Error('Valor inválido')
  return Math.round(n * 100)
}

const emReais = (centavos: number) => centavos / 100

/** a / b arredondado ao inteiro, metade para cima (a, b ≥ 0, b > 0) */
function dividirArredondando(a: number, b: number): number {
  return Math.floor((2 * a + b) / (2 * b))
}

export function calcularPrecoPizza(e: EntradaPrecoPizza): PrecoPizza {
  const n = e.sabores.length
  if (n === 0) throw new Error('Escolha ao menos um sabor')
  if (!Number.isInteger(e.quantidade) || e.quantidade < 1 || e.quantidade > 99) throw new Error('Quantidade inválida')

  const precos = e.sabores.map((s) => emCentavos(s.preco))
  const soma = precos.reduce((a, b) => a + b, 0)
  const base = e.regra === 'media' ? dividirArredondando(soma, n) : Math.max(...precos)

  const borda = e.borda ? emCentavos(e.borda.preco) : 0
  const adicionais = (e.adicionais ?? []).reduce((t, a) => t + emCentavos(a.preco) * a.quantidade, 0)
  const unitario = base + borda + adicionais

  const partesCusto = [
    ...e.sabores.map((s) => s.custo),
    ...(e.borda ? [e.borda.custo] : []),
    ...(e.adicionais ?? []).map((a) => a.custo),
  ]
  let custoUnitario: number | null = null
  if (partesCusto.every((c) => c !== null)) {
    const custoSabores = e.sabores.reduce((t, s) => t + emCentavos(s.custo!), 0)
    const custoBorda = e.borda ? emCentavos(e.borda.custo!) : 0
    const custoAdic = (e.adicionais ?? []).reduce((t, a) => t + emCentavos(a.custo!) * a.quantidade, 0)
    // round(Σcusto/n + borda + adicionais) como no banco
    custoUnitario = emReais(dividirArredondando(custoSabores + n * (custoBorda + custoAdic), n))
  }

  return {
    base: emReais(base),
    unitario: emReais(unitario),
    total: emReais(unitario * e.quantidade),
    custoUnitario,
  }
}

/** Fração de cada sabor ("1/2", "1/3"), igual à gravada pelo banco */
export const fracaoDoSabor = (quantidadeSabores: number) => `1/${quantidadeSabores}`
