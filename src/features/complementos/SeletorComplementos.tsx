/**
 * Escolha dos complementos de um produto + observação do item.
 * Usado no cardápio (CatalogoProdutoModal), no PDV e nas comandas.
 */

import { Check, Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  OBSERVACAO_MAX, definirQuantidade, quantidadeDe, regraDoGrupo, totalNoGrupo,
  type EntradaComplementos, type GrupoComplemento,
} from './complementos'

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function SeletorComplementos({
  grupos,
  valor,
  onChange,
  destacarPendentes = false,
}: {
  grupos: GrupoComplemento[]
  valor: EntradaComplementos
  onChange: (v: EntradaComplementos) => void
  /** Depois de tentar confirmar: destaca grupos obrigatórios sem escolha */
  destacarPendentes?: boolean
}) {
  return (
    <div className="space-y-4">
      {grupos.map((g) => {
        const total = totalNoGrupo(g, valor)
        const pendente = total < g.minimo
        const cheio = total >= g.maximo
        const unica = g.maximo === 1
        return (
          <fieldset key={g.id} className={cn('rounded-lg border p-3', destacarPendentes && pendente ? 'border-destructive/60 bg-destructive/5' : 'border-border')}>
            <legend className="sr-only">{g.nome}</legend>
            <div className="mb-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{g.nome}</p>
                {g.descricao && <p className="text-xs text-muted-foreground">{g.descricao}</p>}
              </div>
              <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium',
                g.minimo > 0 && pendente ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
                {g.minimo > 0 && !pendente ? <span className="inline-flex items-center gap-1"><Check className="size-3" aria-hidden="true" />{regraDoGrupo(g).replace('Obrigatório · ', '')}</span> : regraDoGrupo(g)}
                {!unica && ` · ${total}/${g.maximo}`}
              </span>
            </div>
            <ul className="divide-y divide-border" role={unica ? 'radiogroup' : 'group'} aria-label={g.nome}>
              {g.opcoes.map((o) => {
                const qtd = quantidadeDe(valor, o.id)
                const marcado = qtd > 0
                const preco = o.preco > 0 ? `+ ${reais(o.preco)}` : null
                if (unica || !g.permite_repetir) {
                  const bloqueado = !marcado && cheio && !unica
                  return (
                    <li key={o.id}>
                      <button type="button" role={unica ? 'radio' : 'checkbox'} aria-checked={marcado} disabled={bloqueado}
                        onClick={() => onChange(definirQuantidade(g, valor, o.id, marcado && !unica ? 0 : 1))}
                        className="flex w-full items-center gap-3 py-2.5 text-left text-sm disabled:opacity-40">
                        <span aria-hidden="true" className={cn('flex size-5 shrink-0 items-center justify-center border',
                          unica ? 'rounded-full' : 'rounded', marcado ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>
                          {marcado && (unica ? <span className="size-2 rounded-full bg-primary-foreground" /> : <Check className="size-3.5" />)}
                        </span>
                        <span className="min-w-0 flex-1">{o.nome}</span>
                        {preco && <span className="shrink-0 tabular-nums text-muted-foreground">{preco}</span>}
                      </button>
                    </li>
                  )
                }
                return (
                  <li key={o.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">{o.nome}</span>
                    {preco && <span className="shrink-0 tabular-nums text-muted-foreground">{preco}</span>}
                    <div className="flex shrink-0 items-center gap-1">
                      {qtd > 0 && (
                        <>
                          <button type="button" aria-label={`Tirar um ${o.nome}`} onClick={() => onChange(definirQuantidade(g, valor, o.id, qtd - 1))}
                            className="flex size-8 items-center justify-center rounded-full border border-input hover:bg-accent">
                            <Minus className="size-4" />
                          </button>
                          <span className="w-6 text-center tabular-nums" aria-live="polite">{qtd}</span>
                        </>
                      )}
                      <button type="button" aria-label={`Adicionar ${o.nome}`} disabled={cheio} onClick={() => onChange(definirQuantidade(g, valor, o.id, qtd + 1))}
                        className="flex size-8 items-center justify-center rounded-full border border-input hover:bg-accent disabled:opacity-40">
                        <Plus className="size-4" />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </fieldset>
        )
      })}

      <div>
        <label htmlFor="obs-item" className="mb-1 flex items-center justify-between text-sm font-medium text-foreground">
          <span>Observação do item <span className="font-normal text-muted-foreground">(opcional)</span></span>
          <span className="text-xs font-normal text-muted-foreground tabular-nums">{valor.observacao.length}/{OBSERVACAO_MAX}</span>
        </label>
        <textarea id="obs-item" rows={2} maxLength={OBSERVACAO_MAX} value={valor.observacao}
          onChange={(e) => onChange({ ...valor, observacao: e.target.value })}
          placeholder="Ex.: sem cebola, molho à parte"
          className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      </div>
    </div>
  )
}
