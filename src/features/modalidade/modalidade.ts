/**
 * Modalidades comerciais do OonSystems (convencional | food).
 * O que muda entre elas fica SÓ aqui: os componentes perguntam pelo recurso
 * (ex.: recursos.vendaAtacado), nunca comparam a modalidade diretamente.
 * O banco confere as mesmas regras (fn_modalidade, catalogo_config_publica,
 * gatilhos); esconder na tela não é a trava.
 */

export type Modalidade = 'convencional' | 'food'

export const MODALIDADE_PADRAO: Modalidade = 'convencional'

export const MODALIDADES: Record<Modalidade, { rotulo: string; descricao: string }> = {
  convencional: { rotulo: 'Convencional', descricao: 'Comércio, varejo e atacado' },
  food: { rotulo: 'Food', descricao: 'Alimentação e delivery: pizzarias, lanchonetes, restaurantes' },
}

export interface RecursosModalidade {
  /** Venda no atacado pelo catálogo (toggle e pedido mínimo) */
  vendaAtacado: boolean
  /** Campo "Preço de atacado" no cadastro de produtos */
  precoAtacado: boolean
  /** Forma de pagamento "A Prazo" no PDV e a aba de faturados */
  vendaAPrazo: boolean
  /** Nome do catálogo público nas telas */
  nomeCatalogo: 'Catálogo' | 'Cardápio'
}

export const RECURSOS_DA_MODALIDADE: Record<Modalidade, RecursosModalidade> = {
  convencional: { vendaAtacado: true, precoAtacado: true, vendaAPrazo: true, nomeCatalogo: 'Catálogo' },
  food: { vendaAtacado: false, precoAtacado: false, vendaAPrazo: false, nomeCatalogo: 'Cardápio' },
}

/** Valor vindo do banco → modalidade conhecida (desconhecido = convencional) */
export function normalizarModalidade(valor: unknown): Modalidade {
  return valor === 'food' ? 'food' : MODALIDADE_PADRAO
}

export const recursosDa = (valor: unknown): RecursosModalidade => RECURSOS_DA_MODALIDADE[normalizarModalidade(valor)]

/** Módulo pode existir nesta modalidade? (sem a coluna = em todas) */
export function moduloNaModalidade(modulo: { modalidades?: string[] | null }, modalidade: Modalidade): boolean {
  return !modulo.modalidades?.length || modulo.modalidades.includes(modalidade)
}
