/**
 * Produtos › Complementos (módulo Complementos, OonSystems Food).
 * Grupos reutilizáveis (ex.: "Ponto da carne", "Adicionais", "Coberturas"),
 * com mínimo/máximo, opções com preço e os produtos que mostram o grupo.
 */

import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { ListPlus, Plus, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { InputMoeda } from '@/components/ui/input-moeda'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatarMoeda } from '@/utils/formatacao'
import { cn } from '@/lib/utils'
import {
  AcoesLinha, classeCelula, classeLinha, excluirComConfirmacao, gravar, SeloAtivo, TabelaCadastro, useListaDaLoja,
} from '@/features/pizzaria/telas/comum'
import { complementosService, validarGrupo, type GrupoCadastro, type GrupoParaSalvar } from './complementosService'
import { regraDoGrupo } from './complementos'

type Produto = Awaited<ReturnType<typeof complementosService.listarProdutos>>[number]
interface Dados { grupos: GrupoCadastro[]; produtos: Produto[] }

const NOVO: GrupoParaSalvar = {
  nome: '', descricao: null, minimo: 0, maximo: 1, permite_repetir: false, ativo: true, ordem: 0,
  opcoes: [{ nome: '', preco: 0, ativo: true }], produtos: [],
}

/** Atalhos para os casos mais comuns */
const MODELOS: Array<{ rotulo: string; minimo: number; maximo: number; permite_repetir: boolean }> = [
  { rotulo: 'Escolha 1 (obrigatório)', minimo: 1, maximo: 1, permite_repetir: false },
  { rotulo: 'Escolha 1 (opcional)', minimo: 0, maximo: 1, permite_repetir: false },
  { rotulo: 'Vários (opcional)', minimo: 0, maximo: 5, permite_repetir: true },
]

export default function ComplementosPage() {
  const { dados, carregando, recarregar } = useListaDaLoja<Dados>(
    async () => {
      const [grupos, produtos] = await Promise.all([complementosService.listarGrupos(), complementosService.listarProdutos()])
      return { grupos, produtos }
    },
    { grupos: [], produtos: [] },
  )
  const [form, setForm] = useState<GrupoParaSalvar | null>(null)

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Complementos"
        descricao="Grupos de opções para os produtos (ponto da carne, adicionais, coberturas). O cliente escolhe no cardápio, no PDV e nas comandas; o preço é conferido no servidor."
        icone={ListPlus}
        acoes={<Button onClick={() => setForm({ ...NOVO, opcoes: [...NOVO.opcoes], ordem: (dados.grupos.at(-1)?.ordem ?? 0) + 1 })}><Plus /> Novo grupo</Button>}
      />

      {carregando ? (
        <TabelaCarregando colunas={5} linhas={2} />
      ) : (
        <TabelaCadastro colunas={[{ titulo: 'Grupo' }, { titulo: 'Regra' }, { titulo: 'Opções' }, { titulo: 'Produtos' }, { titulo: 'Status' }, { titulo: 'Ações', direita: true }]}>
          {dados.grupos.map((g) => {
            const ativas = g.opcoes.filter((o) => o.ativo)
            return (
              <tr key={g.id} className={classeLinha}>
                <td className={`${classeCelula} font-medium`}>{g.nome}</td>
                <td className={`${classeCelula} text-xs`}>{regraDoGrupo({ ...g, descricao: g.descricao, opcoes: [] })}</td>
                <td className={`${classeCelula} max-w-[260px] text-xs text-muted-foreground`}>
                  <span className="line-clamp-2">
                    {ativas.map((o) => (o.preco > 0 ? `${o.nome} (+${formatarMoeda(o.preco)})` : o.nome)).join(', ') || 'Nenhuma ativa'}
                  </span>
                </td>
                <td className={`${classeCelula} text-xs`}>
                  {g.produtos.length === 0 ? <span className="text-warning-foreground">Nenhum</span> : `${g.produtos.length} produto${g.produtos.length > 1 ? 's' : ''}`}
                </td>
                <td className={classeCelula}><SeloAtivo ativo={g.ativo} /></td>
                <td className={`${classeCelula} text-right`}>
                  <AcoesLinha
                    nome={g.nome}
                    ativo={g.ativo}
                    onEditar={() => setForm({ ...g, opcoes: g.opcoes.map((o) => ({ ...o })), produtos: [...g.produtos] })}
                    onAlternar={async () => {
                      if (await gravar(() => complementosService.salvarGrupo({ ...g, ativo: !g.ativo }), g.ativo ? 'Grupo desativado' : 'Grupo ativado')) recarregar()
                    }}
                    onExcluir={() => excluirComConfirmacao(g.nome, 'Some dos produtos. Pedidos, vendas e comandas já feitos não mudam.', () => complementosService.excluirGrupo(g.id), recarregar)}
                  />
                </td>
              </tr>
            )
          })}
          {dados.grupos.length === 0 && (
            <tr><td colSpan={6}><EstadoVazio icone={ListPlus} titulo="Nenhum grupo cadastrado" descricao='Ex.: "Ponto da carne" (escolha 1, obrigatório) ou "Adicionais" (bacon +R$ 4,50, cheddar +R$ 3,00).' /></td></tr>
          )}
        </TabelaCadastro>
      )}

      {form && <ModalGrupo inicial={form} produtos={dados.produtos} onFechar={() => setForm(null)} onSalvo={() => { setForm(null); recarregar() }} />}
    </div>
  )
}

