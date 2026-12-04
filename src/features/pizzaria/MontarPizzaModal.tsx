/**
 * Modal de montagem da pizza (catálogo, PDV e comandas usam o mesmo).
 * Tamanho → sabores (até o limite do tamanho) → borda → adicionais →
 * ingredientes a retirar → observação → quantidade. Preço ao vivo; o
 * servidor confere tudo de novo.
 */

import { useMemo, useState } from 'react'
import { Check, Minus, Pizza, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { JANELA_FOOD } from '@/features/cardapio-food/visual'
import { cn } from '@/lib/utils'
import {
  complementosDisponiveis,
  ingredientesRemoviveis,
  montagemVazia,
  precoDaMontagem,
  saboresDisponiveis,
  tamanhosDaLinha,
  validarMontagem,
  type CardapioPizza,
  type MontagemPizza,
} from './montagem'

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export interface LinhaPizza {
  id: string
  nome: string
  descricao?: string | null
  imagem?: string | null
}

/** Ajusta a montagem ao trocar de tamanho (tira o que não existe nele) */
function ajustarAoTamanho(c: CardapioPizza, produtoId: string, m: MontagemPizza, tamanhoId: string): MontagemPizza {
  const max = c.tamanhos.find((t) => t.id === tamanhoId)?.max_sabores ?? 1
  const sabores = new Set(saboresDisponiveis(c, produtoId, tamanhoId).map((s) => s.id))
  const bordas = new Set(complementosDisponiveis(c, 'borda', tamanhoId).map((b) => b.id))
  const adicionais = complementosDisponiveis(c, 'adicional', tamanhoId)
  const escolhidos = m.sabores.filter((s) => sabores.has(s)).slice(0, max)
  const removiveis = new Set(ingredientesRemoviveis(c, escolhidos).map((i) => i.id))
  return {
    ...m,
    tamanho_id: tamanhoId,
    sabores: escolhidos,
    borda_id: m.borda_id && bordas.has(m.borda_id) ? m.borda_id : null,
    adicionais: m.adicionais
      .filter((a) => adicionais.some((x) => x.id === a.id))
      .map((a) => ({ ...a, quantidade: Math.min(a.quantidade, adicionais.find((x) => x.id === a.id)!.max_quantidade) })),
    removidos: m.removidos.filter((r) => removiveis.has(r)),
  }
}

export default function MontarPizzaModal({
  cardapio,
  linha,
  inicial,
  rotuloConfirmar = 'Adicionar',
  onConfirmar,
  onFechar,
  combo,
  food,
}: {
  cardapio: CardapioPizza
  linha: LinhaPizza
  inicial?: { montagem: MontagemPizza; quantidade: number }
  rotuloConfirmar?: string
  /** Pizza dentro de combo fechado: tamanho fixo, sem borda/adicionais, sem preço */
  combo?: { tamanhoId: string }
  onConfirmar: (montagem: MontagemPizza, quantidade: number) => void
  onFechar: () => void
  /** Aberta pelo cardápio Food: painel do rodapé no celular e foto grande */
  food?: boolean
}) {
  const tamanhos = useMemo(
    () => tamanhosDaLinha(cardapio, linha.id).filter((t) => !combo || t.id === combo.tamanhoId),
    [cardapio, linha.id, combo],
  )
  const [m, setM] = useState<MontagemPizza>(() =>
    inicial?.montagem
      ? { ...inicial.montagem, ...(combo ? { tamanho_id: combo.tamanhoId, borda_id: null, adicionais: [] } : {}) }
      : montagemVazia(combo ? combo.tamanhoId : tamanhos.length === 1 ? tamanhos[0].id : ''),
  )
  const [quantidade, setQuantidade] = useState(inicial?.quantidade ?? 1)
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState('')
  const [tentou, setTentou] = useState(false)

  const tamanho = cardapio.tamanhos.find((t) => t.id === m.tamanho_id)
  const sabores = m.tamanho_id ? saboresDisponiveis(cardapio, linha.id, m.tamanho_id) : []
  const categoriasUsadas = cardapio.categorias.filter((c) => sabores.some((s) => s.categoria_id === c.id))
  const termo = semAcento(busca.trim())
  const saboresVisiveis = sabores.filter(
    (s) =>
      (!categoria || s.categoria_id === categoria) &&
      (!termo || semAcento(`${s.nome} ${s.ingredientes.map((i) => i.nome).join(' ')}`).includes(termo)),
  )
  const bordas = m.tamanho_id ? complementosDisponiveis(cardapio, 'borda', m.tamanho_id) : []
  const adicionais = m.tamanho_id ? complementosDisponiveis(cardapio, 'adicional', m.tamanho_id) : []
  const removiveis = ingredientesRemoviveis(cardapio, m.sabores)
  const preco = precoDaMontagem(cardapio, linha.id, m, quantidade)
  const erro = validarMontagem(cardapio, linha.id, m, quantidade)
  const max = tamanho?.max_sabores ?? 0
  const precoNo = (precos: Array<{ tamanho_id: string; preco: number }>) => precos.find((p) => p.tamanho_id === m.tamanho_id)?.preco ?? 0

  const alternarSabor = (id: string) => {
    setM((atual) => {
      const tem = atual.sabores.includes(id)
      if (!tem && atual.sabores.length >= max) {
        // Um sabor só: troca direto
        if (max === 1) return { ...atual, sabores: [id], removidos: [] }
        return atual
      }
      const novos = tem ? atual.sabores.filter((s) => s !== id) : [...atual.sabores, id]
      const validos = new Set(ingredientesRemoviveis(cardapio, novos).map((i) => i.id))
      return { ...atual, sabores: novos, removidos: atual.removidos.filter((r) => validos.has(r)) }
    })
  }

  const qtdAdicional = (id: string) => m.adicionais.find((a) => a.id === id)?.quantidade ?? 0
  const mudarAdicional = (id: string, qtd: number) =>
    setM((atual) => ({
      ...atual,
      adicionais: qtd <= 0 ? atual.adicionais.filter((a) => a.id !== id) : atual.adicionais.some((a) => a.id === id)
        ? atual.adicionais.map((a) => (a.id === id ? { ...a, quantidade: qtd } : a))
        : [...atual.adicionais, { id, quantidade: qtd }],
    }))

  const confirmar = () => {
    setTentou(true)
    if (erro) return
    onConfirmar({ ...m, observacoes: m.observacoes.trim() }, quantidade)
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className={cn('flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl', food && JANELA_FOOD)}>
        {food && linha.imagem && (
          <img src={linha.imagem} alt="" className="h-36 w-full shrink-0 object-cover sm:h-44" />
        )}
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <div className="flex items-center gap-3 pr-6">
            {food ? null : linha.imagem ? (
              <img src={linha.imagem} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
            ) : (
              <div className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary/10"><Pizza className="size-6 text-primary" /></div>
            )}
            <div className="min-w-0">
              <DialogTitle className={cn('truncate', food && 'font-food text-2xl font-bold')}>{linha.nome}</DialogTitle>
              <DialogDescription className="line-clamp-2">{linha.descricao || 'Monte sua pizza do seu jeito.'}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {/* 1. Tamanho (fixo no combo) */}
          {combo ? (
            <p className="text-sm text-muted-foreground">Tamanho do combo: <strong className="text-foreground">{tamanho?.nome ?? '—'}</strong>. Combo fechado: sem borda e sem adicionais.</p>
          ) : (
          <Secao numero={1} titulo="Tamanho" ok={!!tamanho}>
            {tamanhos.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum tamanho disponível no momento.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Tamanho">
                {tamanhos.map((t) => {
                  const marcado = t.id === m.tamanho_id
                  const detalhe = [t.diametro_cm ? `${String(t.diametro_cm).replace('.', ',')} cm` : null, t.fatias ? `${t.fatias} fatias` : null].filter(Boolean).join(' · ')
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={marcado}
                      onClick={() => setM((atual) => ajustarAoTamanho(cardapio, linha.id, atual, t.id))}
                      className={cn(
                        'rounded-lg border p-3 text-left transition-colors',
                        marcado ? 'border-primary bg-primary/5 ring-1 ring-primary/40' : 'border-border hover:border-border-strong',
                      )}
                    >
                      <span className="block font-semibold">{t.nome}</span>
                      {detalhe && <span className="block text-xs text-muted-foreground">{detalhe}</span>}
                      <span className="block text-xs text-muted-foreground">até {t.max_sabores} {t.max_sabores === 1 ? 'sabor' : 'sabores'}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </Secao>
          )}

          {/* 2. Sabores */}
          {tamanho && (
            <Secao
              numero={2}
              titulo={max === 1 ? 'Sabor' : `Sabores (até ${max})`}
              ok={m.sabores.length > 0}
              extra={<span className="text-xs font-medium tabular-nums text-muted-foreground">{m.sabores.length}/{max}</span>}
            >
              {sabores.length > 6 && (
                <div className="mb-2 space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input className="pl-9" placeholder="Buscar sabor ou ingrediente" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar sabor" />
                  </div>
                  {categoriasUsadas.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {[{ id: '', nome: 'Todos' }, ...categoriasUsadas].map((c) => (
                        <button
                          key={c.id || 'todos'}
                          type="button"
                          onClick={() => setCategoria(c.id)}
                          className={cn('rounded-full border px-3 py-1 text-xs', categoria === c.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent')}
                        >
                          {c.nome}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <ul className="divide-y divide-border rounded-lg border border-border">
                {saboresVisiveis.map((s) => {
                  const marcado = m.sabores.includes(s.id)
                  const bloqueado = !marcado && m.sabores.length >= max && max > 1
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={marcado}
                        disabled={bloqueado}
                        onClick={() => alternarSabor(s.id)}
                        className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors', marcado ? 'bg-primary/5' : 'hover:bg-accent/50', bloqueado && 'opacity-50')}
                      >
                        <span className={cn('flex size-5 shrink-0 items-center justify-center rounded border', marcado ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong')}>
                          {marcado && <Check className="size-3.5" />}
                        </span>
                        {s.imagem && <img src={s.imagem} alt="" className="size-10 shrink-0 rounded-md object-cover" />}
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{s.nome}</span>
                          {(s.descricao || s.ingredientes.length > 0) && (
                            <span className="line-clamp-2 block text-xs text-muted-foreground">
                              {s.descricao || s.ingredientes.map((i) => i.nome).join(', ')}
                            </span>
                          )}
                        </span>
                        {!combo && <span className="shrink-0 text-sm font-semibold tabular-nums">{reais(precoNo(s.precos))}</span>}
                      </button>
                    </li>
                  )
                })}
                {saboresVisiveis.length === 0 && <li className="px-3 py-4 text-center text-sm text-muted-foreground">Nenhum sabor encontrado.</li>}
              </ul>
              {m.sabores.length > 1 && !combo && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {cardapio.regra_preco === 'maior' ? 'Pizza com mais de um sabor: vale o preço do sabor mais caro.' : 'Pizza com mais de um sabor: vale a média dos preços.'}
                </p>
              )}
            </Secao>
          )}

          {/* 3. Borda */}
          {tamanho && !combo && bordas.length > 0 && (
            <Secao numero={3} titulo="Borda" ok>
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Borda">
                {[{ id: null as string | null, nome: 'Sem borda', preco: 0 }, ...bordas.map((b) => ({ id: b.id as string | null, nome: b.nome, preco: precoNo(b.precos) }))].map((b) => {
                  const marcado = m.borda_id === b.id
                  return (
                    <button
                      key={b.id ?? 'sem'}
                      type="button"
                      role="radio"
                      aria-checked={marcado}
                      onClick={() => setM((atual) => ({ ...atual, borda_id: b.id }))}
                      className={cn('flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm', marcado ? 'border-primary bg-primary/5 ring-1 ring-primary/40' : 'border-border hover:border-border-strong')}
                    >
                      <span>{b.nome}</span>
                      <span className="text-xs text-muted-foreground">{b.id === null ? '' : b.preco > 0 ? `+ ${reais(b.preco)}` : 'grátis'}</span>
                    </button>
                  )
                })}
              </div>
            </Secao>
          )}

          {/* 4. Adicionais */}
          {tamanho && !combo && adicionais.length > 0 && (
            <Secao numero={4} titulo="Adicionais" ok opcional>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {adicionais.map((a) => {
                  const qtd = qtdAdicional(a.id)
                  return (
                    <li key={a.id} className="flex items-center gap-3 px-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{a.nome}</span>
                        <span className="block text-xs text-muted-foreground">
                          {precoNo(a.precos) > 0 ? `+ ${reais(precoNo(a.precos))}` : 'grátis'}{a.max_quantidade > 1 ? ` · até ${a.max_quantidade}` : ''}
                        </span>
                      </span>
                      <Contador valor={qtd} max={a.max_quantidade} min={0} rotulo={a.nome} onChange={(v) => mudarAdicional(a.id, v)} />
                    </li>
                  )
                })}
              </ul>
            </Secao>
          )}

          {/* 5. Retirar ingredientes */}
          {removiveis.length > 0 && (
            <Secao numero={5} titulo="Retirar ingredientes" ok opcional>
              <div className="flex flex-wrap gap-2">
                {removiveis.map((i) => {
                  const marcado = m.removidos.includes(i.id)
                  return (
                    <button
                      key={i.id}
                      type="button"
                      role="checkbox"
                      aria-checked={marcado}
                      onClick={() => setM((atual) => ({ ...atual, removidos: marcado ? atual.removidos.filter((r) => r !== i.id) : [...atual.removidos, i.id] }))}
                      className={cn('rounded-full border px-3 py-1 text-sm', marcado ? 'border-destructive/40 bg-destructive/10 text-destructive line-through' : 'border-border hover:bg-accent')}
                    >
                      {marcado ? `Sem ${i.nome}` : i.nome}
                    </button>
                  )
                })}
              </div>
            </Secao>
          )}

          {/* 6. Observação */}
          {tamanho && (
            <Secao numero={6} titulo="Observação" ok opcional>
              <Textarea
                rows={2}
                maxLength={500}
                placeholder="Ex.: bem assada, cortar em 12 pedaços"
                value={m.observacoes}
                onChange={(e) => setM((atual) => ({ ...atual, observacoes: e.target.value }))}
                aria-label="Observação da pizza"
              />
            </Secao>
          )}
        </div>

        <div className="space-y-2 border-t border-border bg-card px-5 py-3">
          {tentou && erro && <p role="alert" className="text-sm font-medium text-destructive">{erro}</p>}
          <div className="flex items-center gap-3">
            {!combo && <Contador valor={quantidade} min={1} max={99} rotulo="pizzas" onChange={setQuantidade} />}
            <Button className="h-11 min-w-0 flex-1 justify-between gap-2 text-base" onClick={confirmar} aria-disabled={!!erro}>
              <span className="truncate">{rotuloConfirmar}</span>
              {!combo && <span className="tabular-nums">{preco ? reais(preco.total) : '—'}</span>}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Secao({
  numero,
  titulo,
  ok,
  opcional,
  extra,
  children,
}: {
  numero: number
  titulo: string
  ok: boolean
  opcional?: boolean
  extra?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section aria-label={titulo}>
      <div className="mb-2 flex items-center gap-2">
        <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold', ok ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
          {ok && !opcional ? <Check className="size-3.5" /> : numero}
        </span>
        <h3 className="flex-1 text-sm font-semibold">
          {titulo} {opcional && <span className="font-normal text-muted-foreground">(opcional)</span>}
        </h3>
        {extra}
      </div>
      {children}
    </section>
  )
}

function Contador({ valor, min, max, rotulo, onChange }: { valor: number; min: number; max: number; rotulo: string; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center rounded-lg border border-border">
      <button type="button" className="p-2 disabled:opacity-40" disabled={valor <= min} onClick={() => onChange(valor - 1)} aria-label={`Diminuir ${rotulo}`}>
        <Minus className="size-4" />
      </button>
      <span className="w-7 text-center text-sm font-semibold tabular-nums" aria-live="polite">{valor}</span>
      <button type="button" className="p-2 disabled:opacity-40" disabled={valor >= max} onClick={() => onChange(valor + 1)} aria-label={`Aumentar ${rotulo}`}>
        <Plus className="size-4" />
      </button>
    </div>
  )
}
