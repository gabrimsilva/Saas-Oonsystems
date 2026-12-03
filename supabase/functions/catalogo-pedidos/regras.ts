// Regras puras do checkout do catálogo (sem rede nem banco): testáveis isoladamente.

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Formas cobradas online pelo Mercado Pago */
export type FormaOnline = 'pix' | 'cartao_credito' | 'cartao_debito'
/** Mesmos valores de `metodos_pagamento` (Configurações > Pagamento) */
export type FormaPedido = FormaOnline | 'dinheiro'
const FORMAS_PEDIDO: FormaPedido[] = ['pix', 'dinheiro', 'cartao_debito', 'cartao_credito']
export type TipoVenda = 'varejo' | 'atacado'

export interface ConfigPublica {
  pedidos_ativos: boolean
  pagamento_online: boolean
  pix: boolean
  credito: boolean
  debito: boolean
  max_parcelas: number
  atacado_ativo: boolean
  atacado_pedido_minimo: number
}

export class ErroCliente extends Error {
  constructor(message: string, public status = 400) {
    super(message)
  }
}

export const centavos = (v: number) => Math.round(v * 100) / 100

// ---------------------------------------------------------------- delivery
export type Atendimento = 'entrega' | 'retirada'

/** Endereço informado no checkout (o servidor decide se é obrigatório) */
export interface EnderecoEntrada {
  cep: string | null
  rua: string
  numero: string
  bairro: string
  /** Bairro escolhido da lista da loja (taxa por bairro) */
  bairro_id: string | null
  cidade: string
  uf: string
  complemento: string | null
  referencia: string | null
}

const texto = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max)

export function validarEndereco(bruto: any): EnderecoEntrada | null {
  if (!bruto || typeof bruto !== 'object') return null
  const cep = String(bruto.cep ?? '').replace(/\D/g, '')
  if (cep && cep.length !== 8) throw new ErroCliente('CEP inválido.')
  const uf = String(bruto.uf ?? '').trim().toUpperCase()
  if (uf && !/^[A-Z]{2}$/.test(uf)) throw new ErroCliente('Estado (UF) inválido.')
  const bairroId = bruto.bairro_id ? String(bruto.bairro_id) : null
  if (bairroId && !UUID_RE.test(bairroId)) throw new ErroCliente('Bairro inválido.')
  return {
    cep: cep || null,
    rua: texto(bruto.rua, 150),
    numero: texto(bruto.numero, 20),
    bairro: texto(bruto.bairro, 80),
    bairro_id: bairroId,
    cidade: texto(bruto.cidade, 80),
    uf,
    complemento: texto(bruto.complemento, 100) || null,
    referencia: texto(bruto.referencia, 200) || null,
  }
}

/** Endereço completo para entrega? Devolve o que falta ou null */
export function faltaNoEndereco(e: EnderecoEntrada | null): string | null {
  if (!e) return 'Informe o endereço de entrega.'
  if (!e.rua) return 'Informe a rua.'
  if (!e.numero) return 'Informe o número.'
  if (!e.bairro && !e.bairro_id) return 'Informe o bairro.'
  if (!e.cidade) return 'Informe a cidade.'
  if (!e.uf) return 'Informe o estado (UF).'
  return null
}

/** Troco: só em dinheiro; o valor tem de cobrir o total (conferido depois do total) */
export function validarTroco(bruto: any): { precisa: boolean; valor: number | null } {
  const precisa = !!bruto?.precisa
  if (!precisa) return { precisa: false, valor: null }
  const valor = Number(bruto?.valor)
  if (!Number.isFinite(valor) || valor <= 0 || valor > 100000) throw new ErroCliente('Informe o valor para troco.')
  return { precisa: true, valor: Math.round(valor * 100) / 100 }
}

/** Minutos → texto da previsão ("Entrega em até 40 min") */
export function textoPrevisao(atendimento: Atendimento, minutos: number | null | undefined): string {
  if (atendimento === 'retirada') return minutos ? `Retirada em até ${minutos} min` : 'Retirada no local'
  return minutos ? `Entrega em até ${minutos} min` : 'Entrega no endereço'
}

/** Pizza montada (módulo Pizzaria): o preço é sempre calculado no banco */
export interface PizzaEntrada {
  tamanho_id: string
  sabores: string[]
  borda_id: string | null
  adicionais: Array<{ id: string; quantidade: number }>
  removidos: string[]
  observacoes: string
}

