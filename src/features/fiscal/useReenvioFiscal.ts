/**
 * Reenvio automático das NFC-e que ficaram com falha de comunicação.
 * A cada 2 minutos pede à Edge Function para processar as que já chegaram
 * na hora da próxima tentativa (no máximo 5 tentativas por nota; rejeições
 * da SEFAZ nunca entram aqui — exigem correção manual).
 */

import { useEffect } from 'react'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { fiscalService } from './fiscalService'

const INTERVALO_MS = 2 * 60_000

export function useReenvioFiscal(ativo: boolean) {
  const { estabelecimentoAtual } = useEstabelecimento()
  const id = estabelecimentoAtual?.id
  useEffect(() => {
    if (!ativo || !id) return
    let parado = false
    const rodar = () => {
      if (parado || document.visibilityState !== 'visible') return
      fiscalService.processarPendentes().catch(() => undefined)
    }
    const inicial = setTimeout(rodar, 15_000)
    const timer = setInterval(rodar, INTERVALO_MS)
    return () => {
      parado = true
      clearTimeout(inicial)
      clearInterval(timer)
    }
  }, [ativo, id])
}
