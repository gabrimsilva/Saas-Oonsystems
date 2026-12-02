/**
 * Quantas sugestões do cliente têm resposta da OonSystems ainda não aberta.
 * Um só valor para o botão flutuante, o menu e a página; atualiza ao voltar
 * para a aba, a cada 2 minutos e quando a página de Sugestões avisa.
 */

import { useEffect, useSyncExternalStore } from 'react'
import { sugestaoService } from '@/services/sugestaoService'

let valor = 0
const ouvintes = new Set<() => void>()
let buscando: Promise<void> | null = null

function definir(n: number) {
  if (n === valor) return
  valor = n
  ouvintes.forEach((f) => f())
}

/** Busca de novo no banco (chamadas ao mesmo tempo viram uma só) */
export function atualizarRespostasSugestoes(): Promise<void> {
  buscando ??= sugestaoService
    .contarRespostasNaoLidas()
    .then(definir)
    .catch(() => { /* sem cliente ou sem rede: mantém o último valor */ })
    .finally(() => { buscando = null })
  return buscando
}

/** A página já sabe o número (lista carregada): evita outra consulta */
export function informarRespostasSugestoes(n: number) {
  definir(n)
}

function assinar(f: () => void) {
  ouvintes.add(f)
  return () => { ouvintes.delete(f) }
}

/** Usar em um só lugar com `monitorar` (o AppLayout); os demais só leem. */
export function useRespostasSugestoes(monitorar = false): number {
  const n = useSyncExternalStore(assinar, () => valor, () => 0)

  useEffect(() => {
    if (!monitorar) return
    atualizarRespostasSugestoes()
    const aoVoltar = () => { if (document.visibilityState === 'visible') atualizarRespostasSugestoes() }
    document.addEventListener('visibilitychange', aoVoltar)
    const timer = window.setInterval(atualizarRespostasSugestoes, 2 * 60 * 1000)
    return () => {
      document.removeEventListener('visibilitychange', aoVoltar)
      window.clearInterval(timer)
    }
  }, [monitorar])

  return n
}
