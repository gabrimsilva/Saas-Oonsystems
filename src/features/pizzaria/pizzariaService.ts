/**
 * Cadastros do módulo Pizzaria (sempre da loja selecionada).
 * A segurança está no banco: RLS por loja, só administradores gravam e nada
 * funciona sem o módulo ligado para o cliente.
 */

import { supabase } from '@/lib/supabase'
import { tenantId } from '@/services/tenant'
import type { RegraPreco } from './preco'

export interface PizzaCategoria {
  id: string
  nome: string
  ordem: number
  ativo: boolean
}

export interface PizzaTamanho {
  id: string
  nome: string
  diametro_cm: number | null
  fatias: number | null
  max_sabores: number
  ordem: number
  ativo: boolean
}

export interface PizzaIngrediente {
  id: string
  nome: string
  ativo: boolean
}

/** Preço de um sabor ou complemento num tamanho */
export interface PrecoPorTamanho {
  tamanho_id: string
  preco: number
  custo: number | null
  disponivel: boolean
}

export interface IngredienteDoSabor {
  ingrediente_id: string
  removivel: boolean
  ordem: number
}

export interface PizzaSabor {
  id: string
  categoria_id: string | null
  nome: string
  descricao: string | null
  imagem_path: string | null
  ordem: number
  ativo: boolean
  precos: PrecoPorTamanho[]
  ingredientes: IngredienteDoSabor[]
}

export type TipoComplemento = 'borda' | 'adicional'

export interface PizzaComplemento {
  id: string
  tipo: TipoComplemento
  nome: string
  descricao: string | null
  max_quantidade: number
  ordem: number
  ativo: boolean
  precos: PrecoPorTamanho[]
}

/** Linha de pizza: o card do cardápio (produto tipo "pizza") */
export interface PizzaLinha {
  id: string
  nome: string
  descricao: string | null
  imagem_path: string | null
  /** Categoria de produto em que o card aparece no catálogo */
  categoria_id: string | null
  categoria_nome: string | null
  ativo: boolean
  /** Categorias de sabor aceitas (vazio = todas) */
  categorias_sabor: string[]
}

/** Item de combo no cadastro */
export interface ItemComboCadastro {
  id?: string
  tipo: 'pizza' | 'produto' | 'escolha'
  produto_id: string | null
  tamanho_id: string | null
  rotulo: string | null
  quantidade: number
  /** Opções do item "escolha" (produtos comuns) */
  opcoes: string[]
}

export interface PizzaCombo {
  id: string
  nome: string
  descricao: string | null
  imagem_path: string | null
  preco: number
  vigencia_inicio: string | null
  vigencia_fim: string | null
  ordem: number
  ativo: boolean
  itens: ItemComboCadastro[]
}

/** Confere o combo antes de salvar; mensagem de erro ou null */
export function validarComboCadastro(c: Omit<PizzaCombo, 'id'>): string | null {
  if (!c.nome.trim()) return 'Informe o nome do combo'
  if (!(c.preco > 0)) return 'Informe o preço do combo'
  if (c.vigencia_inicio && c.vigencia_fim && c.vigencia_fim < c.vigencia_inicio) return 'O fim da vigência é antes do início'
  if (c.itens.length === 0) return 'Inclua ao menos um item no combo'
  for (const [n, i] of c.itens.entries()) {
    const pos = `Item ${n + 1}`
    if (!Number.isInteger(i.quantidade) || i.quantidade < 1 || i.quantidade > 20) return `${pos}: quantidade de 1 a 20`
    if (i.tipo === 'pizza' && (!i.produto_id || !i.tamanho_id)) return `${pos}: escolha a pizza e o tamanho`
    if (i.tipo === 'produto' && !i.produto_id) return `${pos}: escolha o produto`
    if (i.tipo === 'escolha' && (!i.rotulo?.trim() || i.opcoes.length < 2)) return `${pos}: dê um nome e marque ao menos 2 opções`
  }
  return null
}

type SemId<T> = Omit<T, 'id'> & { id?: string }

function falha(acao: string, error: { message: string; code?: string } | null): never {
  const msg = error?.message ?? 'erro desconhecido'
  if (error?.code === '23505') throw new Error(`${acao}: já existe um cadastro com esse nome`)
  if (error?.code === '42501' || /row-level security/i.test(msg)) {
    throw new Error(`${acao}: sem permissão (só administradores, com o módulo Pizzaria ligado)`)
  }
  throw new Error(`${acao}: ${msg}`)
}

