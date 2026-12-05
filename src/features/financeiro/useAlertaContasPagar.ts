/**
 * Aviso visual (sem notificação) das contas a pagar vencidas ou que vencem em
 * até 7 dias: número discreto no menu Financeiro e na aba Contas a pagar.
 * Quem não é administrador recebe lista vazia do banco (RLS) e vê 0.
 */

import { useEffect, useSyncExternalStore } from 'react'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { contasEmAlerta, financeiroService } from './financeiroService'

let valor = 0
let carregadoPara: string | null = null
const ouvintes = new Set<() => void>()
const avisar = () => ouvintes.forEach((f) => f())

/** Recarrega o número (chamar depois de pagar/criar/excluir contas) */
export async function recarregarAlertaContasPagar(): Promise<void> {
  try {
    valor = contasEmAlerta(await financeiroService.contasPagarEmAberto())
  } catch {
    valor = 0
  }
  avisar()
}

const DEZ_MINUTOS = 10 * 60 * 1000

export function useAlertaContasPagar(ativo = true): number {
  const { estabelecimentoAtual } = useEstabelecimento()
  const id = estabelecimentoAtual?.id ?? null

  useEffect(() => {
    if (!ativo || !id) return
    if (carregadoPara !== id) {
      carregadoPara = id
      void recarregarAlertaContasPagar()
    }
    const t = setInterval(() => void recarregarAlertaContasPagar(), DEZ_MINUTOS)
    return () => clearInterval(t)
  }, [ativo, id])

  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f)
      return () => ouvintes.delete(f)
    },
    () => (ativo ? valor : 0),
  )
}
