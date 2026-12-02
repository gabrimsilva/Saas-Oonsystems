/**
 * Pizzaria › Configurações: regra de preço de pizza com vários sabores,
 * categorias de sabor e a lista de ingredientes da loja.
 */

import { useEffect, useState } from 'react'
import { Check, Pencil, Plus, Settings2, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CabecalhoPagina, Carregando } from '@/components/ui/feedback'
import { formatarMoeda } from '@/utils/formatacao'
import { cn } from '@/lib/utils'
import { calcularPrecoPizza, type RegraPreco } from '../preco'
import { pizzariaService, type PizzaCategoria, type PizzaIngrediente } from '../pizzariaService'
import { excluirComConfirmacao, gravar, SeloAtivo, useListaDaLoja } from './comum'

const EXEMPLO = [{ preco: 40, custo: null }, { preco: 55, custo: null }]

const REGRAS: Array<{ id: RegraPreco; titulo: string; texto: string }> = [
  { id: 'maior', titulo: 'Maior valor', texto: 'Cobra o preço do sabor mais caro.' },
  { id: 'media', titulo: 'Média dos sabores', texto: 'Soma os preços e divide pelo número de sabores (arredondado ao centavo).' },
]

export default function ConfiguracoesPizzariaPage() {
  const { dados, carregando, recarregar } = useListaDaLoja(
    async () => {
      const [regra, categorias, ingredientes] = await Promise.all([
        pizzariaService.obterRegraPreco(),
        pizzariaService.listarCategorias(),
        pizzariaService.listarIngredientes(),
      ])
      return { regra, categorias, ingredientes }
    },
    { regra: 'maior' as RegraPreco, categorias: [] as PizzaCategoria[], ingredientes: [] as PizzaIngrediente[] },
  )
  const [regra, setRegra] = useState<RegraPreco>('maior')
  useEffect(() => setRegra(dados.regra), [dados.regra])

  if (carregando) return <div className="p-6"><Carregando /></div>

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina titulo="Configurações da pizzaria" descricao="Regra de preço, categorias de sabor e ingredientes." icone={Settings2} />

      <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
        <div>
          <h2 className="text-base font-semibold">Preço da pizza com vários sabores</h2>
          <p className="text-sm text-muted-foreground">Exemplo: meia Calabresa ({formatarMoeda(40)}) e meia Camarão ({formatarMoeda(55)}).</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Regra de preço">
          {REGRAS.map((r) => {
            const valor = calcularPrecoPizza({ regra: r.id, sabores: EXEMPLO, quantidade: 1 }).unitario
            const marcado = regra === r.id
            return (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={marcado}
                onClick={async () => {
                  if (marcado) return
                  setRegra(r.id)
                  if (!(await gravar(() => pizzariaService.salvarRegraPreco(r.id), `Regra de preço: ${r.titulo}`))) setRegra(dados.regra)
                  else recarregar()
                }}
                className={cn(
                  'rounded-lg border p-3 text-left transition-colors',
                  marcado ? 'border-primary/50 bg-primary/5 ring-1 ring-primary/30' : 'border-border hover:border-border-strong',
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{r.titulo}</span>
                  {marcado && <Check className="size-4 text-primary" aria-hidden="true" />}
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">{r.texto}</span>
                <span className="mt-2 block text-sm">No exemplo: <strong>{formatarMoeda(valor)}</strong></span>
              </button>
            )
          })}
        </div>
      </section>

      <ListaSimples
        titulo="Categorias de sabor"
        descricao="Agrupam os sabores na montagem da pizza (ex.: Tradicionais, Especiais, Doces)."
        placeholder="Nova categoria"
        itens={dados.categorias.map((c) => ({ id: c.id, nome: c.nome, ativo: c.ativo, ordem: c.ordem }))}
        onCriar={(nome) => pizzariaService.salvarCategoria({ nome, ordem: (dados.categorias.at(-1)?.ordem ?? 0) + 1, ativo: true })}
        onSalvar={(i) => pizzariaService.salvarCategoria({ id: i.id, nome: i.nome, ativo: i.ativo, ordem: i.ordem ?? 0 })}
        onExcluir={(i) => excluirComConfirmacao(i.nome, 'Os sabores desta categoria ficam sem categoria.', () => pizzariaService.excluirCategoria(i.id), recarregar)}
        recarregar={recarregar}
      />

      <ListaSimples
        titulo="Ingredientes"
        descricao="Usados nos sabores. Também podem ser criados direto no cadastro do sabor."
        placeholder="Novo ingrediente"
        itens={dados.ingredientes}
        onCriar={(nome) => pizzariaService.criarIngrediente(nome)}
        onSalvar={(i) => pizzariaService.salvarIngrediente(i)}
        onExcluir={(i) => excluirComConfirmacao(i.nome, 'O ingrediente sai de todos os sabores.', () => pizzariaService.excluirIngrediente(i.id), recarregar)}
        recarregar={recarregar}
      />
    </div>
  )
}

interface ItemSimples {
  id: string
  nome: string
  ativo: boolean
  ordem?: number
}

function ListaSimples({
  titulo,
  descricao,
  placeholder,
  itens,
  onCriar,
  onSalvar,
  onExcluir,
  recarregar,
}: {
  titulo: string
  descricao: string
  placeholder: string
  itens: ItemSimples[]
  onCriar: (nome: string) => Promise<unknown>
  onSalvar: (i: ItemSimples) => Promise<unknown>
  onExcluir: (i: ItemSimples) => void
  recarregar: () => void
}) {
  const [novo, setNovo] = useState('')
  const [editando, setEditando] = useState<{ id: string; nome: string } | null>(null)

  const criar = async () => {
    if (!novo.trim()) return
    if (await gravar(() => onCriar(novo.trim()), `"${novo.trim()}" criado`)) {
      setNovo('')
      recarregar()
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
      <div>
        <h2 className="text-base font-semibold">{titulo}</h2>
        <p className="text-sm text-muted-foreground">{descricao}</p>
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); criar() }}>
        <Input value={novo} maxLength={80} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setNovo(e.target.value)} />
        <Button type="submit" variant="outline" disabled={!novo.trim()}><Plus /> Adicionar</Button>
      </form>
      {itens.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {itens.map((i) => (
            <li key={i.id} className="flex items-center gap-2 px-3 py-2">
              {editando?.id === i.id ? (
                <form
                  className="flex flex-1 items-center gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault()
                    if (!editando.nome.trim()) return
                    if (await gravar(() => onSalvar({ ...i, nome: editando.nome }), 'Salvo')) {
                      setEditando(null)
                      recarregar()
                    }
                  }}
                >
                  <Input value={editando.nome} maxLength={80} autoFocus aria-label={`Novo nome de ${i.nome}`} onChange={(e) => setEditando({ id: i.id, nome: e.target.value })} />
                  <Button type="submit" size="sm">Salvar</Button>
                  <button type="button" className="rounded p-2 hover:bg-accent" aria-label="Cancelar" onClick={() => setEditando(null)}><X className="size-4" /></button>
                </form>
              ) : (
                <>
                  <span className={cn('flex-1 text-sm', !i.ativo && 'text-muted-foreground')}>{i.nome}</span>
                  <button
                    type="button"
                    onClick={async () => { if (await gravar(() => onSalvar({ ...i, ativo: !i.ativo }), i.ativo ? 'Desativado' : 'Ativado')) recarregar() }}
                    title={i.ativo ? 'Desativar' : 'Ativar'}
                  >
                    <SeloAtivo ativo={i.ativo} />
                  </button>
                  <button type="button" className="rounded p-2 hover:bg-accent" aria-label={`Renomear ${i.nome}`} onClick={() => setEditando({ id: i.id, nome: i.nome })}>
                    <Pencil className="size-4 text-muted-foreground" />
                  </button>
                  <button type="button" className="rounded p-2 hover:bg-destructive/5" aria-label={`Excluir ${i.nome}`} onClick={() => onExcluir(i)}>
                    <Trash2 className="size-4 text-destructive" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
