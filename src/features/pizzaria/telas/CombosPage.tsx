/**
 * Pizzaria › Combos (combo fechado): preço fixo; itens = pizza (card +
 * tamanho; o cliente escolhe os sabores), produto fixo ou escolha entre
 * produtos (ex.: Coca ou Guaraná). Sem borda e sem adicionais na pizza.
 */

import { useState } from 'react'
import toast from 'react-hot-toast'
import { Gift, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { InputMoeda } from '@/components/ui/input-moeda'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import ImageUpload from '@/components/ImageUpload'
import { campoBase } from '@/components/ui/estilos'
import { CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { produtoService, type ProdutoSupabase } from '@/services'
import { formatarMoeda } from '@/utils/formatacao'
import { cn } from '@/lib/utils'
import {
  pizzariaService,
  validarComboCadastro,
  type ItemComboCadastro,
  type PizzaCombo,
  type PizzaLinha,
  type PizzaTamanho,
} from '../pizzariaService'
import { AcoesLinha, classeCelula, classeLinha, excluirComConfirmacao, gravar, SeloAtivo, TabelaCadastro, useListaDaLoja } from './comum'

type Form = Omit<PizzaCombo, 'id'> & { id?: string }
const NOVO: Form = { nome: '', descricao: '', imagem_path: null, preco: 0, vigencia_inicio: null, vigencia_fim: null, ordem: 0, ativo: true, itens: [] }

interface Dados {
  combos: PizzaCombo[]
  linhas: PizzaLinha[]
  tamanhos: PizzaTamanho[]
  produtos: ProdutoSupabase[]
}

const dataBr = (d: string | null) => (d ? d.split('-').reverse().join('/') : null)

export default function CombosPage() {
  const { dados, carregando, recarregar } = useListaDaLoja<Dados>(
    async () => {
      const [combos, linhas, tamanhos, produtos] = await Promise.all([
        pizzariaService.listarCombos(),
        pizzariaService.listarLinhas(),
        pizzariaService.listarTamanhos(),
        produtoService.buscarTodos(),
      ])
      return { combos, linhas, tamanhos, produtos }
    },
    { combos: [], linhas: [], tamanhos: [], produtos: [] },
  )
  const [form, setForm] = useState<Form | null>(null)

  const resumoItens = (c: PizzaCombo) =>
    c.itens
      .map((i) => {
        if (i.tipo === 'pizza') return `${i.quantidade}x pizza ${dados.tamanhos.find((t) => t.id === i.tamanho_id)?.nome ?? ''}`
        if (i.tipo === 'produto') return `${i.quantidade}x ${dados.produtos.find((p) => p.id === i.produto_id)?.nome ?? 'produto'}`
        return `${i.quantidade}x ${i.rotulo}`
      })
      .join(' + ')

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Combos"
        descricao="Combos fechados com preço fixo: pizza (o cliente escolhe os sabores), produtos e opções de escolha."
        icone={Gift}
        acoes={<Button onClick={() => setForm({ ...NOVO, ordem: (dados.combos.at(-1)?.ordem ?? 0) + 1 })}><Plus /> Novo combo</Button>}
      />

      {carregando ? (
        <TabelaCarregando colunas={5} linhas={2} />
      ) : (
        <TabelaCadastro colunas={[{ titulo: 'Combo' }, { titulo: 'Itens' }, { titulo: 'Preço' }, { titulo: 'Vigência' }, { titulo: 'Status' }, { titulo: 'Ações', direita: true }]}>
          {dados.combos.map((c) => (
            <tr key={c.id} className={classeLinha}>
              <td className={`${classeCelula} font-medium`}>{c.nome}</td>
              <td className={`${classeCelula} text-xs text-muted-foreground`}>{resumoItens(c) || '—'}</td>
              <td className={`${classeCelula} tabular-nums`}>{formatarMoeda(c.preco)}</td>
              <td className={`${classeCelula} text-xs`}>
                {c.vigencia_inicio || c.vigencia_fim ? `${dataBr(c.vigencia_inicio) ?? '…'} a ${dataBr(c.vigencia_fim) ?? '…'}` : 'Sempre'}
              </td>
              <td className={classeCelula}><SeloAtivo ativo={c.ativo} /></td>
              <td className={`${classeCelula} text-right`}>
                <AcoesLinha
                  nome={c.nome}
                  ativo={c.ativo}
                  onEditar={() => setForm({ ...c, itens: c.itens.map((i) => ({ ...i })) })}
                  onAlternar={async () => {
                    if (await gravar(() => pizzariaService.salvarCombo({ ...c, ativo: !c.ativo }), c.ativo ? 'Combo desativado' : 'Combo ativado')) recarregar()
                  }}
                  onExcluir={() => excluirComConfirmacao(c.nome, 'Pedidos já feitos não mudam.', () => pizzariaService.excluirCombo(c.id), recarregar)}
                />
              </td>
            </tr>
          ))}
          {dados.combos.length === 0 && (
            <tr><td colSpan={6}><EstadoVazio icone={Gift} titulo="Nenhum combo cadastrado" descricao='Ex.: "Pizza Grande + Refri 2 L" por R$ 69,90.' /></td></tr>
          )}
        </TabelaCadastro>
      )}

      {form && <ModalCombo inicial={form} dados={dados} onFechar={() => setForm(null)} onSalvo={() => { setForm(null); recarregar() }} />}
    </div>
  )
}

function ModalCombo({ inicial, dados, onFechar, onSalvo }: { inicial: Form; dados: Dados; onFechar: () => void; onSalvo: () => void }) {
  const [form, setForm] = useState<Form>(inicial)
  const [salvando, setSalvando] = useState(false)

  const somaAvulsa = form.itens.reduce((t, i) => {
    if (i.tipo === 'produto') return t + (Number(dados.produtos.find((p) => p.id === i.produto_id)?.preco) || 0) * i.quantidade
    return t
  }, 0)

  const mudarItem = (idx: number, mudanca: Partial<ItemComboCadastro>) =>
    setForm({ ...form, itens: form.itens.map((i, n) => (n === idx ? { ...i, ...mudanca } : i)) })

  const novoItem = (tipo: ItemComboCadastro['tipo']): ItemComboCadastro => ({
    tipo,
    produto_id: tipo === 'pizza' ? dados.linhas.find((l) => l.ativo)?.id ?? null : null,
    tamanho_id: tipo === 'pizza' ? dados.tamanhos.find((t) => t.ativo)?.id ?? null : null,
    rotulo: tipo === 'escolha' ? 'Refrigerante' : null,
    quantidade: 1,
    opcoes: [],
  })

  const salvar = async () => {
    const erro = validarComboCadastro(form)
    if (erro) return toast.error(erro)
    setSalvando(true)
    const ok = await gravar(() => pizzariaService.salvarCombo(form), form.id ? 'Combo salvo' : 'Combo criado')
    setSalvando(false)
    if (ok) onSalvo()
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{form.id ? 'Editar combo' : 'Novo combo'}</DialogTitle>
          <DialogDescription>Combo fechado: preço fixo, sabores à escolha, sem borda e sem adicionais na pizza.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <div className="space-y-1.5">
              <Label htmlFor="combo-nome">Nome *</Label>
              <Input id="combo-nome" maxLength={80} autoFocus value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="combo-preco">Preço do combo *</Label>
              <InputMoeda id="combo-preco" value={form.preco} onChange={(v) => setForm({ ...form, preco: v })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="combo-desc">Descrição</Label>
            <Textarea id="combo-desc" rows={2} maxLength={1000} value={form.descricao ?? ''} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">Foto</span>
            <ImageUpload currentImageUrl={form.imagem_path ?? undefined} onImageUploaded={(url) => setForm({ ...form, imagem_path: url || null })}
              bucketName="produtos-imagens" folder="pizzaria" recommendedSize="400x300px" placeholder="Clique para enviar a foto do combo" maxSizeMB={5} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="combo-de">Vale de (opcional)</Label>
              <Input id="combo-de" type="date" value={form.vigencia_inicio ?? ''} onChange={(e) => setForm({ ...form, vigencia_inicio: e.target.value || null })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="combo-ate">Até (opcional)</Label>
              <Input id="combo-ate" type="date" value={form.vigencia_fim ?? ''} onChange={(e) => setForm({ ...form, vigencia_fim: e.target.value || null })} />
            </div>
          </div>
          <Switch checked={form.ativo} onChange={(v) => setForm({ ...form, ativo: v })} label="Ativo" description="Some do cardápio se algum item ficar indisponível ou fora da vigência." />

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Itens do combo</h3>
            {form.itens.map((i, idx) => (
              <div key={idx} className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase text-muted-foreground">
                    {i.tipo === 'pizza' ? 'Pizza' : i.tipo === 'produto' ? 'Produto' : 'Escolha'}
                  </span>
                  <Input type="number" min={1} max={20} className="ml-auto w-20" aria-label="Quantidade" value={i.quantidade}
                    onChange={(e) => mudarItem(idx, { quantidade: Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 1))) })} />
                  <button type="button" className="rounded p-2 hover:bg-destructive/5" aria-label="Tirar item"
                    onClick={() => setForm({ ...form, itens: form.itens.filter((_, n) => n !== idx) })}>
                    <Trash2 className="size-4 text-destructive" />
                  </button>
                </div>
                {i.tipo === 'pizza' && (
                  <div className="grid grid-cols-2 gap-2">
                    <select className={cn(campoBase, 'h-9 px-3')} value={i.produto_id ?? ''} onChange={(e) => mudarItem(idx, { produto_id: e.target.value || null })} aria-label="Pizza do cardápio">
                      <option value="">Pizza do cardápio…</option>
                      {dados.linhas.map((l) => <option key={l.id} value={l.id}>{l.nome}{l.ativo ? '' : ' (inativa)'}</option>)}
                    </select>
                    <select className={cn(campoBase, 'h-9 px-3')} value={i.tamanho_id ?? ''} onChange={(e) => mudarItem(idx, { tamanho_id: e.target.value || null })} aria-label="Tamanho">
                      <option value="">Tamanho…</option>
                      {dados.tamanhos.map((t) => <option key={t.id} value={t.id}>{t.nome} (até {t.max_sabores} sabores)</option>)}
                    </select>
                  </div>
                )}
                {i.tipo === 'produto' && (
                  <select className={cn(campoBase, 'h-9 w-full px-3')} value={i.produto_id ?? ''} onChange={(e) => mudarItem(idx, { produto_id: e.target.value || null })} aria-label="Produto">
                    <option value="">Produto…</option>
                    {dados.produtos.map((p) => <option key={p.id} value={p.id}>{p.nome} · {formatarMoeda(Number(p.preco) || 0)}</option>)}
                  </select>
                )}
                {i.tipo === 'escolha' && (
                  <div className="space-y-2">
                    <Input placeholder="Nome da escolha (ex.: Refrigerante 2 L)" maxLength={80} value={i.rotulo ?? ''} onChange={(e) => mudarItem(idx, { rotulo: e.target.value })} />
                    <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                      {dados.produtos.map((p) => {
                        const marcado = i.opcoes.includes(p.id)
                        return (
                          <button key={p.id} type="button" role="checkbox" aria-checked={marcado}
                            onClick={() => mudarItem(idx, { opcoes: marcado ? i.opcoes.filter((o) => o !== p.id) : [...i.opcoes, p.id] })}
                            className={cn('rounded-full border px-2.5 py-1 text-xs', marcado ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-accent')}>
                            {p.nome}
                          </button>
                        )
                      })}
                    </div>
                    <p className="text-xs text-muted-foreground">O cliente escolhe uma destas opções (troca só entre elas).</p>
                  </div>
                )}
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setForm({ ...form, itens: [...form.itens, novoItem('pizza')] })}><Plus /> Pizza</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setForm({ ...form, itens: [...form.itens, novoItem('produto')] })}><Plus /> Produto</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setForm({ ...form, itens: [...form.itens, novoItem('escolha')] })}><Plus /> Escolha</Button>
            </div>
            {somaAvulsa > 0 && (
              <p className="text-xs text-muted-foreground">Produtos fixos avulsos somam {formatarMoeda(somaAvulsa)} (sem contar as pizzas e as escolhas).</p>
            )}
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
