/**
 * Montagem da pizza: o mesmo modelo no catálogo, no PDV e nas comandas.
 * Aqui ficam a validação e o preço da prévia; o banco (pizza_precificar)
 * confere tudo de novo e é o preço que vale.
 */

import { calcularPrecoPizza, fracaoDoSabor, type RegraPreco } from './preco'

/** Cardápio de pizza da loja (função catalogo_pizzaria, sem custos) */
export interface CardapioPizza {
  regra_preco: RegraPreco
  tamanhos: Array<{ id: string; nome: string; diametro_cm: number | null; fatias: number | null; max_sabores: number }>
  categorias: Array<{ id: string; nome: string }>
  sabores: Array<{
    id: string
    nome: string
    descricao: string | null
    imagem: string | null
    categoria_id: string | null
    precos: Array<{ tamanho_id: string; preco: number }>
    ingredientes: Array<{ id: string; nome: string; removivel: boolean }>
  }>
  complementos: Array<{
    id: string
    tipo: 'borda' | 'adicional'
    nome: string
    descricao: string | null
    max_quantidade: number
    precos: Array<{ tamanho_id: string; preco: number }>
  }>
  /** Produtos tipo "pizza" e as categorias de sabor de cada um (vazio = todas) */
  linhas: Array<{ produto_id: string; categorias: string[] }>
}

/** O que o consumidor/atendente escolheu (vai para o servidor) */
export interface MontagemPizza {
  tamanho_id: string
  sabores: string[]
  borda_id: string | null
  adicionais: Array<{ id: string; quantidade: number }>
  removidos: string[]
  observacoes: string
}

export const montagemVazia = (tamanhoId = ''): MontagemPizza => ({
  tamanho_id: tamanhoId,
  sabores: [],
  borda_id: null,
  adicionais: [],
  removidos: [],
  observacoes: '',
})

type Sabor = CardapioPizza['sabores'][number]
type Complemento = CardapioPizza['complementos'][number]

const precoNoTamanho = (precos: Array<{ tamanho_id: string; preco: number }>, tamanhoId: string) =>
  precos.find((p) => p.tamanho_id === tamanhoId)?.preco ?? null

/** Sabores que a linha aceita e que existem no tamanho */
export function saboresDisponiveis(c: CardapioPizza, produtoId: string, tamanhoId: string): Sabor[] {
  const linha = c.linhas.find((l) => l.produto_id === produtoId)
  const restritas = linha && linha.categorias.length ? new Set(linha.categorias) : null
  return c.sabores.filter(
    (s) => precoNoTamanho(s.precos, tamanhoId) !== null && (!restritas || (s.categoria_id !== null && restritas.has(s.categoria_id))),
  )
}

export function complementosDisponiveis(c: CardapioPizza, tipo: 'borda' | 'adicional', tamanhoId: string): Complemento[] {
  return c.complementos.filter((x) => x.tipo === tipo && precoNoTamanho(x.precos, tamanhoId) !== null)
}

/** Tamanhos em que a linha tem ao menos um sabor */
export function tamanhosDaLinha(c: CardapioPizza, produtoId: string) {
  return c.tamanhos.filter((t) => saboresDisponiveis(c, produtoId, t.id).length > 0)
}

/** Ingredientes que dá para tirar, dos sabores escolhidos (sem repetir) */
export function ingredientesRemoviveis(c: CardapioPizza, saborIds: string[]) {
  const vistos = new Map<string, string>()
  for (const id of saborIds) {
    for (const i of c.sabores.find((s) => s.id === id)?.ingredientes ?? []) {
      if (i.removivel && !vistos.has(i.id)) vistos.set(i.id, i.nome)
    }
  }
  return [...vistos].map(([id, nome]) => ({ id, nome }))
}

