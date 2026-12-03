/**
 * Painel do entregador no card do Kanban Food (pedidos de entrega prontos
 * ou em rota): escolher/trocar o entregador, WhatsApp com o pedido, mapas e
 * tempo desde a saída. Abrir o WhatsApp não muda o status do pedido.
 */

import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { MapPin, MessageCircle, Navigation, Printer, Timer } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { PedidoSupabase } from '@/types/supabase'
import { useKanbanFood } from './kanbanFood'
import { htmlViaEntrega, imprimirViaEntrega, type PedidoViaEntrega } from './viaEntrega'
import { linkWhatsAppEntregador, linksNavegacao, mensagemEntregador, tempoDecorrido, type PedidoParaEntrega } from './mensagem'

export default function PainelEntregaCard({ pedido }: { pedido: PedidoSupabase }) {
  const food = useKanbanFood()
  const [salvando, setSalvando] = useState(false)
  const [, setTique] = useState(0)
  const pedidoUuid = (pedido as { id?: string }).id ?? ''
  const entrega = food?.entregaDoPedido(pedidoUuid)
  const emRota = pedido.status === 'Saiu para entrega'

  // Atualiza o tempo decorrido a cada minuto
  useEffect(() => {
    if (!emRota) return
    const t = window.setInterval(() => setTique((n) => n + 1), 60000)
    return () => window.clearInterval(t)
  }, [emRota])

  if (!food || !pedido.entrega_domicilio) return null
  if (!['Liberado', 'Pronto para retirada', 'Saiu para entrega'].includes(pedido.status)) return null

  const dados = pedido as unknown as PedidoParaEntrega
  const nav = linksNavegacao(dados)
  const entregador = food.entregadores.find((e) => e.id === entrega?.entregador_id)
  const opcoes = food.entregadores.filter((e) => e.ativo || e.id === entrega?.entregador_id)
  const linkWhats = entregador ? linkWhatsAppEntregador(entregador.whatsapp, mensagemEntregador(dados, food.nomeLoja)) : null

  const atribuir = async (id: string) => {
    if (!pedidoUuid) return
    setSalvando(true)
    try {
      await food.atribuir(pedidoUuid, id || null)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao vincular o entregador')
    } finally {
      setSalvando(false)
    }
  }

  return (
    // Cliques aqui não arrastam nem abrem o card
    <div className="mt-2 space-y-2 rounded-lg border border-border bg-muted/40 p-2" onPointerDown={(e) => e.stopPropagation()}>
      {food.comEntregadores && (
        <label className="block">
          <span className="sr-only">Entregador do pedido #{pedido.codigo_pedido}</span>
          <select
            value={entrega?.entregador_id ?? ''}
            disabled={salvando}
            onChange={(e) => atribuir(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="">{entrega?.entregador_id ? 'Sem entregador' : 'Escolher entregador'}</option>
            {opcoes.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nome}{!e.disponivel ? ' (indisponível)' : ''}{!e.ativo ? ' (inativo)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {linkWhats && (
          <a
            href={linkWhats}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-7 items-center gap-1 rounded-md bg-success px-2 text-xs font-medium text-white hover:bg-success/90"
            title={`Abrir WhatsApp de ${entregador?.nome} com o pedido (você confirma o envio)`}
          >
            <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
          </a>
        )}
        {nav ? (
          <>
            <a href={nav.googleMaps} target="_blank" rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs hover:bg-accent" title="Abrir no Google Maps">
              <MapPin className="h-3.5 w-3.5" /> Maps
            </a>
            <a href={nav.waze} target="_blank" rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs hover:bg-accent" title="Abrir no Waze">
              <Navigation className="h-3.5 w-3.5" /> Waze
            </a>
          </>
        ) : (
          <span className="text-xs text-warning-foreground">Endereço incompleto para mapas</span>
        )}
        <button
          type="button"
          onClick={() => imprimirViaEntrega(htmlViaEntrega(pedido as unknown as PedidoViaEntrega, food.nomeLoja, entregador?.nome))
            .catch((e) => toast.error(e instanceof Error ? e.message : 'Não foi possível imprimir'))}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs hover:bg-accent"
          title="Imprimir a via do entregador (endereço, valor a cobrar e itens)"
        >
          <Printer className="h-3.5 w-3.5" /> Via
        </button>
        {emRota && entrega?.saiu_em && (
          <span className={cn('ml-auto inline-flex items-center gap-1 text-xs font-medium', 'text-muted-foreground')} title="Tempo desde a saída">
            <Timer className="h-3.5 w-3.5" /> {tempoDecorrido(entrega.saiu_em)}
          </span>
        )}
      </div>
    </div>
  )
}
