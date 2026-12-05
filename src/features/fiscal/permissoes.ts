/**
 * Permissões do módulo Fiscal por perfil. A Edge Function "fiscal" aplica as
 * mesmas regras no servidor; aqui só decide o que aparece na tela.
 *
 * - Administradores: tudo.
 * - Operador de caixa (sem função): emite, reimprime, vê notas e pendências,
 *   reprocessa. Nunca vê credenciais, certificado ou configurações.
 * - Atendente / garçom: emite e reimprime (fluxo do PDV e das comandas).
 * - Entregador: nada.
 */

import type { PerfilUsuario } from '@/types/estabelecimento'
import type { StatusFiscal } from './fiscalService'

export interface PermissoesFiscais {
  verPainel: boolean
  verDocumentos: boolean
  emitir: boolean
  reimprimir: boolean
  cancelar: boolean
  verPendencias: boolean
  reprocessar: boolean
  exportar: boolean
  editarProdutos: boolean
  configurar: boolean
}

export const SEM_PERMISSAO_FISCAL: PermissoesFiscais = {
  verPainel: false,
  verDocumentos: false,
  emitir: false,
  reimprimir: false,
  cancelar: false,
  verPendencias: false,
  reprocessar: false,
  exportar: false,
  editarProdutos: false,
  configurar: false,
}

export function permissoesFiscais(
  perfil: PerfilUsuario | null,
  funcao: string | null,
  status: Pick<StatusFiscal, 'contratado' | 'historico'>,
): PermissoesFiscais {
  if (!perfil || (!status.contratado && !status.historico)) return SEM_PERMISSAO_FISCAL
  const admin = perfil === 'administrador_geral' || perfil === 'administrador_estabelecimento'
  const caixa = perfil === 'operador' && !funcao
  const atende = perfil === 'operador' && (funcao === 'atendente' || funcao === 'garcom')
  const ativo = status.contratado
  return {
    verPainel: admin,
    verDocumentos: admin || caixa,
    // Com o recurso desligado: só o histórico (nada de emitir/configurar)
    emitir: ativo && (admin || caixa || atende),
    reimprimir: admin || caixa || atende,
    cancelar: ativo && admin,
    verPendencias: ativo && (admin || caixa),
    reprocessar: ativo && (admin || caixa),
    exportar: admin,
    editarProdutos: ativo && admin,
    configurar: ativo && admin,
  }
}

/** Página do menu Fiscal → permissão necessária. */
export function podeAcessarPaginaFiscal(pagina: string, p: PermissoesFiscais): boolean {
  switch (pagina) {
    case 'fiscal-visao-geral':
      return p.verPainel
    case 'fiscal-notas':
      return p.verDocumentos
    case 'fiscal-pendencias':
      return p.verPendencias
    case 'fiscal-configuracoes':
      return p.configurar
    default:
      return false
  }
}
