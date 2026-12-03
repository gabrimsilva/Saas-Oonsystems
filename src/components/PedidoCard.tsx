import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Phone,
  ChevronDown,
  ChevronUp,
  X,
  Split,
  Truck,
  Store,
  User,
  Package,
  ArrowRight
} from "lucide-react"
import { type PedidoSupabase } from "@/services"
import PrintOrder from "./PrintOrder"
import { DialogCancelarPedido, type DadosCancelamento } from "./pedidos"
import NotificarClienteWhatsApp from "./NotificarClienteWhatsApp"
import { usePedidoExpandido } from "@/hooks/usePedidoExpandido"
import { renderizarDetalhesCombo } from "@/utils/comboFormatacao"
import { calcularDescontoEmReais } from "@/utils/descontoCalculation"
import { detalhesPizza } from '@/features/pizzaria/itemPizza'
import { proximaEtapaFood, useKanbanFood } from '@/features/entregadores/kanbanFood'
import PainelEntregaCard from '@/features/entregadores/PainelEntregaCard'
import { Bike, Pizza, UserRound, Wallet } from 'lucide-react'

/** Próxima etapa do Kanban: no celular as colunas ficam empilhadas e arrastar é inviável */
const PROXIMA_ETAPA: Record<string, { status: string; rotulo: string }> = {
  'Pedido criado': { status: 'Preparando', rotulo: 'Separar' },
  'Preparando': { status: 'Liberado', rotulo: 'Pronto' },
  'Liberado': { status: 'Finalizado', rotulo: 'Entregue' },
}



interface PedidoCardProps {
  pedido: PedidoSupabase
  onStatusChange: (pedidoId: string, novoStatus: string) => void
  onCancelar?: (pedidoId: string, dados: DadosCancelamento) => void
  isDragging?: boolean
}