function ModalGrupo({ inicial, produtos, onFechar, onSalvo }: { inicial: GrupoParaSalvar; produtos: Produto[]; onFechar: () => void; onSalvo: () => void }) {
  const [form, setForm] = useState<GrupoParaSalvar>(inicial)
  const [salvando, setSalvando] = useState(false)
  const [busca, setBusca] = useState('')
  const erro = validarGrupo(form)

  const produtosFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return produtos.filter((p) => !termo || p.nome.toLowerCase().includes(termo) || (p.categoria_nome ?? '').toLowerCase().includes(termo))
  }, [busca, produtos])

  const mudarOpcao = (idx: number, mudanca: Partial<GrupoParaSalvar['opcoes'][number]>) =>
    setForm({ ...form, opcoes: form.opcoes.map((o, n) => (n === idx ? { ...o, ...mudanca } : o)) })
  const alternarProduto = (id: string) =>
    setForm({ ...form, produtos: form.produtos.includes(id) ? form.produtos.filter((p) => p !== id) : [...form.produtos, id] })
  const numero = (v: string) => Math.max(0, Math.min(50, Math.floor(Number(v) || 0)))

  const salvar = async () => {
    if (erro) return toast.error(erro)
    setSalvando(true)
    const ok = await gravar(() => complementosService.salvarGrupo(form), form.id ? 'Grupo salvo' : 'Grupo criado')
    setSalvando(false)
    if (ok) onSalvo()
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{form.id ? 'Editar grupo' : 'Novo grupo de complementos'}</DialogTitle>
          <DialogDescription>{regraDoGrupo({ ...form, id: '', descricao: null, opcoes: [] })}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="grupo-nome">Nome *</Label>
              <Input id="grupo-nome" maxLength={80} autoFocus placeholder="Ex.: Adicionais" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="grupo-desc">Texto de ajuda</Label>
              <Input id="grupo-desc" maxLength={200} placeholder="Ex.: Deixe seu lanche do seu jeito" value={form.descricao ?? ''} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
            </div>
          </div>

          <fieldset className="space-y-3 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-medium">Regra de escolha</legend>
            <div className="flex flex-wrap gap-2">
              {MODELOS.map((m) => {
                const igual = form.minimo === m.minimo && form.maximo === m.maximo && form.permite_repetir === m.permite_repetir
                return (
                  <button key={m.rotulo} type="button" aria-pressed={igual}
                    onClick={() => setForm({ ...form, minimo: m.minimo, maximo: m.maximo, permite_repetir: m.permite_repetir })}
                    className={cn('rounded-full border px-3 py-1 text-xs', igual ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent')}>
                    {m.rotulo}
                  </button>
                )
              })}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="grupo-min">Mínimo</Label>
                <Input id="grupo-min" type="number" inputMode="numeric" min={0} max={50} value={form.minimo}
                  onChange={(e) => setForm({ ...form, minimo: numero(e.target.value) })} />
                <p className="text-xs text-muted-foreground">0 = opcional</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="grupo-max">Máximo</Label>
                <Input id="grupo-max" type="number" inputMode="numeric" min={1} max={50} value={form.maximo}
                  onChange={(e) => {
                    const maximo = Math.max(1, numero(e.target.value))
                    setForm({ ...form, maximo, permite_repetir: maximo === 1 ? false : form.permite_repetir })
                  }} />
                <p className="text-xs text-muted-foreground">1 = escolha única</p>
              </div>
              <div className="col-span-2 self-center sm:col-span-1">
                <Switch checked={form.permite_repetir} disabled={form.maximo === 1}
                  onChange={(v) => setForm({ ...form, permite_repetir: v })} label="Repetir a mesma opção" description="Ex.: 2x bacon" />
              </div>
            </div>
          </fieldset>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Opções *</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setForm({ ...form, opcoes: [...form.opcoes, { nome: '', preco: 0, ativo: true }] })}>
                <Plus /> Opção
              </Button>
            </div>
            <ul className="space-y-2">
              {form.opcoes.map((o, idx) => (
                <li key={o.id ?? `nova-${idx}`} className="grid grid-cols-[1fr_120px_auto_auto] items-center gap-2">
                  <Input aria-label={`Nome da opção ${idx + 1}`} maxLength={80} placeholder="Ex.: Bacon" value={o.nome} onChange={(e) => mudarOpcao(idx, { nome: e.target.value })} />
                  <InputMoeda aria-label={`Preço da opção ${idx + 1}`} value={o.preco} onChange={(v) => mudarOpcao(idx, { preco: v })} />
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <input type="checkbox" className="size-4 accent-primary" checked={o.ativo} onChange={(e) => mudarOpcao(idx, { ativo: e.target.checked })} />
                    Disponível
                  </label>
                  <button type="button" className="rounded p-2 hover:bg-destructive/5" aria-label={`Remover opção ${o.nome || idx + 1}`}
                    onClick={() => setForm({ ...form, opcoes: form.opcoes.filter((_, n) => n !== idx) })}>
                    <Trash2 className="size-4 text-destructive" />
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Preço R$ 0,00 = sem custo extra. Desligue a opção quando acabar (ela some na hora).</p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">Produtos que mostram este grupo ({form.produtos.length})</span>
              <div className="relative w-48">
                <Search className="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input aria-label="Buscar produto" className="h-8 pl-8" placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />
              </div>
            </div>
            <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {produtosFiltrados.map((p) => (
                <li key={p.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40">
                    <input type="checkbox" className="size-4 accent-primary" checked={form.produtos.includes(p.id)} onChange={() => alternarProduto(p.id)} />
                    <span className={cn('min-w-0 flex-1 truncate', !p.ativo && 'text-muted-foreground line-through')}>{p.nome}</span>
                    {p.categoria_nome && <span className="shrink-0 text-xs text-muted-foreground">{p.categoria_nome}</span>}
                  </label>
                </li>
              ))}
              {produtosFiltrados.length === 0 && <li className="px-3 py-4 text-center text-sm text-muted-foreground">Nenhum produto encontrado</li>}
            </ul>
          </div>

          <Switch checked={form.ativo} onChange={(v) => setForm({ ...form, ativo: v })} label="Grupo ativo" description="Desligado, some de todos os produtos." />
        </div>

        <DialogFooter className="items-center gap-2">
          {erro && <p className="mr-auto text-sm text-destructive" role="status">{erro}</p>}
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button onClick={salvar} disabled={salvando} aria-disabled={!!erro}>{salvando ? 'Salvando…' : 'Salvar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