/** Motivo pelo qual a montagem não pode ir ao carrinho, ou null */
export function validarMontagem(c: CardapioPizza, produtoId: string, m: MontagemPizza, quantidade = 1): string | null {
  const tamanho = c.tamanhos.find((t) => t.id === m.tamanho_id)
  if (!tamanho) return 'Escolha o tamanho'
  if (m.sabores.length === 0) return 'Escolha ao menos um sabor'
  if (m.sabores.length > tamanho.max_sabores) return `O tamanho ${tamanho.nome} aceita até ${tamanho.max_sabores} sabor(es)`
  if (new Set(m.sabores).size !== m.sabores.length) return 'Sabor repetido'
  const permitidos = new Set(saboresDisponiveis(c, produtoId, m.tamanho_id).map((s) => s.id))
  if (m.sabores.some((id) => !permitidos.has(id))) return 'Um dos sabores não está disponível neste tamanho'
  if (m.borda_id && !complementosDisponiveis(c, 'borda', m.tamanho_id).some((b) => b.id === m.borda_id)) {
    return 'A borda não está disponível neste tamanho'
  }
  const adicionais = complementosDisponiveis(c, 'adicional', m.tamanho_id)
  for (const a of m.adicionais) {
    const cad = adicionais.find((x) => x.id === a.id)
    if (!cad) return 'Um dos adicionais não está disponível neste tamanho'
    if (!Number.isInteger(a.quantidade) || a.quantidade < 1 || a.quantidade > cad.max_quantidade) {
      return `${cad.nome}: escolha de 1 a ${cad.max_quantidade}`
    }
  }
  const removiveis = new Set(ingredientesRemoviveis(c, m.sabores).map((i) => i.id))
  if (m.removidos.some((id) => !removiveis.has(id))) return 'Um ingrediente não pode ser retirado'
  if (m.observacoes.length > 500) return 'Observação com mais de 500 caracteres'
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99) return 'Quantidade inválida'
  return null
}

/** Preço da prévia (null enquanto a montagem não estiver completa) */
export function precoDaMontagem(c: CardapioPizza, produtoId: string, m: MontagemPizza, quantidade = 1) {
  if (validarMontagem(c, produtoId, m, quantidade)) return null
  const preco = (precos: Array<{ tamanho_id: string; preco: number }>) => precoNoTamanho(precos, m.tamanho_id)!
  return calcularPrecoPizza({
    regra: c.regra_preco,
    sabores: m.sabores.map((id) => ({ preco: preco(c.sabores.find((s) => s.id === id)!.precos), custo: null })),
    borda: m.borda_id ? { preco: preco(c.complementos.find((x) => x.id === m.borda_id)!.precos), custo: null } : null,
    adicionais: m.adicionais.map((a) => ({ preco: preco(c.complementos.find((x) => x.id === a.id)!.precos), custo: null, quantidade: a.quantidade })),
    quantidade,
  })
}

/** Menor preço possível da linha (para "a partir de" no cardápio) */
export function precoAPartirDe(c: CardapioPizza, produtoId: string): number | null {
  let menor: number | null = null
  for (const t of c.tamanhos) {
    for (const s of saboresDisponiveis(c, produtoId, t.id)) {
      const p = precoNoTamanho(s.precos, t.id)!
      if (menor === null || p < menor) menor = p
    }
  }
  return menor
}

/** Texto curto da pizza montada, para o carrinho */
export function descreverMontagem(c: CardapioPizza, m: MontagemPizza): string[] {
  const nome = (id: string) => c.sabores.find((s) => s.id === id)?.nome ?? '?'
  const comp = (id: string) => c.complementos.find((x) => x.id === id)?.nome ?? '?'
  const tamanho = c.tamanhos.find((t) => t.id === m.tamanho_id)?.nome ?? '?'
  const linhas = [`${tamanho}: ${m.sabores.map((s) => (m.sabores.length > 1 ? `${fracaoDoSabor(m.sabores.length)} ${nome(s)}` : nome(s))).join(', ')}`]
  if (m.borda_id) linhas.push(`Borda: ${comp(m.borda_id)}`)
  if (m.adicionais.length) linhas.push(`Adicionais: ${m.adicionais.map((a) => `${a.quantidade}x ${comp(a.id)}`).join(', ')}`)
  const removidos = ingredientesRemoviveis(c, m.sabores).filter((i) => m.removidos.includes(i.id))
  if (removidos.length) linhas.push(`Sem: ${removidos.map((i) => i.nome).join(', ')}`)
  if (m.observacoes.trim()) linhas.push(`Obs.: ${m.observacoes.trim()}`)
  return linhas
}

/** Chave estável: duas pizzas iguais viram a mesma linha do carrinho */
export function chaveMontagem(m: MontagemPizza): string {
  return JSON.stringify([
    m.tamanho_id,
    [...m.sabores].sort(),
    m.borda_id ?? '',
    [...m.adicionais].sort((a, b) => a.id.localeCompare(b.id)).map((a) => `${a.id}*${a.quantidade}`),
    [...m.removidos].sort(),
    m.observacoes.trim(),
  ])
}