/** Combo fechado: pizzas (sem borda/adicionais) e escolhas; preço do banco */
export interface ComboEntrada {
  combo_id: string
  itens: Array<{ item_id: string; pizzas?: Array<{ sabores: string[]; removidos: string[]; observacoes: string }>; escolhas?: string[] }>
}

/** Complementos de produto comum (módulo Complementos); preço e regras são do banco */
export interface ComplementosEntrada {
  escolhas: Array<{ opcao_id: string; quantidade: number }>
  observacao: string
}

interface ItemEntrada {
  produto_id: string
  variante_id: string | null
  quantidade: number
  pizza: PizzaEntrada | null
  combo: ComboEntrada | null
  complementos: ComplementosEntrada | null
}

/** Confere só o formato; mínimo, máximo, disponibilidade e preço são do banco (complementos_precificar) */
export function validarComplementos(bruto: any): ComplementosEntrada {
  if (!bruto || typeof bruto !== 'object') throw new ErroCliente('Complementos inválidos no carrinho.')
  const lista = bruto.escolhas ?? []
  if (!Array.isArray(lista) || lista.length > 100) throw new ErroCliente('Complementos inválidos no carrinho.')
  const vistos = new Set<string>()
  const escolhas = lista.map((e: any) => {
    const opcao = String(e?.opcao_id ?? '')
    const quantidade = e?.quantidade === undefined ? 1 : Number(e.quantidade)
    if (!UUID_RE.test(opcao) || vistos.has(opcao) || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 50) {
      throw new ErroCliente('Complementos inválidos no carrinho.')
    }
    vistos.add(opcao)
    return { opcao_id: opcao, quantidade }
  })
  const observacao = String(bruto.observacao ?? '').trim()
  if (observacao.length > 200) throw new ErroCliente('Observação do item com mais de 200 caracteres.')
  return { escolhas, observacao }
}

/** Mesmas escolhas em qualquer ordem = mesma chave */
export const chaveComplementos = (c: ComplementosEntrada) =>
  JSON.stringify([[...c.escolhas].sort((a, b) => a.opcao_id.localeCompare(b.opcao_id)).map((e) => `${e.opcao_id}*${e.quantidade}`), c.observacao])

export function validarCombo(bruto: any, comboId: string): ComboEntrada {
  if (!bruto || typeof bruto !== 'object' || !Array.isArray(bruto.itens) || bruto.itens.length > 30) {
    throw new ErroCliente('Combo inválido no carrinho.')
  }
  const itens = bruto.itens.map((i: any) => {
    const itemId = String(i?.item_id ?? '')
    if (!UUID_RE.test(itemId)) throw new ErroCliente('Combo inválido no carrinho.')
    const saida: ComboEntrada['itens'][number] = { item_id: itemId }
    if (i?.pizzas !== undefined) {
      if (!Array.isArray(i.pizzas) || i.pizzas.length > 20) throw new ErroCliente('Combo inválido no carrinho.')
      saida.pizzas = i.pizzas.map((pz: any) => {
        if (pz?.borda_id || (Array.isArray(pz?.adicionais) && pz.adicionais.length)) {
          throw new ErroCliente('Combo fechado: a pizza do combo não tem borda nem adicionais.')
        }
        const sabores = listaDeIds(pz?.sabores, 8)
        if (!sabores.length) throw new ErroCliente('Monte as pizzas do combo.')
        const observacoes = String(pz?.observacoes ?? '').trim()
        if (observacoes.length > 500) throw new ErroCliente('Observação da pizza com mais de 500 caracteres.')
        return { sabores, removidos: listaDeIds(pz?.removidos, 50), observacoes }
      })
    }
    if (i?.escolhas !== undefined) saida.escolhas = listaDeIds(i.escolhas, 20)
    return saida
  })
  return { combo_id: comboId, itens }
}

export const chaveCombo = (c: ComboEntrada) =>
  JSON.stringify([...c.itens].sort((a, b) => a.item_id.localeCompare(b.item_id))
    .map((i) => [i.item_id, [...(i.escolhas ?? [])].sort(), (i.pizzas ?? []).map((p) => [[...p.sabores].sort(), [...p.removidos].sort(), p.observacoes])]))

