/**
 * Módulos por cliente (tenant).
 *
 * Cada cliente tem um conjunto de módulos ligados (tabela tenant_modulos).
 * No sistema do cliente, um módulo desligado some do menu e não abre nem pela
 * URL (as permissões de tela são cortadas aqui). Parte dos módulos também é
 * bloqueada no banco (políticas RLS restritivas).
 *
 * @module services/moduloService
 */

import { supabase } from '@/lib/supabase'
import type { Permissoes } from '@/hooks/usePermissoes'
import { normalizarModalidade, type Modalidade } from '@/features/modalidade/modalidade'

export type CodigoModulo =
  | 'pdv'
  | 'comandas'
  | 'pedidos_online'
  | 'estoque'
  | 'metricas'
  | 'produto'
  | 'usuarios'
  | 'funcionarios'
  | 'estabelecimentos'
  | 'pizzaria'
  | 'delivery'
  | 'entregadores'
  | 'complementos'
  | 'contas_receber'

export interface Modulo {
  codigo: string
  nome: string
  descricao: string | null
  ordem: number
  /** Ligado a telas e travas do banco; falso = serviço informativo criado pela plataforma */
  sistema: boolean
  /** Modalidades em que o módulo pode existir (ex.: Pizzaria só no Food) */
  modalidades?: string[]
}

const TAMANHO_MAX_CODIGO = 40

const semAcentos = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '')

/** Mesmo nome para o usuário: ignora maiúsculas, acentos e espaços nas pontas */
export const mesmoNomeDeServico = (a: string, b: string) =>
  semAcentos(a).trim().toLowerCase() === semAcentos(b).trim().toLowerCase()

/** Código único gerado a partir do nome ("Emissão de NF" → "emissao_de_nf"). */
export function codigoDoServico(nome: string, existentes: string[]): string {
  const base =
    semAcentos(nome)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, TAMANHO_MAX_CODIGO) || 'servico'
  if (!existentes.includes(base)) return base
  for (let n = 2; ; n++) {
    const sufixo = `_${n}`
    const codigo = `${base.slice(0, TAMANHO_MAX_CODIGO - sufixo.length)}${sufixo}`
    if (!existentes.includes(codigo)) return codigo
  }
}

/** Permissões de tela que dependem de cada módulo. */
const PERMISSOES_DO_MODULO: Record<CodigoModulo, Array<keyof Permissoes>> = {
  pdv: ['podeAcessarPDV'],
  comandas: ['podeAcessarComandas', 'podeAcessarHistoricoComandas'],
  pedidos_online: ['podeAcessarPedidos', 'podeAcessarHistorico', 'podeAcessarAguardandoPagamento'],
  estoque: ['podeAcessarEstoque'],
  // Contas a pagar e fornecedores vêm junto com as Métricas
  metricas: ['podeAcessarMetricas', 'podeAcessarFinanceiro'],
  produto: ['podeAcessarProdutos', 'podeAcessarCategorias'],
  usuarios: ['podeAcessarUsuarios'],
  funcionarios: ['podeAcessarFuncionarios'],
  estabelecimentos: ['podeAcessarEstabelecimentos'],
  pizzaria: ['podeAcessarPizzaria'],
  delivery: ['podeAcessarDelivery'],
  entregadores: ['podeAcessarEntregadores'],
  complementos: ['podeAcessarComplementos'],
  contas_receber: ['podeAcessarContasReceber'],
}

/**
 * Serviço que mostra ou bloqueia telas: os do sistema e os que têm permissões
 * ligadas a eles, como Produto e Funcionários (que vêm do plano, não de todo cliente novo).
 */
export const liberaFuncao = (modulo: Pick<Modulo, 'codigo' | 'sistema'>) =>
  modulo.sistema || Object.hasOwn(PERMISSOES_DO_MODULO, modulo.codigo)

/**
 * Recursos herdados que não são mais usados no sistema: ficam desligados para
 * todos os clientes e perfis (no banco, as gravações também são bloqueadas).
 */
const RECURSOS_DESATIVADOS: Array<keyof Permissoes> = ['podeAcessarSabores', 'podeAcessarAdicionais']

/**
 * Corta das permissões tudo o que pertence a módulos desligados e os
 * recursos desativados no sistema.
 * `ligados` null = módulos desconhecidos (não restringe).
 */
