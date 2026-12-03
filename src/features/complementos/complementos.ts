/**
 * Complementos de produto comum (módulo Complementos, OonSystems Food).
 * Regras iguais às do banco (complementos_precificar), usadas na tela para
 * mostrar o preço e avisar o que falta. Quem decide o preço é sempre o banco.
 */

export interface OpcaoComplemento {
  id: string
  nome: string
  preco: number
}

export interface GrupoComplemento {
  id: string
  nome: string
  descricao: string | null
  minimo: number
  maximo: number
  permite_repetir: boolean
  opcoes: OpcaoComplemento[]
}

/** produto_id → grupos (null = loja sem o módulo) */
export type MapaComplementos = Record<string, GrupoComplemento[]>

/** O que foi escolhido (vai para o carrinho, o servidor e a conferência) */
export interface EntradaComplementos {
  escolhas: Array<{ opcao_id: string; quantidade: number }>
  observacao: string
}

export const OBSERVACAO_MAX = 200

export const entradaVazia = (): EntradaComplementos => ({ escolhas: [], observacao: '' })

export function normalizarMapa(bruto: unknown): MapaComplementos | null {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return null
  const saida: MapaComplementos = {}
  for (const [produtoId, grupos] of Object.entries(bruto as Record<string, unknown>)) {
    if (!Array.isArray(grupos)) continue
    saida[produtoId] = grupos.map((g: any) => ({
      id: String(g.id),
      nome: String(g.nome ?? ''),
      descricao: g.descricao ? String(g.descricao) : null,
      minimo: Number(g.minimo) || 0,
      maximo: Math.max(Number(g.maximo) || 1, 1),
      permite_repetir: !!g.permite_repetir,
      opcoes: (Array.isArray(g.opcoes) ? g.opcoes : []).map((o: any) => ({ id: String(o.id), nome: String(o.nome ?? ''), preco: Number(o.preco) || 0 })),
    }))
  }
  return saida
}

export const quantidadeDe = (entrada: EntradaComplementos, opcaoId: string) =>
  entrada.escolhas.find((e) => e.opcao_id === opcaoId)?.quantidade ?? 0

export const totalNoGrupo = (grupo: GrupoComplemento, entrada: EntradaComplementos) =>
  grupo.opcoes.reduce((s, o) => s + quantidadeDe(entrada, o.id), 0)

/** Rótulo da regra do grupo: "Obrigatório · escolha 1", "Opcional · até 5"... */
export function regraDoGrupo(g: GrupoComplemento): string {
  const obrig = g.minimo > 0 ? 'Obrigatório' : 'Opcional'
  if (g.maximo === 1) return `${obrig} · escolha 1`
  if (g.minimo > 0 && g.minimo === g.maximo) return `${obrig} · escolha ${g.minimo}`
  if (g.minimo > 0) return `${obrig} · de ${g.minimo} a ${g.maximo}`
  return `${obrig} · até ${g.maximo}`
}

/**
 * Muda a quantidade de uma opção respeitando as regras do grupo.
 * Escolha única (máximo 1): marcar troca a opção marcada.
 */
export function definirQuantidade(grupo: GrupoComplemento, entrada: EntradaComplementos, opcaoId: string, quantidade: number): EntradaComplementos {
  const doGrupo = new Set(grupo.opcoes.map((o) => o.id))
  let escolhas = entrada.escolhas
  if (grupo.maximo === 1 && quantidade > 0) {
    escolhas = escolhas.filter((e) => !doGrupo.has(e.opcao_id))
    return { ...entrada, escolhas: [...escolhas, { opcao_id: opcaoId, quantidade: 1 }] }
  }
  const atual = quantidadeDe(entrada, opcaoId)
  let nova = Math.max(0, Math.floor(quantidade))
  if (!grupo.permite_repetir) nova = Math.min(nova, 1)
  const outros = totalNoGrupo(grupo, entrada) - atual
  nova = Math.min(nova, Math.max(grupo.maximo - outros, 0))
  escolhas = escolhas.filter((e) => e.opcao_id !== opcaoId)
  return { ...entrada, escolhas: nova > 0 ? [...escolhas, { opcao_id: opcaoId, quantidade: nova }] : escolhas }
}

/** Primeira regra não cumprida (mensagem para a pessoa) ou null */
export function faltaNosComplementos(grupos: GrupoComplemento[], entrada: EntradaComplementos): string | null {
  const existentes = new Set(grupos.flatMap((g) => g.opcoes.map((o) => o.id)))
  if (entrada.escolhas.some((e) => !existentes.has(e.opcao_id))) return 'Um complemento escolhido saiu do cardápio'
  for (const g of grupos) {
    const total = totalNoGrupo(g, entrada)
    if (total < g.minimo) return `Escolha ${g.minimo === 1 ? '1 opção' : `${g.minimo} opções`} em "${g.nome}"`
    if (total > g.maximo) return `No máximo ${g.maximo === 1 ? '1 opção' : `${g.maximo} opções`} em "${g.nome}"`
  }
  if (entrada.observacao.trim().length > OBSERVACAO_MAX) return `Observação com mais de ${OBSERVACAO_MAX} caracteres`
  return null
}

/** Soma das opções escolhidas (por unidade do produto) */
export function adicionalDe(grupos: GrupoComplemento[], entrada: EntradaComplementos): number {
  let soma = 0
  for (const g of grupos) for (const o of g.opcoes) soma += o.preco * quantidadeDe(entrada, o.id)
  return Math.round(soma * 100) / 100
}

/** Mesmas linhas que o banco grava ("Grupo: 2x Bacon, Cheddar", "Obs: ...") */
export function detalhesDe(grupos: GrupoComplemento[], entrada: EntradaComplementos): string[] {
  const linhas: string[] = []
  for (const g of grupos) {
    const partes = g.opcoes
      .filter((o) => quantidadeDe(entrada, o.id) > 0)
      .map((o) => (quantidadeDe(entrada, o.id) > 1 ? `${quantidadeDe(entrada, o.id)}x ${o.nome}` : o.nome))
    if (partes.length) linhas.push(`${g.nome}: ${partes.join(', ')}`)
  }
  const obs = entrada.observacao.trim()
  if (obs) linhas.push(`Obs: ${obs}`)
  return linhas
}

/** Só o que vale guardar (sem opções zeradas, observação aparada) */
export function limparEntrada(entrada: EntradaComplementos): EntradaComplementos {
  return {
    escolhas: entrada.escolhas.filter((e) => e.quantidade > 0).map((e) => ({ opcao_id: e.opcao_id, quantidade: e.quantidade })),
    observacao: entrada.observacao.trim(),
  }
}

export const temConteudo = (e: EntradaComplementos | null | undefined) => !!e && (e.escolhas.length > 0 || e.observacao.trim() !== '')

/** Mesmas escolhas em qualquer ordem = mesma chave (carrinho junta iguais) */
export const chaveComplementos = (e: EntradaComplementos) =>
  JSON.stringify([[...e.escolhas].sort((a, b) => a.opcao_id.localeCompare(b.opcao_id)).map((x) => `${x.opcao_id}*${x.quantidade}`), e.observacao.trim()])