const listaDeIds = (v: unknown, max: number): string[] => {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.length > max) throw new ErroCliente('Pizza inválida no carrinho.')
  const ids = v.map(String)
  if (ids.some((id) => !UUID_RE.test(id))) throw new ErroCliente('Pizza inválida no carrinho.')
  return ids
}

/** Confere só o formato; disponibilidade, limites e preço são do banco (pizza_precificar) */
export function validarPizza(bruta: any): PizzaEntrada {
  if (!bruta || typeof bruta !== 'object') throw new ErroCliente('Pizza inválida no carrinho.')
  const tamanho = String(bruta.tamanho_id ?? '')
  if (!UUID_RE.test(tamanho)) throw new ErroCliente('Escolha o tamanho da pizza.')
  const sabores = listaDeIds(bruta.sabores, 8)
  if (sabores.length === 0) throw new ErroCliente('Escolha ao menos um sabor.')
  const borda = bruta.borda_id ? String(bruta.borda_id) : null
  if (borda && !UUID_RE.test(borda)) throw new ErroCliente('Pizza inválida no carrinho.')
  const adicionaisBrutos = bruta.adicionais ?? []
  if (!Array.isArray(adicionaisBrutos) || adicionaisBrutos.length > 30) throw new ErroCliente('Pizza inválida no carrinho.')
  const adicionais = adicionaisBrutos.map((a: any) => {
    const id = String(a?.id ?? '')
    const quantidade = Number(a?.quantidade)
    if (!UUID_RE.test(id) || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 20) {
      throw new ErroCliente('Pizza inválida no carrinho.')
    }
    return { id, quantidade }
  })
  const removidos = listaDeIds(bruta.removidos, 50)
  const observacoes = String(bruta.observacoes ?? '').trim()
  if (observacoes.length > 500) throw new ErroCliente('Observação da pizza com mais de 500 caracteres.')
  return { tamanho_id: tamanho, sabores, borda_id: borda, adicionais, removidos, observacoes }
}

/** Mesma pizza em qualquer ordem de escolha = mesma chave */
export function chavePizza(p: PizzaEntrada): string {
  return JSON.stringify([
    p.tamanho_id,
    [...p.sabores].sort(),
    p.borda_id ?? '',
    [...p.adicionais].sort((a, b) => a.id.localeCompare(b.id)).map((a) => `${a.id}*${a.quantidade}`),
    [...p.removidos].sort(),
    p.observacoes,
  ])
}