export function aplicarModulos(permissoes: Permissoes, ligados: string[] | null): Permissoes {
  const resultado = { ...permissoes }
  for (const chave of RECURSOS_DESATIVADOS) {
    ;(resultado as Record<string, unknown>)[chave] = false
  }
  if (!ligados) return resultado
  for (const [modulo, chaves] of Object.entries(PERMISSOES_DO_MODULO)) {
    if (!ligados.includes(modulo)) {
      for (const chave of chaves) {
        ;(resultado as Record<string, unknown>)[chave] = false
      }
    }
  }
  return resultado
}

export const moduloService = {
  /** Catálogo de módulos disponíveis. */
  async listarCatalogo(): Promise<Modulo[]> {
    const { data, error } = await supabase
      .from('modulos')
      .select('codigo, nome, descricao, ordem, sistema, modalidades')
      .order('ordem')
      .order('nome')
    if (error) throw new Error(`Falha ao carregar módulos: ${error.message}`)
    return (data ?? []) as Modulo[]
  },

  /** Cria um serviço informativo no fim da lista. */
  async criarServico(nome: string, descricao: string, catalogo: Modulo[]): Promise<void> {
    const { error } = await supabase.from('modulos').insert({
      codigo: codigoDoServico(nome, catalogo.map((m) => m.codigo)),
      nome: nome.trim(),
      descricao: descricao.trim() || null,
      ordem: Math.max(0, ...catalogo.map((m) => m.ordem)) + 10,
    })
    if (error) throw new Error(`Falha ao criar o serviço: ${error.message}`)
  },

  async atualizarServico(codigo: string, nome: string, descricao: string): Promise<void> {
    const { error } = await supabase
      .from('modulos')
      .update({ nome: nome.trim(), descricao: descricao.trim() || null })
      .eq('codigo', codigo)
    if (error) throw new Error(`Falha ao salvar o serviço: ${error.message}`)
  },

  /** Exclui o serviço; ele também sai dos clientes que o têm. */
  async excluirServico(codigo: string): Promise<void> {
    const { error } = await supabase.from('modulos').delete().eq('codigo', codigo)
    if (error) throw new Error(`Falha ao excluir o serviço: ${error.message}`)
  },

  /**
   * Módulos ligados do cliente do usuário logado (a RLS devolve só os dele).
   * Em caso de erro devolve null (não restringe a interface; os bloqueios
   * críticos estão no banco).
   */
  async meusModulos(): Promise<string[] | null> {
    return (await this.minhaConfiguracao()).modulos
  },

  /**
   * Modalidade do cliente logado e os módulos ligados válidos nela (uma chamada).
   * Sem a função no banco (publicação fora de ordem), cai na leitura antiga.
   */
  async minhaConfiguracao(): Promise<{ modalidade: Modalidade; modulos: string[] | null }> {
    const { data, error } = await supabase.rpc('meus_modulos')
    if (!error && data) {
      const r = data as { modalidade?: string; modulos?: string[] }
      return { modalidade: normalizarModalidade(r.modalidade), modulos: r.modulos ?? [] }
    }
    const antigo = await supabase.from('tenant_modulos').select('modulo')
    if (antigo.error) {
      console.error('Erro ao carregar módulos do cliente:', antigo.error)
      return { modalidade: 'convencional', modulos: null }
    }
    return { modalidade: 'convencional', modulos: (antigo.data ?? []).map((m) => m.modulo as string) }
  },

  /** Módulos ligados de um cliente (uso da plataforma). */
  async modulosDoCliente(tenantId: string): Promise<string[]> {
    const { data, error } = await supabase
      .from('tenant_modulos')
      .select('modulo')
      .eq('tenant_id', tenantId)
    if (error) throw new Error(`Falha ao carregar módulos do cliente: ${error.message}`)
    return (data ?? []).map((m) => m.modulo as string)
  },

  /** Liga ou desliga um módulo de um cliente (uso da plataforma). */
  async definirModulo(tenantId: string, modulo: string, ligado: boolean): Promise<void> {
    const { error } = ligado
      ? await supabase.from('tenant_modulos').insert({ tenant_id: tenantId, modulo })
      : await supabase.from('tenant_modulos').delete().eq('tenant_id', tenantId).eq('modulo', modulo)
    if (error) throw new Error(`Falha ao ${ligado ? 'ligar' : 'desligar'} o módulo: ${error.message}`)
  },
}
