/**
 * Pizzaria › Bordas e Pizzaria › Adicionais (mesma tela, muda o tipo).
 * Preço e custo por tamanho; borda pode ser grátis; adicional tem limite.
 */

import { useState } from 'react'
import toast from 'react-hot-toast'
import { CircleDashed, Plus, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { pizzariaService, type PizzaComplemento, type PizzaTamanho, type TipoComplemento } from '../pizzariaService'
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

type Form = Omit<PizzaComplemento, 'id'> & { id?: string }

const TEXTOS: Record<TipoComplemento, { titulo: string; um: string; novo: string; descricao: string; vazio: string; exemplo: string }> = {
  borda: {
    titulo: 'Bordas',
    um: 'borda',
    novo: 'Nova borda',
    descricao: 'Bordas recheadas ou tradicionais, grátis ou pagas, com preço por tamanho.',
    vazio: 'Nenhuma borda cadastrada',
    exemplo: 'Ex.: Tradicional (grátis), Catupiry, Cheddar.',
  },
  adicional: {
    titulo: 'Adicionais',
    um: 'adicional',
    novo: 'Novo adicional',
    descricao: 'Extras que o cliente acrescenta na pizza, com preço por tamanho e limite de quantidade.',
    vazio: 'Nenhum adicional cadastrado',
    exemplo: 'Ex.: Bacon extra, Queijo extra, Azeitona.',
  },
}

export default function ComplementosPage({ tipo }: { tipo: TipoComplemento }) {
  const t = TEXTOS[tipo]
  const Icone = tipo === 'borda' ? CircleDashed : Sparkles
  const { dados, carregando, recarregar } = useListaDaLoja(
    async () => {
      const [itens, tamanhos] = await Promise.all([pizzariaService.listarComplementos(tipo), pizzariaService.listarTamanhos()])
      return { itens, tamanhos }
    },
    { itens: [] as PizzaComplemento[], tamanhos: [] as PizzaTamanho[] },
  )
  const [form, setForm] = useState<Form | null>(null)

  const novo = (): Form => ({
    tipo,
    nome: '',
    descricao: '',
    max_quantidade: tipo === 'borda' ? 1 : 3,
    ordem: (dados.itens.at(-1)?.ordem ?? 0) + 1,
    ativo: true,
    precos: [],
  })

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina titulo={t.titulo} descricao={t.descricao} icone={Icone} acoes={<Button onClick={() => setForm(novo())}><Plus /> {t.novo}</Button>} />

      {carregando ? (
        <TabelaCarregando colunas={5} linhas={3} />
      ) : (
        <TabelaCadastro
          colunas={[
            { titulo: tipo === 'borda' ? 'Borda' : 'Adicional' },
            { titulo: 'Preços' },
            ...(tipo === 'adicional' ? [{ titulo: 'Limite' }] : []),
            { titulo: 'Status' },
            { titulo: 'Ações', direita: true },
          ]}
        >
          {dados.itens.map((c) => (
            <tr key={c.id} className={classeLinha}>
              <td className={classeCelula}>
                <p className="font-medium">{c.nome}</p>
                {c.descricao && <p className="max-w-xs truncate text-xs text-muted-foreground">{c.descricao}</p>}
              </td>
              <td className={`${classeCelula} text-xs text-muted-foreground`}>{resumoPrecos(dados.tamanhos, c.precos).replaceAll('R$ 0,00', 'grátis')}</td>
              {tipo === 'adicional' && <td className={classeCelula}>até {c.max_quantidade}×</td>}
              <td className={classeCelula}><SeloAtivo ativo={c.ativo} /></td>
              <td className={`${classeCelula} text-right`}>
                <AcoesLinha
                  nome={c.nome}
                  ativo={c.ativo}
                  onEditar={() => setForm({ ...c })}
                  onAlternar={async () => {
                    if (await gravar(() => pizzariaService.salvarComplemento({ ...c, ativo: !c.ativo }), c.ativo ? 'Desativado' : 'Ativado')) recarregar()
                  }}
                  onExcluir={() => excluirComConfirmacao(c.nome, 'Pedidos já feitos não mudam. Para só esconder, desative.', () => pizzariaService.excluirComplemento(c.id), recarregar)}
                />
              </td>
            </tr>
          ))}
          {dados.itens.length === 0 && (
            <tr>
              <td colSpan={tipo === 'adicional' ? 5 : 4}>
                <EstadoVazio icone={Icone} titulo={t.vazio} descricao={t.exemplo} />
              </td>
            </tr>
          )}
        </TabelaCadastro>
      )}

      {form && (
        <ModalComplemento
          inicial={form}
          tamanhos={dados.tamanhos}
          textos={t}
          onFechar={() => setForm(null)}
          onSalvo={() => { setForm(null); recarregar() }}
        />
      )}
    </div>
  )
}

function ModalComplemento({
  inicial,
  tamanhos,
  textos,
  onFechar,
  onSalvo,
}: {
  inicial: Form
  tamanhos: PizzaTamanho[]
  textos: (typeof TEXTOS)[TipoComplemento]
  onFechar: () => void
  onSalvo: () => void
}) {
  const [form, setForm] = useState<Form>(inicial)
  const [salvando, setSalvando] = useState(false)
  const [tentou, setTentou] = useState(false)
  const adicional = form.tipo === 'adicional'

  const salvar = async () => {
    setTentou(true)
    if (!form.nome.trim()) return toast.error(`Informe o nome ${adicional ? 'do adicional' : 'da borda'}`)
    // Borda pode ser grátis; adicional também (ex.: "sem cebola" não é adicional, mas orégano extra pode ser grátis)
    const erro = validarGrade(form.precos, true)
    if (erro) return toast.error(erro)
    setSalvando(true)
    const ok = await gravar(() => pizzariaService.salvarComplemento(form), form.id ? 'Salvo' : 'Criado')
    setSalvando(false)
    if (ok) onSalvo()
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{form.id ? `Editar ${textos.um}` : textos.novo}</DialogTitle>
          <DialogDescription>{textos.exemplo} Preço R$ 0,00 = grátis.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="comp-nome">Nome *</Label>
            <Input id="comp-nome" value={form.nome} maxLength={80} autoFocus aria-invalid={tentou && !form.nome.trim()}
              onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="comp-descricao">Descrição</Label>
            <Textarea id="comp-descricao" rows={2} maxLength={500} value={form.descricao ?? ''}
              onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {adicional && (
              <div className="space-y-1.5">
                <Label htmlFor="comp-max">Quantidade máxima por pizza</Label>
                <Input id="comp-max" type="number" min={1} max={20} value={form.max_quantidade}
                  onChange={(e) => setForm({ ...form, max_quantidade: Math.min(20, Math.max(1, Math.floor(Number(e.target.value) || 1))) })} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="comp-ordem">Ordem</Label>
              <Input id="comp-ordem" type="number" value={form.ordem} onChange={(e) => setForm({ ...form, ordem: Math.floor(Number(e.target.value) || 0) })} />
            </div>
          </div>
          <Switch checked={form.ativo} onChange={(v) => setForm({ ...form, ativo: v })} label="Ativo" />
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Preço por tamanho *</h3>
            <GradePrecos tamanhos={tamanhos} precos={form.precos} onChange={(precos) => setForm({ ...form, precos })} podeGratis />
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