export function validarEntradaCriar(body: any) {
  const estabelecimentoId = String(body?.estabelecimento_id ?? '')
  if (!UUID_RE.test(estabelecimentoId)) throw new ErroCliente('Loja inválida.')
  const tipoVenda: TipoVenda = body?.tipo_venda === 'atacado' ? 'atacado' : 'varejo'

  const forma = body?.forma_pagamento as FormaPedido
  if (!FORMAS_PEDIDO.includes(forma)) throw new ErroCliente('Forma de pagamento inválida.')

  const nome = String(body?.cliente?.nome ?? '').trim().replace(/\s+/g, ' ')
  const telefone = String(body?.cliente?.telefone ?? '').replace(/\D/g, '')
  const email = String(body?.cliente?.email ?? '').trim().toLowerCase()
  if (nome.length < 3 || nome.length > 100) throw new ErroCliente('Informe seu nome completo.')
  if (telefone.length < 10 || telefone.length > 13) throw new ErroCliente('Telefone inválido.')
  // Obrigatório só com pagamento online (checado em criarPedido): o Mercado Pago exige o e-mail do pagador
  if (email && (!EMAIL_RE.test(email) || email.length > 120)) throw new ErroCliente('E-mail inválido.')

  const observacoes = String(body?.observacoes ?? '').trim().slice(0, 500) || null

  const itensBrutos = Array.isArray(body?.itens) ? body.itens : []
  if (itensBrutos.length === 0) throw new ErroCliente('O carrinho está vazio.')
  if (itensBrutos.length > 100) throw new ErroCliente('Pedido com itens demais.')

  // Agrupa itens repetidos (mesmo produto + mesma variante, ou a mesma pizza)
  const agrupados = new Map<string, ItemEntrada>()
  for (const i of itensBrutos) {
    const produtoId = String(i?.produto_id ?? '')
    const varianteId = i?.variante_id ? String(i.variante_id) : null
    const qtd = Number(i?.quantidade)
    if (!UUID_RE.test(produtoId) || (varianteId && !UUID_RE.test(varianteId))) {
      throw new ErroCliente('Item inválido no carrinho.')
    }
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 10000) throw new ErroCliente('Quantidade inválida.')
    const pizza = i?.pizza ? validarPizza(i.pizza) : null
    const combo = i?.combo ? validarCombo(i.combo, produtoId) : null
    const complementos = i?.complementos ? validarComplementos(i.complementos) : null
    if ((pizza || combo) && varianteId) throw new ErroCliente('Item inválido no carrinho.')
    if ([pizza, combo, complementos].filter(Boolean).length > 1) throw new ErroCliente('Item inválido no carrinho.')
    const chave = pizza
      ? `${produtoId}:pizza:${chavePizza(pizza)}`
      : combo ? `${produtoId}:combo:${chaveCombo(combo)}`
      : `${produtoId}:${varianteId ?? ''}${complementos ? `:compl:${chaveComplementos(complementos)}` : ''}`
    const atual = agrupados.get(chave)
    const quantidade = (atual?.quantidade ?? 0) + qtd
    if ((pizza || combo) && quantidade > 99) throw new ErroCliente('Quantidade inválida.')
    agrupados.set(chave, { produto_id: produtoId, variante_id: varianteId, quantidade, pizza, combo, complementos })
  }

  // Delivery: o servidor decide o que vale (sem o módulo, tudo é retirada)
  const atendimento: Atendimento = body?.atendimento === 'entrega' ? 'entrega' : 'retirada'
  const endereco = validarEndereco(body?.endereco)
  const troco = forma === 'dinheiro' ? validarTroco(body?.troco) : { precisa: false, valor: null }

  return { estabelecimentoId, tipoVenda, forma, nome, telefone, email, observacoes, itens: [...agrupados.values()], atendimento, endereco, troco }
}

type Num = number | string | null | undefined

/**
 * Preço no catálogo (mesma regra de src/components/catalogo/precos.ts):
 * - varejo: preço online do produto; sem ele, o promocional ou o preço do PDV
 * - atacado: preço de atacado; sem ele, o preço de varejo do catálogo
 */
export function precoCatalogo(
  p: { preco: Num; preco_promocional: Num; preco_online?: Num; preco_atacado?: Num },
  tipoVenda: TipoVenda = 'varejo',
) {
  if (tipoVenda === 'atacado' && Number(p.preco_atacado) > 0) return Number(p.preco_atacado)
  if (Number(p.preco_online) > 0) return Number(p.preco_online)
  const promocional = Number(p.preco_promocional)
  return promocional > 0 ? promocional : Number(p.preco) || 0
}

/** Formas aceitas no pedido. Sem cobrança online valem as formas de Configurações > Pagamento */
export function formasAceitas(config: ConfigPublica, metodosPagamento: string | null): FormaPedido[] {
  if (config.pagamento_online) {
    return [
      ...(config.pix ? ['pix' as const] : []),
      ...(config.credito ? ['cartao_credito' as const] : []),
      ...(config.debito ? ['cartao_debito' as const] : []),
    ]
  }
  try {
    const lista = JSON.parse(metodosPagamento ?? '')
    if (Array.isArray(lista)) {
      const aceitas = FORMAS_PEDIDO.filter(f => lista.includes(f))
      if (aceitas.length > 0) return aceitas
    }
  } catch {
    /* sem configuração: todas */
  }
  return [...FORMAS_PEDIDO]
}

export function formatarTelefone(digitos: string) {
  const d = digitos.startsWith('55') && digitos.length > 11 ? digitos.slice(2) : digitos
  return d.length === 11
    ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
}

/** Configuração pública de delivery (função catalogo_delivery); null = sem o módulo */
export interface ConfigDelivery {
  aceita_entrega: boolean
  aceita_retirada: boolean
  tipo_taxa: 'fixa' | 'bairro'
  taxa_fixa: number | string
  pedido_minimo_entrega: number | string
  previsao_entrega_min: number | null
  previsao_retirada_min: number | null
  bloquear_fora_horario: boolean
  pausado: boolean
  mensagem_pausa: string | null
  aberto_agora: boolean
  bairros: Array<{ id: string; nome: string; taxa: number | string }>
}

