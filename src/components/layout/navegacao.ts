/**
 * Navegação do sistema (menu lateral e menu do celular): grupos, itens,
 * regra de "item ativo" e títulos das páginas. Fonte única para o desktop e
 * o mobile.
 */

import {
  Gift,
  Bike,
  CircleDashed,
  LayoutGrid,
  Pizza,
  Ruler,
  Sparkles,
  Settings2,
  BadgeCheck,
  Bell,
  Building2,
  ClipboardList,
  Clock,
  CreditCard,
  FileCheck2,
  FileText,
  FileWarning,
  Gauge,
  FileClock,
  History,
  Hourglass,
  Info,
  Layers,
  ListPlus,
  LayoutDashboard,
  Lightbulb,
  Package,
  Palette,
  Printer,
  Receipt,
  Settings,
  ShoppingBag,
  Store,
  SwatchBook,
  UserCog,
  Users,
  Vault,
  Wallet,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'

export interface ItemMenu {
  id: string
  titulo: string
  icone: LucideIcon
  submenu?: ItemMenu[]
  /** Só abre/fecha o submenu (não tem página própria) */
  apenasGrupo?: boolean
  /** Páginas mostradas como abas dentro do item (ex.: Financeiro) */
  abas?: string[]
  /** Página aberta ao clicar (preenchido por filtrarMenu: a 1ª permitida) */
  destino?: string
}

export interface GrupoMenu {
  titulo: string
  itens: ItemMenu[]
}

export const GRUPOS_MENU: GrupoMenu[] = [
  {
    titulo: 'Operação',
    itens: [
      { id: 'dashboard', titulo: 'Dashboard', icone: LayoutDashboard },
      {
        id: 'pdv',
        titulo: 'PDV',
        icone: Store,
        submenu: [
          { id: 'historico-vendas', titulo: 'Histórico de vendas', icone: Receipt },
          { id: 'historico-caixas', titulo: 'Histórico de caixas', icone: Vault },
        ],
      },
      {
        id: 'pedidos',
        titulo: 'Pedidos',
        icone: ShoppingBag,
        submenu: [
          { id: 'aguardando-pagamento', titulo: 'Aguardando pagamento', icone: Hourglass },
          { id: 'historico', titulo: 'Histórico de pedidos', icone: History },
        ],
      },
      {
        id: 'comandas',
        titulo: 'Comandas',
        icone: ClipboardList,
        submenu: [{ id: 'historico-comandas', titulo: 'Histórico de comandas', icone: History }],
      },
      { id: 'entregadores', titulo: 'Entregadores', icone: Bike },
      {
        id: 'fiscal',
        titulo: 'Fiscal',
        icone: FileCheck2,
        apenasGrupo: true,
        submenu: [
          { id: 'fiscal-visao-geral', titulo: 'Visão geral', icone: Gauge },
          { id: 'fiscal-notas', titulo: 'Notas fiscais', icone: FileText },
          { id: 'fiscal-pendencias', titulo: 'Pendências fiscais', icone: FileWarning },
          { id: 'fiscal-configuracoes', titulo: 'Configurações fiscais', icone: Settings2 },
        ],
      },
    ],
  },
  {
    titulo: 'Catálogo e estoque',
    itens: [
      {
        id: 'produtos',
        titulo: 'Produtos',
        icone: Package,
        submenu: [
          { id: 'categorias', titulo: 'Categorias', icone: Layers },
          { id: 'complementos', titulo: 'Complementos', icone: ListPlus },
        ],
      },
      {
        id: 'estoque-produtos',
        titulo: 'Estoque',
        icone: Warehouse,
        submenu: [{ id: 'historico-movimentacoes', titulo: 'Movimentações', icone: History }],
      },
      {
        id: 'pizzaria',
        titulo: 'Pizzaria',
        icone: Pizza,
        apenasGrupo: true,
        submenu: [
          { id: 'pizzaria-linhas', titulo: 'Pizzas no cardápio', icone: LayoutGrid },
          { id: 'pizzaria-tamanhos', titulo: 'Tamanhos', icone: Ruler },
          { id: 'pizzaria-sabores', titulo: 'Sabores', icone: Pizza },
          { id: 'pizzaria-bordas', titulo: 'Bordas', icone: CircleDashed },
          { id: 'pizzaria-adicionais', titulo: 'Adicionais', icone: Sparkles },
          { id: 'pizzaria-combos', titulo: 'Combos', icone: Gift },
          { id: 'pizzaria-configuracoes', titulo: 'Configurações', icone: Settings2 },
        ],
      },
    ],
  },
  {
    titulo: 'Gestão',
    itens: [
      // Financeiro: Métricas, Contas a pagar, Contas a receber e Fornecedores em abas
      { id: 'metricas', titulo: 'Financeiro', icone: Wallet, abas: ['contas-pagar', 'contas-receber', 'fornecedores'] },
      { id: 'usuarios', titulo: 'Usuários', icone: UserCog },
      { id: 'funcionarios', titulo: 'Funcionários', icone: Users },
      { id: 'estabelecimentos', titulo: 'Estabelecimentos', icone: Building2 },
      { id: 'auditoria', titulo: 'Auditoria', icone: FileClock },
      { id: 'meu-plano', titulo: 'Meu plano', icone: BadgeCheck },
      {
        id: 'configuracoes',
        titulo: 'Configurações',
        icone: Settings,
        apenasGrupo: true,
        submenu: [
          { id: 'configuracoes-gerais', titulo: 'Informações gerais', icone: Info },
          { id: 'configuracoes-tema', titulo: 'Tema do sistema', icone: SwatchBook },
          { id: 'configuracoes-horario', titulo: 'Horários', icone: Clock },
          { id: 'configuracoes-delivery', titulo: 'Delivery', icone: Bike },
          { id: 'configuracoes-pagamento', titulo: 'Pagamentos', icone: CreditCard },
          { id: 'configuracoes-visuais', titulo: 'Aparência', icone: Palette },
          { id: 'configuracoes-impressao', titulo: 'Impressão', icone: Printer },
          { id: 'configuracoes-notificacao', titulo: 'Notificações', icone: Bell },
        ],
      },
    ],
  },
  {
    titulo: 'Ajuda',
    itens: [{ id: 'sugestoes', titulo: 'Sugestões', icone: Lightbulb }],
  },
]

/** Páginas internas que pertencem a um item do menu (formulários de criação/edição) */
const PAGINAS_RELACIONADAS: Record<string, string[]> = {
  produtos: ['novo-produto', 'editar-produto'],
  categorias: ['nova-categoria', 'editar-categoria'],
  'estoque-produtos': ['estoque', 'novo-item-estoque', 'editar-item-estoque'],
  funcionarios: ['novo-funcionario', 'editar-funcionario'],
  metricas: ['contas-pagar', 'contas-receber', 'fornecedores'],
}

/** Título das páginas que não estão no menu */
const TITULOS_EXTRAS: Record<string, string> = {
  'novo-produto': 'Novo produto',
  'editar-produto': 'Editar produto',
  'nova-categoria': 'Nova categoria',
  'editar-categoria': 'Editar categoria',
  estoque: 'Estoque',
  'novo-item-estoque': 'Novo item de estoque',
  'editar-item-estoque': 'Editar item de estoque',
  'novo-funcionario': 'Novo funcionário',
  'editar-funcionario': 'Editar funcionário',
  metricas: 'Métricas',
  'contas-pagar': 'Contas a pagar',
  'contas-receber': 'Contas a receber',
  fornecedores: 'Fornecedores',
}

export function itemAtivo(itemId: string, paginaAtual: string): boolean {
  return itemId === paginaAtual || (PAGINAS_RELACIONADAS[itemId]?.includes(paginaAtual) ?? false)
}

/** Item ou algum subitem ativo */
export function ramoAtivo(item: ItemMenu, paginaAtual: string): boolean {
  return itemAtivo(item.id, paginaAtual) || (item.submenu?.some((s) => itemAtivo(s.id, paginaAtual)) ?? false)
}

/**
 * Itens visíveis para o usuário: cada página passa pela mesma regra de acesso
 * usada nas rotas (`podeAcessarPagina`). Grupos sem itens somem.
 */
export function filtrarMenu(podeAcessarPagina: (pagina: string) => boolean): GrupoMenu[] {
  return GRUPOS_MENU.map((grupo) => ({
    ...grupo,
    itens: grupo.itens
      .map((item) => ({
        ...item,
        submenu: item.submenu?.filter((sub) => podeAcessarPagina(sub.id)),
        destino: [item.id, ...(item.abas ?? [])].find((p) => item.id === 'dashboard' || podeAcessarPagina(p)),
      }))
      .filter((item) => (item.apenasGrupo ? (item.submenu?.length ?? 0) > 0 : !!item.destino)),
  })).filter((grupo) => grupo.itens.length > 0)
}

/** Título e "trilha" (grupo › item pai) da página atual */
export function localizarPagina(paginaAtual: string): { titulo: string; trilha: string[] } {
  for (const grupo of GRUPOS_MENU) {
    for (const item of grupo.itens) {
      if (itemAtivo(item.id, paginaAtual)) {
        const titulo = item.id === paginaAtual && !item.abas ? item.titulo : TITULOS_EXTRAS[paginaAtual] ?? item.titulo
        return { titulo, trilha: item.id === paginaAtual && !item.abas ? [grupo.titulo] : [grupo.titulo, item.titulo] }
      }
      for (const sub of item.submenu ?? []) {
        if (itemAtivo(sub.id, paginaAtual)) {
          const titulo = sub.id === paginaAtual ? sub.titulo : TITULOS_EXTRAS[paginaAtual] ?? sub.titulo
          return { titulo, trilha: [grupo.titulo, item.titulo] }
        }
      }
    }
  }
  return { titulo: TITULOS_EXTRAS[paginaAtual] ?? 'Painel', trilha: [] }
}

