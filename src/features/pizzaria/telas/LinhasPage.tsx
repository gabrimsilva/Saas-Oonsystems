/**
 * Pizzaria › Pizzas no cardápio: os cards que o cliente toca para montar a
 * pizza (ex.: "Pizzas salgadas", "Pizzas doces"). Cada um define em que
 * categoria do catálogo aparece e quais categorias de sabor aceita.
 */

import { useState } from 'react'
import toast from 'react-hot-toast'
import { LayoutGrid, Pizza, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import ImageUpload from '@/components/ImageUpload'
import { campoBase } from '@/components/ui/estilos'
import { Alerta, CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { categoriaService, type CategoriaSupabase } from '@/services'
import { cn } from '@/lib/utils'
import { pizzariaService, type PizzaCategoria, type PizzaLinha } from '../pizzariaService'
import { AcoesLinha, classeCelula, classeLinha, excluirComConfirmacao, gravar, SeloAtivo, TabelaCadastro, useListaDaLoja } from './comum'

type Form = Omit<PizzaLinha, 'id'> & { id?: string }
const NOVA: Form = { nome: '', descricao: '', imagem_path: null, categoria_id: null, categoria_nome: null, ativo: true, categorias_sabor: [] }

interface Dados {
  linhas: PizzaLinha[]
  categoriasProduto: CategoriaSupabase[]
  categoriasSabor: PizzaCategoria[]
  temSabores: boolean
}

export default function LinhasPage() {
  const { dados, carregando, recarregar } = useListaDaLoja<Dados>(
    async () => {
      const [linhas, categoriasProduto, categoriasSabor, sabores] = await Promise.all([
        pizzariaService.listarLinhas(),
        categoriaService.buscarTodas(),
        pizzariaService.listarCategorias(),
        pizzariaService.listarSabores(),
      ])
      return { linhas, categoriasProduto, categoriasSabor, temSabores: sabores.some((s) => s.ativo && s.precos.length > 0) }
    },
    { linhas: [], categoriasProduto: [], categoriasSabor: [], temSabores: false },
  )
  const [form, setForm] = useState<Form | null>(null)

  const nomesSabor = (ids: string[]) =>
    ids.length ? ids.map((id) => dados.categoriasSabor.find((c) => c.id === id)?.nome ?? '—').join(', ') : 'Todos os sabores'

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Pizzas no cardápio"
        descricao="Os cards que o cliente toca para montar a pizza no catálogo. O preço vem do tamanho e dos sabores escolhidos."
        icone={LayoutGrid}
        acoes={<Button onClick={() => setForm({ ...NOVA })}><Plus /> Nova pizza no cardápio</Button>}
      />

      {!carregando && !dados.temSabores && (
        <Alerta tipo="atencao" titulo="Cadastre tamanhos e sabores primeiro">
          O card só aparece no catálogo quando há ao menos um sabor ativo com preço.
        </Alerta>
      )}

      {carregando ? (
        <TabelaCarregando colunas={5} linhas={2} />
      ) : (
        <TabelaCadastro colunas={[{ titulo: 'Pizza' }, { titulo: 'Categoria no catálogo' }, { titulo: 'Sabores aceitos' }, { titulo: 'Status' }, { titulo: 'Ações', direita: true }]}>
          {dados.linhas.map((l) => (
            <tr key={l.id} className={classeLinha}>
              <td className={classeCelula}>
                <div className="flex items-center gap-3">
                  {l.imagem_path ? (
                    <img src={l.imagem_path} alt="" className="size-10 shrink-0 rounded-md border border-border object-cover" />
                  ) : (
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted"><Pizza className="size-4 text-muted-foreground" /></div>
                  )}
                  <span className="font-medium">{l.nome}</span>
                </div>
              </td>
              <td className={classeCelula}>{l.categoria_nome || '—'}</td>
              <td className={`${classeCelula} text-xs text-muted-foreground`}>{nomesSabor(l.categorias_sabor)}</td>
              <td className={classeCelula}><SeloAtivo ativo={l.ativo} /></td>
              <td className={`${classeCelula} text-right`}>
                <AcoesLinha
                  nome={l.nome}
                  ativo={l.ativo}
                  onEditar={() => setForm({ ...l })}
                  onAlternar={async () => {
                    if (await gravar(() => pizzariaService.salvarLinha({ ...l, ativo: !l.ativo }), l.ativo ? 'Desativada' : 'Ativada')) recarregar()
                  }}
                  onExcluir={() => excluirComConfirmacao(l.nome, 'O card sai do catálogo. Pedidos já feitos não mudam.', () => pizzariaService.excluirLinha(l.id), recarregar)}
                />
              </td>
            </tr>
          ))}
          {dados.linhas.length === 0 && (
            <tr>
              <td colSpan={5}>
                <EstadoVazio icone={Pizza} titulo="Nenhuma pizza no cardápio" descricao='Ex.: "Pizzas salgadas" (sabores Tradicionais e Especiais) e "Pizzas doces".' />
              </td>
            </tr>
          )}
        </TabelaCadastro>
      )}

      {form && <ModalLinha inicial={form} dados={dados} onFechar={() => setForm(null)} onSalvo={() => { setForm(null); recarregar() }} />}
    </div>
  )
}

function ModalLinha({ inicial, dados, onFechar, onSalvo }: { inicial: Form; dados: Dados; onFechar: () => void; onSalvo: () => void }) {
  const [form, setForm] = useState<Form>(inicial)
  const [salvando, setSalvando] = useState(false)
  const [tentou, setTentou] = useState(false)

  const salvar = async () => {
    setTentou(true)
    if (!form.nome.trim()) return toast.error('Informe o nome')
    if (!form.categoria_id) return toast.error('Escolha a categoria em que o card aparece no catálogo')
    setSalvando(true)
    const ok = await gravar(() => pizzariaService.salvarLinha(form), form.id ? 'Salvo' : 'Pizza adicionada ao cardápio')
    setSalvando(false)
    if (ok) onSalvo()
  }

  const alternarCategoria = (id: string) =>
    setForm((f) => ({ ...f, categorias_sabor: f.categorias_sabor.includes(id) ? f.categorias_sabor.filter((c) => c !== id) : [...f.categorias_sabor, id] }))

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{form.id ? 'Editar pizza do cardápio' : 'Nova pizza no cardápio'}</DialogTitle>
          <DialogDescription>O cliente toca neste card e monta a pizza: tamanho, sabores, borda e adicionais.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="linha-nome">Nome *</Label>
            <Input id="linha-nome" value={form.nome} maxLength={80} autoFocus placeholder="Ex.: Monte sua pizza" aria-invalid={tentou && !form.nome.trim()}
              onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            <p className="text-xs text-muted-foreground">
              O card não é um sabor: é onde o cliente monta a pizza escolhendo os sabores cadastrados em Sabores.
              Use um nome geral, como "Monte sua pizza" ou "Pizzas doces".
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="linha-descricao">Descrição</Label>
            <Textarea id="linha-descricao" rows={2} maxLength={500} value={form.descricao ?? ''} placeholder="Ex.: Escolha até 3 sabores na pizza grande."
              onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="linha-categoria">Categoria no catálogo *</Label>
            <select
              id="linha-categoria"
              className={cn(campoBase, 'h-9 px-3')}
              value={form.categoria_id ?? ''}
              aria-invalid={tentou && !form.categoria_id}
              onChange={(e) => {
                const c = dados.categoriasProduto.find((x) => x.id === e.target.value)
                setForm({ ...form, categoria_id: c?.id ?? null, categoria_nome: c?.nome ?? null })
              }}
            >
              <option value="">Escolha…</option>
              {dados.categoriasProduto.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
            {dados.categoriasProduto.length === 0 && <p className="text-xs text-muted-foreground">Crie uma categoria em Produtos › Categorias (ex.: "Pizzas").</p>}
          </div>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">Foto</span>
            <ImageUpload
              currentImageUrl={form.imagem_path ?? undefined}
              onImageUploaded={(url) => setForm({ ...form, imagem_path: url || null })}
              bucketName="produtos-imagens"
              folder="pizzaria"
              recommendedSize="400x300px"
              placeholder="Clique para enviar a foto do card"
              maxSizeMB={5}
            />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Sabores aceitos</legend>
            {dados.categoriasSabor.length === 0 ? (
              <p className="text-xs text-muted-foreground">Sem categorias de sabor: o card aceita todos os sabores.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  {dados.categoriasSabor.map((c) => {
                    const marcado = form.categorias_sabor.includes(c.id)
                    return (
                      <button key={c.id} type="button" role="checkbox" aria-checked={marcado} onClick={() => alternarCategoria(c.id)}
                        className={cn('rounded-full border px-3 py-1 text-sm', marcado ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-accent')}>
                        {c.nome}
                      </button>
                    )
                  })}
                </div>
                <p className="text-xs text-muted-foreground">Nenhuma marcada = aceita todos os sabores.</p>
              </>
            )}
          </fieldset>
          <Switch checked={form.ativo} onChange={(v) => setForm({ ...form, ativo: v })} label="Ativo" description="Inativo some do catálogo." />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={salvar} loading={salvando}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