export interface AtendimentoResolvido {
  atendimento: Atendimento
  taxa: number
  previsao: string
  endereco: EnderecoEntrada | null
}

/**
 * Decide o atendimento do pedido com as regras da loja (servidor).
 * Sem o módulo Delivery: retirada, sem taxa e sem endereço (como sempre foi).
 */
export function resolverAtendimento(
  cfg: ConfigDelivery | null,
  pedido: { atendimento: Atendimento; endereco: EnderecoEntrada | null },
  subtotal: number,
): AtendimentoResolvido {
  if (!cfg) return { atendimento: 'retirada', taxa: 0, previsao: 'Retirada no local', endereco: null }

  if (cfg.pausado) {
    throw new ErroCliente(cfg.mensagem_pausa?.trim() || 'A loja pausou os pedidos por alguns minutos. Tente de novo em breve.', 409)
  }
  if (cfg.bloquear_fora_horario && !cfg.aberto_agora) {
    throw new ErroCliente('A loja está fechada agora. Confira o horário de funcionamento.', 409)
  }

  if (pedido.atendimento === 'retirada') {
    if (!cfg.aceita_retirada) throw new ErroCliente('Esta loja não faz retirada no local. Escolha entrega.')
    return { atendimento: 'retirada', taxa: 0, previsao: textoPrevisao('retirada', cfg.previsao_retirada_min), endereco: null }
  }

  if (!cfg.aceita_entrega) throw new ErroCliente('Esta loja não faz entregas. Escolha retirada no local.')
  const falta = faltaNoEndereco(pedido.endereco)
  if (falta) throw new ErroCliente(falta)
  const endereco = { ...pedido.endereco! }

  let taxa: number
  if (cfg.tipo_taxa === 'bairro') {
    const bairro = cfg.bairros.find((b) => b.id === endereco.bairro_id)
    if (!bairro) throw new ErroCliente('Escolha um dos bairros atendidos pela loja.')
    endereco.bairro = bairro.nome // o nome que vale é o da loja
    taxa = centavos(Number(bairro.taxa) || 0)
  } else {
    taxa = centavos(Number(cfg.taxa_fixa) || 0)
  }

  const minimo = Number(cfg.pedido_minimo_entrega) || 0
  if (minimo > 0 && subtotal < minimo) {
    throw new ErroCliente(`O pedido mínimo para entrega é de R$ ${minimo.toFixed(2).replace('.', ',')}.`)
  }

  return { atendimento: 'entrega', taxa, previsao: textoPrevisao('entrega', cfg.previsao_entrega_min), endereco }
}

/** Troco precisa cobrir o total a pagar */
export function conferirTroco(troco: { precisa: boolean; valor: number | null }, total: number) {
  if (troco.precisa && (troco.valor ?? 0) < total) {
    throw new ErroCliente(`O valor para troco precisa ser maior ou igual ao total (R$ ${total.toFixed(2).replace('.', ',')}).`)
  }
}

/** Um pedaço do pedido que consome estoque (item comum ou produto de dentro de um combo) */
export interface DemandaEstoque {
  /** Mesma chave = mesmo saldo (variante ou produto) */
  chave: string
  rotulo: string
  quantidade: number
  /** Saldo livre (estoque menos reservas); null = não controla estoque */
  disponivel: number | null
}

/**
 * Soma o que o pedido inteiro pede de cada saldo antes de conferir: linhas do
 * mesmo produto com complementos diferentes e produtos dentro de combos contam juntos.
 */
export function conferirEstoque(demandas: DemandaEstoque[]): void {
  const total = new Map<string, DemandaEstoque>()
  for (const d of demandas) {
    if (d.disponivel === null) continue
    const atual = total.get(d.chave)
    total.set(d.chave, atual ? { ...atual, quantidade: atual.quantidade + d.quantidade } : { ...d })
  }
  for (const d of total.values()) {
    const livre = Math.max(d.disponivel ?? 0, 0)
    if (d.quantidade > livre) {
      throw new ErroCliente(livre > 0 ? `Estoque insuficiente para "${d.rotulo}". Disponível: ${livre}.` : `"${d.rotulo}" está esgotado.`, 409)
    }
  }
}
