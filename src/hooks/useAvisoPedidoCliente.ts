import { useEffect, useRef } from 'react'
import { supabase } from '@/services'

/**
 * Escuta o aviso que o banco manda quando a loja muda um pedido do catálogo
 * (gatilho trg_avisar_cliente_pedido, canal "pedido-cliente:<id>"). O aviso
 * vem vazio: `aoMudar` deve buscar o pedido de novo pelo caminho normal.
 * Vários avisos seguidos viram uma busca só.
 */
export function useAvisoPedidoCliente(pedidoIds: Array<string | null | undefined>, aoMudar: () => void) {
  const aoMudarRef = useRef(aoMudar)
  aoMudarRef.current = aoMudar

  const chave = [...new Set(pedidoIds.filter((id): id is string => !!id))].sort().join(',')

  useEffect(() => {
    if (!chave) return
    let espera: ReturnType<typeof setTimeout> | undefined
    const avisar = () => {
      if (espera) clearTimeout(espera)
      espera = setTimeout(() => aoMudarRef.current(), 400)
    }
    const canais = chave.split(',').map((id) =>
      supabase
        .channel(`pedido-cliente:${id}`, { config: { private: false } })
        .on('broadcast', { event: 'mudou' }, avisar)
        .subscribe(),
    )
    return () => {
      if (espera) clearTimeout(espera)
      canais.forEach((c) => { void supabase.removeChannel(c) })
    }
  }, [chave])
}
