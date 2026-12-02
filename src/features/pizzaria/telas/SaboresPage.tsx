/**
 * Pizzaria › Sabores: foto, categoria, preço e custo por tamanho e os
 * ingredientes (marcando os que o consumidor pode pedir para tirar).
 */

import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Pizza, Plus, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import ImageUpload from '@/components/ImageUpload'
import { campoBase } from '@/components/ui/estilos'
import { CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import {
  pizzariaService,
  type IngredienteDoSabor,
  type PizzaCategoria,
  type PizzaIngrediente,
  type PizzaSabor,
  type PizzaTamanho,
} from '../pizzariaService'
import {
  AcoesLinha,
  classeCelula,
  classeLinha,
  excluirComConfirmacao,
  GradePrecos,
  gravar,
  resumoPrecos,
  SeloAtivo,
  TabelaCadastro,
  useListaDaLoja,
  validarGrade,
} from './comum'

type Form = Omit<PizzaSabor, 'id'> & { id?: string }
const NOVO: Form = { categoria_id: null, nome: '', descricao: '', imagem_path: null, ordem: 0, ativo: true, precos: [], ingredientes: [] }

interface Dados {
  sabores: PizzaSabor[]
  tamanhos: PizzaTamanho[]
  categorias: PizzaCategoria[]
  ingredientes: PizzaIngrediente[]
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function SaboresPage() {
  const { dados, carregando, recarregar } = useListaDaLoja<Dados>(
    async () => {
      const [sabores, tamanhos, categorias, ingredientes] = await Promise.all([
        pizzariaService.listarSabores(),
        pizzariaService.listarTamanhos(),
        pizzariaService.listarCategorias(),
        pizzariaService.listarIngredientes(),
      ])
      return { sabores, tamanhos, categorias, ingredientes }
    },
    { sabores: [], tamanhos: [], categorias: [], ingredientes: [] },
  )
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState('')
  const [status, setStatus] = useState<'' | 'ativo' | 'inativo'>('')
  const [form, setForm] = useState<Form | null>(null)

  const nomeCategoria = (id: string | null) => dados.categorias.find((c) => c.id === id)?.nome ?? 'Sem categoria'

  const visiveis = useMemo(() => {
    const termo = semAcento(busca.trim())
    return dados.sabores.filter((s) => {
      if (categoria === 'sem' ? s.categoria_id !== null : categoria && s.categoria_id !== categoria) return false
      if (status && s.ativo !== (status === 'ativo')) return false
      return !termo || semAcento(`${s.nome} ${s.descricao ?? ''}`).includes(termo)
    })
  }, [dados.sabores, busca, categoria, status])

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Sabores"
        descricao="Preço e custo por tamanho, categoria e ingredientes de cada sabor."
        icone={Pizza}
        acoes={<Button onClick={() => setForm({ ...NOVO, ordem: (dados.sabores.at(-1)?.ordem ?? 0) + 1 })}><Plus /> Novo sabor</Button>}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input className="pl-9" placeholder="Buscar sabor" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar sabor" />
        </div>
        <select className={cn(campoBase, 'h-9 w-auto px-3')} value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Filtrar por categoria">
          <option value="">Todas as categorias</option>
          {dados.categorias.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          <option value="sem">Sem categoria</option>
        </select>
        <select className={cn(campoBase, 'h-9 w-auto px-3')} value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Filtrar por status">
          <option value="">Ativos e inativos</option>
          <option value="ativo">Só ativos</option>
          <option value="inativo">Só inativos</option>
        </select>
      </div>

      {carregando ? (
        <TabelaCarregando colunas={5} linhas={4} />
      ) : (
        <TabelaCadastro colunas={[{ titulo: 'Sabor' }, { titulo: 'Categoria' }, { titulo: 'Preços' }, { titulo: 'Status' }, { titulo: 'Ações', direita: true }]}>
          {visiveis.map((s) => (
            <tr key={s.id} className={classeLinha}>
              <td className={classeCelula}>
                <div className="flex items-center gap-3">
                  {s.imagem_path ? (
                    <img src={s.imagem_path} alt="" className="size-10 shrink-0 rounded-md border border-border object-cover" />
                  ) : (
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted"><Pizza className="size-4 text-muted-foreground" /></div>
                  )}
                  <div className="min-w-0">
                    <p className="font-medium">{s.nome}</p>
                    {s.descricao && <p className="max-w-xs truncate text-xs text-muted-foreground">{s.descricao}</p>}
                  </div>
                </div>
              </td>
              <td className={classeCelula}>{nomeCategoria(s.categoria_id)}</td>
              <td className={`${classeCelula} text-xs text-muted-foreground`}>{resumoPrecos(dados.tamanhos, s.precos)}</td>
              <td className={classeCelula}><SeloAtivo ativo={s.ativo} /></td>
              <td className={`${classeCelula} text-right`}>
                <AcoesLinha
                  nome={s.nome}
                  ativo={s.ativo}
                  onEditar={() => setForm({ ...s })}
                  onAlternar={async () => {
                    if (await gravar(() => pizzariaService.salvarSabor({ ...s, ativo: !s.ativo }), s.ativo ? 'Sabor desativado' : 'Sabor ativado')) recarregar()
                  }}
                  onExcluir={() => excluirComConfirmacao(s.nome, 'Pedidos já feitos não mudam. Para só esconder, desative.', () => pizzariaService.excluirSabor(s.id), recarregar)}
                />
              </td>
            </tr>
          ))}
          {visiveis.length === 0 && (
            <tr>
              <td colSpan={5}>
                <EstadoVazio
                  icone={Pizza}
                  titulo={dados.sabores.length ? 'Nenhum sabor neste filtro' : 'Nenhum sabor cadastrado'}
                  descricao={dados.tamanhos.length ? undefined : 'Cadastre os tamanhos antes: o preço do sabor é por tamanho.'}
                />
              </td>
            </tr>
          )}
        </TabelaCadastro>
      )}

      {form && (
        <ModalSabor
          inicial={form}
          dados={dados}
          onFechar={() => setForm(null)}
          onSalvo={() => { setForm(null); recarregar() }}
          onIngredienteCriado={recarregar}
        />
      )}
    </div>
  )
}

function ModalSabor({
  inicial,
  dados,
  onFechar,
  onSalvo,
  onIngredienteCriado,
}: {
  inicial: Form
  dados: Dados
  onFechar: () => void
  onSalvo: () => void
  onIngredienteCriado: () => void
}) {
  const [form, setForm] = useState<Form>(inicial)
  const [salvando, setSalvando] = useState(false)
  const [tentou, setTentou] = useState(false)
  const [ingredientes, setIngredientes] = useState(dados.ingredientes)

  const salvar = async () => {
    setTentou(true)
    if (!form.nome.trim()) return toast.error('Informe o nome do sabor')
    const erroGrade = validarGrade(form.precos, false)
    if (erroGrade) return toast.error(erroGrade)
    setSalvando(true)
    const ok = await gravar(() => pizzariaService.salvarSabor(form), form.id ? 'Sabor salvo' : 'Sabor criado')
    setSalvando(false)
    if (ok) onSalvo()
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{form.id ? 'Editar sabor' : 'Novo sabor'}</DialogTitle>
          <DialogDescription>O preço vale por tamanho; tamanho desmarcado não oferece este sabor.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sab-nome">Nome *</Label>
              <Input id="sab-nome" value={form.nome} maxLength={80} autoFocus aria-invalid={tentou && !form.nome.trim()}
                onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sab-categoria">Categoria</Label>
              <select id="sab-categoria" className={cn(campoBase, 'h-9 px-3')} value={form.categoria_id ?? ''}
                onChange={(e) => setForm({ ...form, categoria_id: e.target.value || null })}>
                <option value="">Sem categoria</option>
                {dados.categorias.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.ativo ? '' : ' (inativa)'}</option>)}
              </select>
              {dados.categorias.length === 0 && <p className="text-xs text-muted-foreground">Crie categorias em Pizzaria › Configurações.</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sab-descricao">Descrição</Label>
            <Textarea id="sab-descricao" rows={2} maxLength={1000} value={form.descricao ?? ''}
              onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <div className="space-y-1.5">
              <span className="text-sm font-medium">Foto</span>
              <ImageUpload
                currentImageUrl={form.imagem_path ?? undefined}
                onImageUploaded={(url) => setForm({ ...form, imagem_path: url || null })}
                bucketName="produtos-imagens"
                folder="pizzaria"
                recommendedSize="400x300px"
                placeholder="Clique para enviar a foto do sabor"
                maxSizeMB={5}
              />
            </div>
            <div className="space-y-3 sm:w-40">
              <div className="space-y-1.5">
                <Label htmlFor="sab-ordem">Ordem</Label>
                <Input id="sab-ordem" type="number" value={form.ordem} onChange={(e) => setForm({ ...form, ordem: Math.floor(Number(e.target.value) || 0) })} />
              </div>
              <Switch checked={form.ativo} onChange={(v) => setForm({ ...form, ativo: v })} label="Ativo" />
            </div>
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Preço por tamanho *</h3>
            <GradePrecos tamanhos={dados.tamanhos} precos={form.precos} onChange={(precos) => setForm({ ...form, precos })} />
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Ingredientes</h3>
            <EditorIngredientes
              disponiveis={ingredientes}
              valor={form.ingredientes}
              onChange={(lista) => setForm({ ...form, ingredientes: lista })}
              onCriado={(novo) => { setIngredientes((l) => [...l, novo].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))); onIngredienteCriado() }}
            />
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={salvar} loading={salvando}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Escolhe ingredientes (ou cria um novo) e marca os que podem ser retirados */
function EditorIngredientes({
  disponiveis,
  valor,
  onChange,
  onCriado,
}: {
  disponiveis: PizzaIngrediente[]
  valor: IngredienteDoSabor[]
  onChange: (v: IngredienteDoSabor[]) => void
  onCriado: (i: PizzaIngrediente) => void
}) {
  const [texto, setTexto] = useState('')
  const [criando, setCriando] = useState(false)
  const nome = (id: string) => disponiveis.find((i) => i.id === id)?.nome ?? '—'
  const escolhidos = new Set(valor.map((v) => v.ingrediente_id))
  const termo = semAcento(texto.trim())
  const sugestoes = termo ? disponiveis.filter((i) => i.ativo && !escolhidos.has(i.id) && semAcento(i.nome).includes(termo)).slice(0, 6) : []
  const existeIgual = disponiveis.some((i) => semAcento(i.nome) === termo)

  const adicionar = (id: string) => {
    onChange([...valor, { ingrediente_id: id, removivel: false, ordem: valor.length }])
    setTexto('')
  }
  const criar = async () => {
    if (!texto.trim() || criando) return
    setCriando(true)
    try {
      const novo = await pizzariaService.criarIngrediente(texto)
      onCriado(novo)
      adicionar(novo.id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao criar o ingrediente')
    } finally {
      setCriando(false)
    }
  }

  return (
    <div className="space-y-2">
      {valor.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {valor.map((v) => (
            <li key={v.ingrediente_id} className={cn('flex items-center gap-2 rounded-full border px-3 py-1 text-sm', v.removivel ? 'border-primary/30 bg-primary/5' : 'border-border bg-card')}>
              <span>{nome(v.ingrediente_id)}</span>
              <label className="flex items-center gap-1 text-xs text-muted-foreground" title="O consumidor pode pedir sem este ingrediente">
                <input type="checkbox" className="size-3.5 accent-primary" checked={v.removivel}
                  onChange={(e) => onChange(valor.map((x) => (x.ingrediente_id === v.ingrediente_id ? { ...x, removivel: e.target.checked } : x)))} />
                pode tirar
              </label>
              <button type="button" className="rounded p-0.5 hover:bg-accent" aria-label={`Tirar ${nome(v.ingrediente_id)} do sabor`}
                onClick={() => onChange(valor.filter((x) => x.ingrediente_id !== v.ingrediente_id))}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <Input
          placeholder="Digite um ingrediente (Enter cria um novo)"
          value={texto}
          aria-label="Adicionar ingrediente"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            if (sugestoes[0] && semAcento(sugestoes[0].nome) === termo) adicionar(sugestoes[0].id)
            else if (!existeIgual) criar()
            else if (sugestoes[0]) adicionar(sugestoes[0].id)
          }}
        />
        {(sugestoes.length > 0 || (termo && !existeIgual)) && (
          <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-border bg-popover shadow-md">
            {sugestoes.map((i) => (
              <li key={i.id}>
                <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => adicionar(i.id)}>{i.nome}</button>
              </li>
            ))}
            {termo && !existeIgual && (
              <li>
                <button type="button" className="w-full px-3 py-2 text-left text-sm text-primary hover:bg-accent" onClick={criar} disabled={criando}>
                  {criando ? 'Criando…' : `Criar "${texto.trim()}"`}
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Marque "pode tirar" nos ingredientes que o cliente pode pedir sem (ex.: cebola).</p>
    </div>
  )
}
