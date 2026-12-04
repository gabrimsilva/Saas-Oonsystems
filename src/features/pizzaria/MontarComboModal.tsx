/**
 * Montagem de combo fechado (catálogo, PDV e comandas): produtos fixos,
 * escolhas entre opções e as pizzas (sabores e ingredientes a tirar, sem
 * borda e sem adicionais). O preço é o do combo; o servidor confere.
 */

import { useState } from 'react'
import { Check, Gift, Pizza } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { JANELA_FOOD } from '@/features/cardapio-food/visual'
import { cn } from '@/lib/utils'
import MontarPizzaModal from './MontarPizzaModal'
import { entradaVazia, faltaNoCombo, type ComboCardapio, type EntradaCombo } from './combos'
import type { CardapioPizza, MontagemPizza } from './montagem'

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function MontarComboModal({
  combo,
  cardapio,
  inicial,
  rotuloConfirmar = 'Adicionar',
  onConfirmar,
  onFechar,
  food,
}: {
  combo: ComboCardapio
  cardapio: CardapioPizza | null
  inicial?: EntradaCombo
  rotuloConfirmar?: string
  onConfirmar: (entrada: EntradaCombo) => void
  onFechar: () => void
  /** Aberta pelo cardápio Food */
  food?: boolean
}) {
  const [entrada, setEntrada] = useState<EntradaCombo>(() => inicial ?? entradaVazia(combo))
  const [montando, setMontando] = useState<{ itemId: string; indice: number } | null>(null)
  const [tentou, setTentou] = useState(false)
  const erro = faltaNoCombo(combo, entrada, cardapio)
  const nomeSabor = (id: string) => cardapio?.sabores.find((s) => s.id === id)?.nome ?? '?'

  const dadoDo = (itemId: string) => entrada.itens.find((i) => i.item_id === itemId)
  const atualizarItem = (itemId: string, f: (d: EntradaCombo['itens'][number]) => EntradaCombo['itens'][number]) =>
    setEntrada((e) => ({ ...e, itens: e.itens.map((i) => (i.item_id === itemId ? f(i) : i)) }))

  const itemMontando = montando ? combo.itens.find((i) => i.id === montando.itemId) : null

  return (
    <>
      <Dialog open onOpenChange={(v) => !v && onFechar()}>
        <DialogContent className={cn('flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl', food && JANELA_FOOD)}>
          {food && combo.imagem && <img src={combo.imagem} alt="" className="h-36 w-full shrink-0 object-cover sm:h-44" />}
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <div className="flex items-center gap-3 pr-6">
              {food ? null : combo.imagem ? (
                <img src={combo.imagem} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
              ) : (
                <div className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary/10"><Gift className="size-6 text-primary" /></div>
              )}
              <div className="min-w-0">
                <DialogTitle className={cn('truncate', food && 'font-food text-2xl font-bold')}>{combo.nome}</DialogTitle>
                <DialogDescription className="line-clamp-2">{combo.descricao || 'Monte seu combo.'}</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <ol className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {combo.itens.map((item) => {
              const dado = dadoDo(item.id)
              if (item.tipo === 'produto') {
                return (
                  <li key={item.id} className="flex items-center gap-2 text-sm">
                    <Check className="size-4 text-success" aria-hidden="true" />
                    <span>{item.quantidade}x {item.produto?.nome}</span>
                    <span className="text-xs text-muted-foreground">(incluso)</span>
                  </li>
                )
              }
              if (item.tipo === 'escolha') {
                return (
                  <li key={item.id} className="space-y-2">
                    <p className="text-sm font-semibold">{item.rotulo}{item.quantidade > 1 ? ` (${item.quantidade})` : ''}</p>
                    {Array.from({ length: item.quantidade }, (_, idx) => (
                      <div key={idx} className="flex flex-wrap gap-2" role="radiogroup" aria-label={`${item.rotulo} ${idx + 1}`}>
                        {(item.opcoes ?? []).map((o) => {
                          const marcado = dado?.escolhas?.[idx] === o.id
                          return (
                            <button key={o.id} type="button" role="radio" aria-checked={marcado}
                              onClick={() => atualizarItem(item.id, (d) => {
                                const escolhas = [...(d.escolhas ?? [])]
                                escolhas[idx] = o.id
                                return { ...d, escolhas }
                              })}
                              className={cn('rounded-full border px-3 py-1.5 text-sm', marcado ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent')}>
                              {o.nome}
                            </button>
                          )
                        })}
                      </div>
                    ))}
                  </li>
                )
              }
              // pizza
              return (
                <li key={item.id} className="space-y-2">
                  <p className="text-sm font-semibold">{item.quantidade > 1 ? `${item.quantidade} pizzas` : 'Pizza'} {item.tamanho?.nome}</p>
                  {(dado?.pizzas ?? []).map((p, idx) => {
                    const pronta = p.sabores.length > 0
                    return (
                      <div key={idx} className={cn('flex items-center gap-3 rounded-lg border p-3', pronta ? 'border-success/30 bg-success/5' : 'border-dashed border-border')}>
                        <Pizza className={cn('size-5 shrink-0', pronta ? 'text-success' : 'text-muted-foreground')} aria-hidden="true" />
                        <span className="min-w-0 flex-1 text-sm">
                          {pronta ? p.sabores.map((s) => (p.sabores.length > 1 ? `1/${p.sabores.length} ${nomeSabor(s)}` : nomeSabor(s))).join(', ') : 'Escolha os sabores'}
                        </span>
                        <Button size="sm" variant={pronta ? 'outline' : 'default'} onClick={() => setMontando({ itemId: item.id, indice: idx })} disabled={!cardapio}>
                          {pronta ? 'Alterar' : 'Montar pizza'}
                        </Button>
                      </div>
                    )
                  })}
                </li>
              )
            })}
          </ol>

          <div className="space-y-2 border-t border-border bg-card px-5 py-3">
            {tentou && erro && <p role="alert" className="text-sm font-medium text-destructive">{erro}</p>}
            <Button className="h-11 w-full justify-between text-base" aria-disabled={!!erro}
              onClick={() => { setTentou(true); if (!erro) onConfirmar(entrada) }}>
              <span>{rotuloConfirmar}</span>
              <span className="tabular-nums">{reais(combo.preco)}</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {montando && itemMontando && cardapio && (
        <MontarPizzaModal
          food={food}
          cardapio={cardapio}
          linha={{ id: itemMontando.produto!.id, nome: `${itemMontando.produto!.nome} — ${combo.nome}` }}
          combo={{ tamanhoId: itemMontando.tamanho!.id }}
          inicial={{ montagem: dadoDo(itemMontando.id)!.pizzas![montando.indice], quantidade: 1 }}
          rotuloConfirmar="Confirmar pizza"
          onFechar={() => setMontando(null)}
          onConfirmar={(m: MontagemPizza) => {
            atualizarItem(itemMontando.id, (d) => {
              const pizzas = [...(d.pizzas ?? [])]
              pizzas[montando.indice] = { ...m, borda_id: null, adicionais: [] }
              return { ...d, pizzas }
            })
            setMontando(null)
          }}
        />
      )}
    </>
  )
}
