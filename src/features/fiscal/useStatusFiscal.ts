/**
 * Situação do Módulo Fiscal no estabelecimento atual, carregada uma vez por
 * estabelecimento e compartilhada (menu, PDV, comandas, produtos).
 */

import { useContext, useEffect, useSyncExternalStore } from 'react'
import { EstabelecimentoContext } from '@/contexts/EstabelecimentoContext'
import { fiscalService, STATUS_FISCAL_VAZIO, type StatusFiscal } from './fiscalService'

interface Estado {
  estabelecimentoId: string | null
  status: StatusFiscal
  carregado: boolean
}

let estado: Estado = { estabelecimentoId: null, status: STATUS_FISCAL_VAZIO, carregado: false }
let carregando: { id: string; promessa: Promise<void> } | null = null
const ouvintes = new Set<() => void>()

function publicar(novo: Estado) {
  estado = novo
  ouvintes.forEach((f) => f())
}

function carregar(id: string, forcar = false) {
  if (!forcar && estado.estabelecimentoId === id && estado.carregado) return
  if (carregando?.id === id && !forcar) return
  if (estado.estabelecimentoId !== id) publicar({ estabelecimentoId: id, status: STATUS_FISCAL_VAZIO, carregado: false })
  const promessa = fiscalService
    .status(id)
    .then((status) => {
      if (carregando?.id === id) publicar({ estabelecimentoId: id, status, carregado: true })
    })
    .finally(() => {
      if (carregando?.id === id) carregando = null
    })
  carregando = { id, promessa }
}

/** Recarrega depois de salvar a configuração ou de o Super Admin mudar o recurso. */
export function recarregarStatusFiscal() {
  if (estado.estabelecimentoId) carregar(estado.estabelecimentoId, true)
}

export function useStatusFiscal(): StatusFiscal & { carregado: boolean } {
  const ctx = useContext(EstabelecimentoContext)
  const id = ctx?.estabelecimentoAtual?.id ?? null
  useEffect(() => {
    if (id) carregar(id)
  }, [id])
  const atual = useSyncExternalStore(
    (f) => {
      ouvintes.add(f)
      return () => ouvintes.delete(f)
    },
    () => estado,
  )
  if (!id || atual.estabelecimentoId !== id) return { ...STATUS_FISCAL_VAZIO, carregado: false }
  return { ...atual.status, carregado: atual.carregado }
}