const numeroOuNulo = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))

function normalizarPrecos(lista: unknown): PrecoPorTamanho[] {
  return ((lista as Array<Record<string, unknown>>) ?? []).map((p) => ({
    tamanho_id: String(p.tamanho_id),
    preco: Number(p.preco),
    custo: numeroOuNulo(p.custo),
    disponivel: Boolean(p.disponivel),
  }))
}

/** Grava os preços por tamanho: atualiza os informados e apaga os que saíram */
async function salvarPrecos(
  tabela: 'pizza_sabor_precos' | 'pizza_complemento_precos',
  coluna: 'sabor_id' | 'complemento_id',
  dono: string,
  precos: PrecoPorTamanho[],
) {
  const estab = tenantId()
  const linhas = precos.map((p) => ({
    [coluna]: dono,
    tamanho_id: p.tamanho_id,
    estabelecimento_id: estab,
    preco: p.preco,
    custo: p.custo,
    disponivel: p.disponivel,
  }))
  if (linhas.length) {
    const { error } = await supabase.from(tabela).upsert(linhas, { onConflict: `${coluna},tamanho_id` })
    if (error) falha('Erro ao salvar os preços', error)
  }
  let apagar = supabase.from(tabela).delete().eq(coluna, dono)
  if (precos.length) apagar = apagar.not('tamanho_id', 'in', `(${precos.map((p) => p.tamanho_id).join(',')})`)
  const { error } = await apagar
  if (error) falha('Erro ao salvar os preços', error)
}