export default function PedidoCard({ pedido, onStatusChange, onCancelar, isDragging = false }: PedidoCardProps) {
  // Kanban Food (modalidade Food + Delivery): etapas por atendimento, ícones e entregador
  const food = useKanbanFood()
  const proxima = food ? proximaEtapaFood(pedido.status, !!pedido.entrega_domicilio) : PROXIMA_ETAPA[pedido.status]
  const temPizza = Array.isArray(pedido.itens) && pedido.itens.some((i: unknown) => !!(i as { pizza?: unknown })?.pizza || !!(i as { combo?: { detalhes?: string[] } })?.combo?.detalhes?.some(d => d.startsWith('Pizza')))
  const entregaFood = food && pedido.entrega_domicilio ? food.entregaDoPedido((pedido as { id?: string }).id ?? '') : undefined
  const [showDetalhesModal, setShowDetalhesModal] = useState(false)
  const [showCancelarModal, setShowCancelarModal] = useState(false)
  
  // Hook para gerenciar estado de expansão com persistência
  const { isExpanded, toggle: toggleExpanded } = usePedidoExpandido(pedido.pedido_id)

  const formatarHora = (dataISO: string) => {
    return new Date(dataISO).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const formatarFormaPagamento = (forma: string) => {
    const formas: { [key: string]: string } = {
      'dinheiro': 'Dinheiro',
      'cartao_credito': 'Cartão de Crédito',
      'cartao_debito': 'Cartão de Débito',
      'cartaoCredito': 'Cartão de Crédito',
      'cartaoDebito': 'Cartão de Débito',
      'pix': 'PIX',
      'pixEntrega': 'PIX na Entrega',
      'pix_entrega': 'PIX na Entrega',
      'cartaoVR': 'Cartão VR',
      'cartao_vr': 'Cartão VR',
      'cartaoVA': 'Cartão VA',
      'cartao_va': 'Cartão VA',
      'ticketPromo': 'Ticket Promocional',
      'ticket_promo': 'Ticket Promocional'
    }
    return formas[forma] || forma
  }

  // Extrair ID curto do pedido (últimos 4 dígitos)
  const idCurto = pedido.codigo_pedido || pedido.pedido_id.split('-').pop()?.slice(-4) || pedido.pedido_id.slice(-4)

  const handleCancelar = (dados: DadosCancelamento) => {
    if (onCancelar) {
      onCancelar(pedido.pedido_id, dados)
    }
    setShowCancelarModal(false)
  }

  return (
    <>
      <Card className={`mb-3 hover:shadow-md transition-all bg-card border border-border rounded-xl cursor-grab active:cursor-grabbing py-3 sm:py-4 ${isDragging ? 'opacity-80 shadow-xl transform scale-105' : ''
        }`}>
        <CardContent className="px-3 sm:px-4">
          {/* Cabeçalho sempre visível */}
          <div className="flex items-center justify-between mb-2 gap-2">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <Badge variant="outline" className="text-[11px] sm:text-xs font-mono bg-muted px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full whitespace-nowrap">
                #{idCurto}
              </Badge>
              <Badge
                variant={pedido.entrega_domicilio ? "default" : "secondary"}
                className={`text-[11px] sm:text-xs px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full whitespace-nowrap flex items-center gap-1 ${pedido.entrega_domicilio
                  ? 'bg-[color:var(--secondary-foreground)] hover:bg-[color:var(--secondary-foreground)]/90 text-white border-[color:var(--secondary-foreground)]'
                  : 'bg-foreground hover:bg-foreground/90 text-background border-foreground'
                  }`}
                title={pedido.entrega_domicilio ? "Entrega" : "Retirada"}
              >
                {pedido.entrega_domicilio ? (
                  food ? <Bike className="w-3 h-3" /> : <Truck className="w-3 h-3" />
                ) : (
                  <Store className="w-3 h-3" />
                )}
              </Badge>
              {temPizza && (
                <Badge variant="outline" className="text-[11px] sm:text-xs px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full whitespace-nowrap bg-warning/10 text-warning-foreground border-warning/40 flex items-center" title="Pedido com pizza">
                  <Pizza className="w-3 h-3" />
                </Badge>
              )}
              {food && pedido.mercado_pago_status !== 'approved' && (
                <Badge variant="outline" className="text-[11px] sm:text-xs px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full whitespace-nowrap bg-muted text-foreground/80 border-border flex items-center gap-1" title="Pagamento na entrega ou retirada">
                  <Wallet className="w-3 h-3" /> A receber
                </Badge>
              )}
              {entregaFood?.entregador_nome && (
                <Badge variant="outline" className="text-[11px] sm:text-xs px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full whitespace-nowrap bg-primary/5 text-primary border-primary/30 flex items-center gap-1" title="Entregador vinculado">
                  <UserRound className="w-3 h-3" /> {entregaFood.entregador_nome}
                </Badge>
              )}
              {pedido.forma_pagamento_dividido && (
                <Badge
                  variant="outline"
                  className="text-[11px] sm:text-xs px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full whitespace-nowrap bg-primary/5 text-primary border-primary/30 flex items-center"
                  title="Pagamento Dividido"
                >
                  <Split className="w-3 h-3" />
                </Badge>
              )}
              {pedido.tipo_venda === 'atacado' && (
                <Badge
                  variant="outline"
                  className="text-[11px] sm:text-xs px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full whitespace-nowrap bg-warning/10 text-warning-foreground border-warning/40"
                  title="Venda no atacado (catálogo)"
                >
                  Atacado
                </Badge>
              )}
              {pedido.mercado_pago_status === 'approved' && (
                <Badge
                  variant="outline"
                  className="text-[11px] sm:text-xs px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full whitespace-nowrap bg-success/5 text-success border-success/40"
                  title="Pago online pelo Mercado Pago"
                >
                  Pago online
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-0.5 sm:gap-1 flex-shrink-0">
              {/* Botão WhatsApp - aparece quando status é Liberado ou Finalizado */}
              {(pedido.status === 'Liberado' || pedido.status === 'Finalizado') && (
                <NotificarClienteWhatsApp pedido={pedido} compact />
              )}
              
              <Button
                variant="ghost"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation()
                  setShowCancelarModal(true)
                }}
                className="h-8 w-8 sm:h-6 sm:w-6 p-0 hover:bg-destructive/10 hover:text-destructive flex-shrink-0"
                title="Cancelar pedido"
                aria-label="Cancelar pedido"
              >
                <X className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleExpanded}
                className="h-8 w-8 sm:h-6 sm:w-6 p-0 hover:bg-accent flex-shrink-0"
                aria-label={isExpanded ? "Recolher pedido" : "Expandir pedido"}
                aria-expanded={isExpanded}
              >
                {isExpanded ? <ChevronUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : <ChevronDown className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
              </Button>
            </div>
          </div>

          {/* Nome do cliente sempre visível */}
          <div className="text-left mb-2">
            <h3 className="font-bold text-sm sm:text-base text-foreground truncate">
              {pedido.cliente_nome} {pedido.cliente_sobrenome}
            </h3>
          </div>

          {/* Botões sempre visíveis */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="flex-1 min-w-0">
              <PrintOrder pedido={pedido} />
            </div>

            <Button
              variant="default"
              size="sm"
              className="flex-1 min-w-0 text-xs h-8 bg-primary hover:bg-primary-hover rounded-lg whitespace-nowrap"
              onClick={() => setShowDetalhesModal(true)}
            >
              <span className="hidden sm:inline">+ Ver todos</span>
              <span className="sm:hidden">Ver +</span>
            </Button>
          </div>

          {/* Avançar etapa sem precisar arrastar o card */}
          {/* Kanban Food: endereço resumido, entregador, WhatsApp e mapas */}
          {food && pedido.entrega_domicilio && pedido.cliente_bairro && (
            <p className="mt-1 truncate text-xs text-muted-foreground" title={[pedido.cliente_endereco, pedido.cliente_numero, pedido.cliente_bairro].filter(Boolean).join(', ')}>
              {[pedido.cliente_endereco && `${pedido.cliente_endereco}${pedido.cliente_numero ? `, ${pedido.cliente_numero}` : ''}`, pedido.cliente_bairro].filter(Boolean).join(' · ')}
            </p>
          )}
          {food && <PainelEntregaCard pedido={pedido} />}

          {proxima && (
            <Button
              variant="outline"
              size="sm"
              className="mt-1.5 sm:mt-2 w-full h-8 text-xs rounded-lg"
              onClick={() => onStatusChange(pedido.pedido_id, proxima.status)}
            >
              {proxima.rotulo}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}

          {/* Conteúdo expansível */}
          {isExpanded && (
            <div className="space-y-2 mt-2 sm:mt-3 pt-2 sm:pt-3 border-t border-border">
              {/* Valor e hora */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-lg sm:text-xl font-bold text-[color:var(--price-color)]">
                  R$ {pedido.total.toFixed(2).replace('.', ',')}
                </span>
                <span className="text-muted-foreground text-xs sm:text-sm whitespace-nowrap">
                  {formatarHora(pedido.criado_em)}
                </span>
              </div>

              {/* Telefone e Status de Pagamento */}
              <div className="flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
                <div className="flex items-center gap-1.5 sm:gap-2 text-muted-foreground min-w-0">
                  <Phone className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" />
                  <span className="text-xs sm:text-sm truncate">{pedido.cliente_telefone}</span>
                </div>
                {/* Tag de status de pagamento */}
                {(pedido as any).mercado_pago_status === 'approved' ? (
                  <Badge className="bg-success hover:bg-success text-white text-[11px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full whitespace-nowrap flex-shrink-0">
                    Pago
                  </Badge>
                ) : (
                  <Badge className="bg-destructive hover:bg-destructive text-white text-[11px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full whitespace-nowrap flex-shrink-0">
                    Pagar
                  </Badge>
                )}
              </div>

              {/* Forma de Pagamento */}
              <div className="bg-muted/50 p-2 sm:p-3 rounded-lg">
                <div className="text-xs sm:text-sm text-muted-foreground mb-1">Forma de Pagamento:</div>
                {pedido.forma_pagamento_dividido ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs sm:text-sm">
                      <span className="font-medium text-foreground">
                        {formatarFormaPagamento(pedido.pagamento_1_tipo || '')}
                      </span>
                      <span className="font-semibold text-primary">
                        R$ {(pedido.pagamento_1_valor || 0).toFixed(2).replace('.', ',')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs sm:text-sm">
                      <span className="font-medium text-foreground">
                        {formatarFormaPagamento(pedido.pagamento_2_tipo || '')}
                      </span>
                      <span className="font-semibold text-primary">
                        R$ {(pedido.pagamento_2_valor || 0).toFixed(2).replace('.', ',')}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="font-medium text-foreground text-xs sm:text-sm">
                    {formatarFormaPagamento(pedido.forma_pagamento)}
                  </div>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal com detalhes completos */}
      <Dialog open={showDetalhesModal} onOpenChange={setShowDetalhesModal}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 p-4 sm:max-w-5xl sm:p-6">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pr-8">
              <span>Detalhes do Pedido #{idCurto}</span>
              <PrintOrder pedido={pedido} compact />
            </DialogTitle>
            <DialogDescription>
              Informações completas do pedido
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="flex-1 min-h-0 pr-3">
            {/* Layout em 2 colunas */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Coluna Esquerda - Informações do Cliente e Entrega */}
              <div className="space-y-6">
                {/* Dados Pessoais */}
                <div>
                  <h3 className="font-semibold text-lg mb-3 text-foreground flex items-center gap-2">
                    <User className="w-5 h-5 text-primary" />
                    Dados pessoais
                  </h3>
                  <div className="space-y-2 bg-muted/50 p-4 rounded-lg border border-border">
                    <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                      <span className="text-muted-foreground font-medium">Nome:</span>
                      <span className="font-medium text-foreground">{pedido.cliente_nome} {pedido.cliente_sobrenome}</span>
                    </div>
                    <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                      <span className="text-muted-foreground font-medium">Telefone:</span>
                      <span className="font-medium text-foreground">{pedido.cliente_telefone}</span>
                    </div>
                    {pedido.cliente_email && (
                      <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                        <span className="text-muted-foreground font-medium">Email:</span>
                        <span className="font-medium text-foreground">{pedido.cliente_email}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Dados de Entrega */}
                <div>
                  <h3 className="font-semibold text-lg mb-3 text-foreground flex items-center gap-2">
                    {pedido.entrega_domicilio ? (
                      <Truck className="w-5 h-5 text-success" />
                    ) : (
                      <Store className="w-5 h-5 text-primary" />
                    )}
                    Dados de Entrega
                  </h3>
                  <div className="space-y-2 bg-muted/50 p-4 rounded-lg border border-border">
                    <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                      <span className="text-muted-foreground font-medium">Tipo:</span>
                      <span className="font-medium text-foreground">
                        {pedido.entrega_domicilio ? 'Entrega a Domicílio' : 'Retirada no Local'}
                      </span>
                    </div>
                    {pedido.entrega_domicilio && pedido.cliente_endereco && (
                      <>
                        <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                          <span className="text-muted-foreground font-medium">Endereço:</span>
                          <span className="font-medium text-foreground">
                            {pedido.cliente_endereco}, {pedido.cliente_numero}
                            {pedido.cliente_complemento && ` - ${pedido.cliente_complemento}`}
                          </span>
                        </div>
                        {(pedido as { cliente_referencia?: string | null }).cliente_referencia && (
                          <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                            <span className="text-muted-foreground font-medium">Referência:</span>
                            <span className="font-medium text-foreground">{(pedido as { cliente_referencia?: string | null }).cliente_referencia}</span>
                          </div>
                        )}
                        {pedido.cliente_bairro && (
                          <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                            <span className="text-muted-foreground font-medium">Bairro:</span>
                            <span className="font-medium text-foreground">{pedido.cliente_bairro}</span>
                          </div>
                        )}
                        {pedido.cliente_cidade && (
                          <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                            <span className="text-muted-foreground font-medium">Cidade:</span>
                            <span className="font-medium text-foreground">{pedido.cliente_cidade} - {pedido.cliente_estado}</span>
                          </div>
                        )}
                        {pedido.cliente_cep && (
                          <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                            <span className="text-muted-foreground font-medium">CEP:</span>
                            <span className="font-medium text-foreground">{pedido.cliente_cep}</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Dados do Pedido */}
                <div>
                  <h3 className="font-semibold text-lg mb-3 text-foreground flex items-center gap-2">
                    <Package className="w-5 h-5 text-warning-foreground" />
                    Informações do pedido
                  </h3>
                  <div className="bg-muted/50 p-4 rounded-lg border border-border space-y-2">
                    <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                      <span className="text-muted-foreground font-medium">Data/Hora:</span>
                      <span className="font-medium text-foreground">
                        {new Date(pedido.criado_em).toLocaleDateString('pt-BR')} às {formatarHora(pedido.criado_em)}
                      </span>
                    </div>
                    <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                      <span className="text-muted-foreground font-medium">Pagamento:</span>
                      <span className="font-medium text-foreground">
                        {pedido.forma_pagamento_dividido ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <Split className="w-4 h-4 text-primary" />
                              <span className="text-primary font-semibold">Pagamento Dividido</span>
                            </div>
                            <div className="text-sm pl-6">
                              {formatarFormaPagamento(pedido.pagamento_1_tipo || '')}: R$ {(pedido.pagamento_1_valor || 0).toFixed(2).replace('.', ',')}
                            </div>
                            <div className="text-sm pl-6">
                              {formatarFormaPagamento(pedido.pagamento_2_tipo || '')}: R$ {(pedido.pagamento_2_valor || 0).toFixed(2).replace('.', ',')}
                            </div>
                          </div>
                        ) : (
                          formatarFormaPagamento(pedido.forma_pagamento)
                        )}
                      </span>
                    </div>
                    {pedido.precisa_troco && pedido.valor_troco && (
                      <div className="grid grid-cols-[90px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] gap-2 break-words">
                        <span className="text-muted-foreground font-medium">Troco para:</span>
                        <span className="font-medium text-foreground">R$ {pedido.valor_troco.toFixed(2).replace('.', ',')}</span>
                      </div>
                    )}
                    {pedido.observacoes && (
                      <div className="pt-2 border-t border-border">
                        <span className="text-muted-foreground font-medium block mb-1">Observações:</span>
                        <span className="font-medium text-foreground whitespace-pre-wrap block bg-warning/10 p-2 rounded">
                          {pedido.observacoes}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Coluna Direita - Itens do Pedido */}
              <div className="space-y-4">
                <h3 className="font-semibold text-lg mb-3 text-foreground flex items-center gap-2">
                  <Package className="w-5 h-5 text-destructive" />
                  Itens do pedido
                </h3>
                <div className="space-y-3">
                  {pedido.itens.map((item: any, index: number) => (
                    <div key={index} className="border border-border p-4 rounded-lg bg-card hover:shadow-md transition-shadow">
                      <div className="flex justify-between items-start mb-2">
                        <div className="font-semibold text-foreground text-base">
                          {item.quantidade}x {item.produto.nome}
                          {(item.produto?.categoria_nome || item.produto?.categoria) && (
                            <span className="text-xs text-muted-foreground ml-2 font-normal">
                              ({item.produto.categoria_nome || item.produto.categoria})
                            </span>
                          )}
                        </div>
                        <div className="text-base font-bold text-success">
                          R$ {(() => {
                            let precoItem = item.produto.preco
                            if (item.produto.categoria === 'combo') {
                              return (precoItem * item.quantidade).toFixed(2).replace('.', ',')
                            }
                            if (item.tamanhoSelecionado?.valor) {
                              precoItem = item.tamanhoSelecionado.valor
                            }
                            if (item.bordaSelecionada?.valor) {
                              precoItem += item.bordaSelecionada.valor
                            }
                            if (item.adicionaisSelecionados?.length > 0) {
                              const totalAdicionais = item.adicionaisSelecionados.reduce(
                                (sum: number, adicional: any) => sum + (adicional.valor * adicional.quantidade),
                                0
                              )
                              precoItem += totalAdicionais
                            }
                            return (precoItem * item.quantidade).toFixed(2).replace('.', ',')
                          })()}
                        </div>
                      </div>
                      
                      {/* Renderizar detalhes do combo se for um combo */}
                      {renderizarDetalhesCombo(item)}
                      
                      {/* Renderizar detalhes normais se não for combo */}
                      {!item.produtosCombo && (
                        <div className="space-y-1 text-sm">
                          {/* Pizza montada (módulo Pizzaria): linhas gravadas pelo banco */}
                          {detalhesPizza(item)?.map((linha, idx) => {
                            const i = linha.indexOf(': ')
                            return (
                              <div key={`pz-${idx}`} className={linha.startsWith('Sem:') ? 'font-medium text-destructive' : 'text-muted-foreground'}>
                                {i > 0 ? <><span className="font-medium">{linha.slice(0, i)}:</span> {linha.slice(i + 2)}</> : linha}
                              </div>
                            )
                          })}
                          {item.tamanhoSelecionado && (
                            <div className="text-muted-foreground">
                              <span className="font-medium">Tamanho:</span> {item.tamanhoSelecionado.nome} ({item.tamanhoSelecionado.tamanho})
                            </div>
                          )}
                          {item.saboresSelecionados && item.saboresSelecionados.length > 0 && (
                            <div className="text-muted-foreground">
                              <span className="font-medium">Sabores:</span> {item.saboresSelecionados.map((s: any) => s.nome).join(', ')}
                            </div>
                          )}
                          {item.bordaSelecionada && (
                            <div className="text-muted-foreground">
                              <span className="font-medium">Borda:</span> {item.bordaSelecionada.nome}
                            </div>
                          )}
                          {item.adicionaisSelecionados && item.adicionaisSelecionados.length > 0 && (
                            <div className="text-muted-foreground">
                              <div className="font-medium">Adicionais:</div>
                              <div className="ml-2 space-y-0.5">
                                {item.adicionaisSelecionados.map((adicional: any, idx: number) => (
                                  <div key={idx}>
                                    • {adicional.quantidade}x {adicional.nome} (+R$ {(adicional.valor * adicional.quantidade).toFixed(2).replace('.', ',')})
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {item.observacoes && (
                            <div className="text-sm text-foreground/80 mt-2 italic bg-warning/10 p-2 rounded border border-warning/30">
                              <span className="font-medium">Obs:</span> {item.observacoes}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </ScrollArea>

          {/* Footer fixo com totais - Compacto */}
          <div className="border-t pt-3 flex-shrink-0">
            <div className="bg-muted/50 p-3 rounded-lg">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal:</span>
                  <span className="font-medium">R$ {pedido.subtotal.toFixed(2).replace('.', ',')}</span>
                </div>
                {pedido.taxa_entrega > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Taxa de entrega:</span>
                    <span className="font-medium">R$ {pedido.taxa_entrega.toFixed(2).replace('.', ',')}</span>
                  </div>
                )}
                {pedido.desconto > 0 && (() => {
                  const descontoCalculado = calcularDescontoEmReais(
                    pedido.desconto,
                    pedido.tipo_desconto,
                    pedido.subtotal
                  )
                  return (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        Desconto {pedido.tipo_desconto === 'percentual' ? `(${pedido.desconto}%)` : ''}:
                      </span>
                      <span className="font-medium text-destructive">
                        -R$ {descontoCalculado.toFixed(2).replace('.', ',')}
                      </span>
                    </div>
                  )
                })()}
                {(pedido as any).taxa_extra_km > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Taxa extra (dist.):</span>
                    <span className="font-medium text-warning-foreground">R$ {(pedido as any).taxa_extra_km.toFixed(2).replace('.', ',')}</span>
                  </div>
                )}
              </div>
              <div className="flex justify-between text-lg font-bold border-t mt-2 pt-2">
                <span>Total:</span>
                <span className="text-[color:var(--price-color)]">R$ {pedido.total.toFixed(2).replace('.', ',')}</span>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal de cancelamento */}
      <DialogCancelarPedido
        aberto={showCancelarModal}
        onMudarEstado={setShowCancelarModal}
        onConfirmar={handleCancelar}
        valorTotal={pedido.total}
      />
    </>
  )
}