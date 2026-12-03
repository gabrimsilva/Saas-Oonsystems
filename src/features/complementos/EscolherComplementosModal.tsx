/**
 * PDV e comandas: escolher os complementos (e a observação) de um produto.
 * O total mostrado é uma prévia; quem chama pede o valor oficial ao banco
 * (precificarComplementos) antes de pôr no carrinho/comanda.
 */

import { useState } from 'react'
import { Minus, Plus, Utensils } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import SeletorComplementos from './SeletorComplementos'
import { adicionalDe, entradaVazia, faltaNosComplementos, limparEntrada, type EntradaComplementos, type GrupoComplemento } from './complementos'

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function EscolherComplementosModal({
  produto,
  grupos,
  inicial,
  quantidadeInicial = 1,
  rotuloConfirmar = 'Adicionar',
  onConfirmar,
  onFechar,
}: {
  produto: { id: string; nome: string; preco: number; imagem?: string | null }
  grupos: GrupoComplemento[]
  inicial?: EntradaComplementos
  quantidadeInicial?: number
  rotuloConfirmar?: string
  /** Pode ser assíncrono (preço oficial no banco); erro mantém o modal aberto */
  onConfirmar: (entrada: EntradaComplementos, quantidade: number) => Promise<void> | void
  onFechar: () => void
}) {
  const [valor, setValor] = useState<EntradaComplementos>(() => inicial ?? entradaVazia())
  const [quantidade, setQuantidade] = useState(quantidadeInicial)
  const [tentou, setTentou] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const erro = faltaNosComplementos(grupos, valor)
  const unitario = produto.preco + adicionalDe(grupos, valor)

  const confirmar = async () => {
    setTentou(true)
    if (erro || enviando) return
    setEnviando(true)
    try {
      await onConfirmar(limparEntrada(valor), quantidade)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <div className="flex items-center gap-3 pr-6">
            {produto.imagem ? (
              <img src={produto.imagem} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
            ) : (
              <div className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary/10"><Utensils className="size-6 text-primary" /></div>
            )}
            <div className="min-w-0">
              <DialogTitle className="truncate">{produto.nome}</DialogTitle>
              <DialogDescription>{reais(produto.preco)} · escolha os complementos</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <SeletorComplementos grupos={grupos} valor={valor} onChange={setValor} destacarPendentes={tentou} />
        </div>

        <div className="space-y-2 border-t border-border bg-card px-5 py-3">
          {tentou && erro && <p role="alert" className="text-sm font-medium text-destructive">{erro}</p>}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1" aria-label="Quantidade">
              <Button type="button" variant="outline" size="icon" className="size-9 rounded-full" aria-label="Diminuir quantidade"
                disabled={quantidade <= 1} onClick={() => setQuantidade((q) => Math.max(1, q - 1))}><Minus className="size-4" /></Button>
              <span className="w-8 text-center tabular-nums" aria-live="polite">{quantidade}</span>
              <Button type="button" variant="outline" size="icon" className="size-9 rounded-full" aria-label="Aumentar quantidade"
                disabled={quantidade >= 999} onClick={() => setQuantidade((q) => Math.min(999, q + 1))}><Plus className="size-4" /></Button>
            </div>
            <Button className="h-11 flex-1 justify-between text-base" aria-disabled={!!erro} disabled={enviando} onClick={confirmar}>
              <span>{enviando ? 'Conferindo…' : rotuloConfirmar}</span>
              <span className="tabular-nums">{reais(unitario * quantidade)}</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