export const pizzariaService = {
  // ------------------------------------------------------------ configuração
  async obterRegraPreco(): Promise<RegraPreco> {
    const { data, error } = await supabase
      .from('pizza_config')
      .select('regra_preco')
      .eq('estabelecimento_id', tenantId())
      .maybeSingle()
    if (error) falha('Erro ao carregar a configuração', error)
    return (data?.regra_preco as RegraPreco) ?? 'maior'
  },

  async salvarRegraPreco(regra: RegraPreco): Promise<void> {
    const { error } = await supabase
      .from('pizza_config')
      .upsert({ estabelecimento_id: tenantId(), regra_preco: regra, atualizado_em: new Date().toISOString() })
    if (error) falha('Erro ao salvar a regra de preço', error)
  },

  // ------------------------------------------------------------ categorias de sabor
  async listarCategorias(): Promise<PizzaCategoria[]> {
    const { data, error } = await supabase
      .from('pizza_categorias')
      .select('id, nome, ordem, ativo')
      .eq('estabelecimento_id', tenantId())
      .order('ordem')
      .order('nome')
    if (error) falha('Erro ao carregar as categorias', error)
    return (data ?? []) as PizzaCategoria[]
  },

  async salvarCategoria(c: SemId<PizzaCategoria>): Promise<void> {
    const linha = { ...c, nome: c.nome.trim(), estabelecimento_id: tenantId() }
    const { error } = c.id
      ? await supabase.from('pizza_categorias').update(linha).eq('id', c.id)
      : await supabase.from('pizza_categorias').insert(linha)
    if (error) falha('Erro ao salvar a categoria', error)
  },

  async excluirCategoria(id: string): Promise<void> {
    const { error } = await supabase.from('pizza_categorias').delete().eq('id', id)
    if (error) falha('Erro ao excluir a categoria', error)
  },

  // ------------------------------------------------------------ tamanhos
  async listarTamanhos(): Promise<PizzaTamanho[]> {
    const { data, error } = await supabase
      .from('pizza_tamanhos')
      .select('id, nome, diametro_cm, fatias, max_sabores, ordem, ativo')
      .eq('estabelecimento_id', tenantId())
      .order('ordem')
      .order('nome')
    if (error) falha('Erro ao carregar os tamanhos', error)
    return ((data ?? []) as Array<Record<string, unknown>>).map((t) => ({
      ...(t as unknown as PizzaTamanho),
      diametro_cm: numeroOuNulo(t.diametro_cm),
      fatias: numeroOuNulo(t.fatias),
    }))
  },

  async salvarTamanho(t: SemId<PizzaTamanho>): Promise<void> {
    const linha = { ...t, nome: t.nome.trim(), estabelecimento_id: tenantId(), atualizado_em: new Date().toISOString() }
    const { error } = t.id
      ? await supabase.from('pizza_tamanhos').update(linha).eq('id', t.id)
      : await supabase.from('pizza_tamanhos').insert(linha)
    if (error) falha('Erro ao salvar o tamanho', error)
  },

  async excluirTamanho(id: string): Promise<void> {
    const { error } = await supabase.from('pizza_tamanhos').delete().eq('id', id)
    if (error) falha('Erro ao excluir o tamanho', error)
  },

  // ------------------------------------------------------------ ingredientes
  async listarIngredientes(): Promise<PizzaIngrediente[]> {
    const { data, error } = await supabase
      .from('pizza_ingredientes')
      .select('id, nome, ativo')
      .eq('estabelecimento_id', tenantId())
      .order('nome')
    if (error) falha('Erro ao carregar os ingredientes', error)
    return (data ?? []) as PizzaIngrediente[]
  },

  async criarIngrediente(nome: string): Promise<PizzaIngrediente> {
    const { data, error } = await supabase
      .from('pizza_ingredientes')
      .insert({ nome: nome.trim(), estabelecimento_id: tenantId() })
      .select('id, nome, ativo')
      .single()
    if (error) falha('Erro ao criar o ingrediente', error)
    return data as PizzaIngrediente
  },

  async salvarIngrediente(i: PizzaIngrediente): Promise<void> {
    const { error } = await supabase.from('pizza_ingredientes').update({ nome: i.nome.trim(), ativo: i.ativo }).eq('id', i.id)
    if (error) falha('Erro ao salvar o ingrediente', error)
  },

  async excluirIngrediente(id: string): Promise<void> {
    const { error } = await supabase.from('pizza_ingredientes').delete().eq('id', id)
    if (error) falha('Erro ao excluir o ingrediente', error)
  },

  // ------------------------------------------------------------ sabores
  async listarSabores(): Promise<PizzaSabor[]> {
    const { data, error } = await supabase
      .from('pizza_sabores')
      .select('id, categoria_id, nome, descricao, imagem_path, ordem, ativo, precos:pizza_sabor_precos(tamanho_id, preco, custo, disponivel), ingredientes:pizza_sabor_ingredientes(ingrediente_id, removivel, ordem)')
      .eq('estabelecimento_id', tenantId())
      .order('ordem')
      .order('nome')
    if (error) falha('Erro ao carregar os sabores', error)
    return ((data ?? []) as Array<Record<string, unknown>>).map((s) => ({
      ...(s as unknown as PizzaSabor),
      precos: normalizarPrecos(s.precos),
      ingredientes: ((s.ingredientes as IngredienteDoSabor[]) ?? []).sort((a, b) => a.ordem - b.ordem),
    }))
  },

  /** Salva o sabor com preços por tamanho e ingredientes */
  async salvarSabor(s: SemId<PizzaSabor>): Promise<string> {
    const estab = tenantId()
    const linha = {
      categoria_id: s.categoria_id,
      nome: s.nome.trim(),
      descricao: s.descricao?.trim() || null,
      imagem_path: s.imagem_path || null,
      ordem: s.ordem,
      ativo: s.ativo,
      estabelecimento_id: estab,
      atualizado_em: new Date().toISOString(),
    }
    const { data, error } = s.id
      ? await supabase.from('pizza_sabores').update(linha).eq('id', s.id).select('id').single()
      : await supabase.from('pizza_sabores').insert(linha).select('id').single()
    if (error) falha('Erro ao salvar o sabor', error)
    const id = (data as { id: string }).id

    await salvarPrecos('pizza_sabor_precos', 'sabor_id', id, s.precos)

    const { error: erroApagar } = await supabase.from('pizza_sabor_ingredientes').delete().eq('sabor_id', id)
    if (erroApagar) falha('Erro ao salvar os ingredientes', erroApagar)
    if (s.ingredientes.length) {
      const { error: erroIng } = await supabase.from('pizza_sabor_ingredientes').insert(
        s.ingredientes.map((i, ordem) => ({
          sabor_id: id,
          ingrediente_id: i.ingrediente_id,
          removivel: i.removivel,
          ordem,
          estabelecimento_id: estab,
        })),
      )
      if (erroIng) falha('Erro ao salvar os ingredientes', erroIng)
    }
    return id
  },

  async excluirSabor(id: string): Promise<void> {
    const { error } = await supabase.from('pizza_sabores').delete().eq('id', id)
    if (error) falha('Erro ao excluir o sabor', error)
  },

  // ------------------------------------------------------------ linhas (cards do cardápio)
  async listarLinhas(): Promise<PizzaLinha[]> {
    const { data, error } = await supabase
      .from('produtos')
      .select('id, nome, descricao, imagem_path, categoria_id, categoria_nome, ativo, categorias:pizza_produto_categorias(categoria_id)')
      .eq('estabelecimento_id', tenantId())
      .eq('tipo', 'pizza')
      .order('nome')
    if (error) falha('Erro ao carregar as pizzas do cardápio', error)
    return ((data ?? []) as Array<Record<string, unknown>>).map((l) => ({
      ...(l as unknown as PizzaLinha),
      categorias_sabor: ((l.categorias as Array<{ categoria_id: string }>) ?? []).map((c) => c.categoria_id),
    }))
  },

  /** Cria/edita o produto tipo "pizza" (sem preço próprio e sem estoque) e as categorias aceitas */
  async salvarLinha(l: SemId<PizzaLinha>): Promise<string> {
    const estab = tenantId()
    const linha = {
      nome: l.nome.trim(),
      descricao: l.descricao?.trim() || null,
      imagem_path: l.imagem_path || null,
      categoria_id: l.categoria_id,
      categoria_nome: l.categoria_nome,
      ativo: l.ativo,
      tipo: 'pizza',
      // O preço vem da montagem (tamanho + sabores); estoque não se aplica
      preco: 0,
      requires_stock: false,
      estabelecimento_id: estab,
    }
    const { data, error } = l.id
      ? await supabase.from('produtos').update(linha).eq('id', l.id).eq('tipo', 'pizza').select('id').single()
      : await supabase.from('produtos').insert(linha).select('id').single()
    if (error) falha('Erro ao salvar a pizza do cardápio', error)
    const id = (data as { id: string }).id

    const { error: erroApagar } = await supabase.from('pizza_produto_categorias').delete().eq('produto_id', id)
    if (erroApagar) falha('Erro ao salvar as categorias aceitas', erroApagar)
    if (l.categorias_sabor.length) {
      const { error: erroIns } = await supabase
        .from('pizza_produto_categorias')
        .insert(l.categorias_sabor.map((categoria_id) => ({ produto_id: id, categoria_id, estabelecimento_id: estab })))
      if (erroIns) falha('Erro ao salvar as categorias aceitas', erroIns)
    }
    return id
  },

  async excluirLinha(id: string): Promise<void> {
    const { error } = await supabase.from('produtos').delete().eq('id', id).eq('tipo', 'pizza')
    if (error?.code === '23503') throw new Error('Esta pizza já tem vendas registradas: desative em vez de excluir')
    if (error) falha('Erro ao excluir a pizza do cardápio', error)
  },

  // ------------------------------------------------------------ bordas e adicionais
  async listarComplementos(tipo: TipoComplemento): Promise<PizzaComplemento[]> {
    const { data, error } = await supabase
      .from('pizza_complementos')
      .select('id, tipo, nome, descricao, max_quantidade, ordem, ativo, precos:pizza_complemento_precos(tamanho_id, preco, custo, disponivel)')
      .eq('estabelecimento_id', tenantId())
      .eq('tipo', tipo)
      .order('ordem')
      .order('nome')
    if (error) falha(tipo === 'borda' ? 'Erro ao carregar as bordas' : 'Erro ao carregar os adicionais', error)
    return ((data ?? []) as Array<Record<string, unknown>>).map((c) => ({
      ...(c as unknown as PizzaComplemento),
      precos: normalizarPrecos(c.precos),
    }))
  },

  async salvarComplemento(c: SemId<PizzaComplemento>): Promise<string> {
    const linha = {
      tipo: c.tipo,
      nome: c.nome.trim(),
      descricao: c.descricao?.trim() || null,
      max_quantidade: c.tipo === 'borda' ? 1 : c.max_quantidade,
      ordem: c.ordem,
      ativo: c.ativo,
      estabelecimento_id: tenantId(),
      atualizado_em: new Date().toISOString(),
    }
    const rotulo = c.tipo === 'borda' ? 'Erro ao salvar a borda' : 'Erro ao salvar o adicional'
    const { data, error } = c.id
      ? await supabase.from('pizza_complementos').update(linha).eq('id', c.id).select('id').single()
      : await supabase.from('pizza_complementos').insert(linha).select('id').single()
    if (error) falha(rotulo, error)
    const id = (data as { id: string }).id
    await salvarPrecos('pizza_complemento_precos', 'complemento_id', id, c.precos)
    return id
  },

  // ------------------------------------------------------------ combos
  async listarCombos(): Promise<PizzaCombo[]> {
    const { data, error } = await supabase
      .from('pizza_combos')
      .select('id, nome, descricao, imagem_path, preco, vigencia_inicio, vigencia_fim, ordem, ativo, itens:pizza_combo_itens(id, tipo, produto_id, tamanho_id, rotulo, quantidade, ordem, opcoes:pizza_combo_item_opcoes(produto_id, ordem))')
      .eq('estabelecimento_id', tenantId())
      .order('ordem')
      .order('nome')
    if (error) falha('Erro ao carregar os combos', error)
    return ((data ?? []) as Array<Record<string, unknown>>).map((c) => ({
      ...(c as unknown as PizzaCombo),
      preco: Number(c.preco) || 0,
      itens: ((c.itens as Array<Record<string, unknown>>) ?? [])
        .sort((a, b) => Number(a.ordem) - Number(b.ordem))
        .map((i) => ({
          id: String(i.id),
          tipo: i.tipo as ItemComboCadastro['tipo'],
          produto_id: (i.produto_id as string) ?? null,
          tamanho_id: (i.tamanho_id as string) ?? null,
          rotulo: (i.rotulo as string) ?? null,
          quantidade: Number(i.quantidade) || 1,
          opcoes: ((i.opcoes as Array<{ produto_id: string; ordem: number }>) ?? []).sort((a, b) => a.ordem - b.ordem).map((o) => o.produto_id),
        })),
    }))
  },

  /** Salva o combo e refaz os itens (combos não guardam histórico: o pedido tem a cópia) */
  async salvarCombo(c: Omit<PizzaCombo, 'id'> & { id?: string }): Promise<void> {
    const erro = validarComboCadastro(c)
    if (erro) throw new Error(erro)
    const estab = tenantId()
    const linha = {
      nome: c.nome.trim(),
      descricao: c.descricao?.trim() || null,
      imagem_path: c.imagem_path || null,
      preco: c.preco,
      vigencia_inicio: c.vigencia_inicio || null,
      vigencia_fim: c.vigencia_fim || null,
      ordem: c.ordem,
      ativo: c.ativo,
      estabelecimento_id: estab,
      atualizado_em: new Date().toISOString(),
    }
    const { data, error } = c.id
      ? await supabase.from('pizza_combos').update(linha).eq('id', c.id).select('id').single()
      : await supabase.from('pizza_combos').insert(linha).select('id').single()
    if (error) falha('Erro ao salvar o combo', error)
    const comboId = (data as { id: string }).id

    const { error: erroApagar } = await supabase.from('pizza_combo_itens').delete().eq('combo_id', comboId)
    if (erroApagar) falha('Erro ao salvar os itens do combo', erroApagar)
    for (const [ordem, i] of c.itens.entries()) {
      const { data: item, error: erroItem } = await supabase
        .from('pizza_combo_itens')
        .insert({
          combo_id: comboId,
          estabelecimento_id: estab,
          tipo: i.tipo,
          produto_id: i.tipo === 'escolha' ? null : i.produto_id,
          tamanho_id: i.tipo === 'pizza' ? i.tamanho_id : null,
          rotulo: i.tipo === 'escolha' ? i.rotulo?.trim() : null,
          quantidade: i.quantidade,
          ordem,
        })
        .select('id')
        .single()
      if (erroItem) falha('Erro ao salvar os itens do combo', erroItem)
      if (i.tipo === 'escolha' && i.opcoes.length) {
        const { error: erroOp } = await supabase.from('pizza_combo_item_opcoes').insert(
          i.opcoes.map((produto_id, o) => ({ item_id: (item as { id: string }).id, produto_id, estabelecimento_id: estab, ordem: o })),
        )
        if (erroOp) falha('Erro ao salvar as opções do combo', erroOp)
      }
    }
  },

  async excluirCombo(id: string): Promise<void> {
    const { error } = await supabase.from('pizza_combos').delete().eq('id', id)
    if (error) falha('Erro ao excluir o combo', error)
  },

  async excluirComplemento(id: string): Promise<void> {
    const { error } = await supabase.from('pizza_complementos').delete().eq('id', id)
    if (error) falha('Erro ao excluir', error)
  },
}
