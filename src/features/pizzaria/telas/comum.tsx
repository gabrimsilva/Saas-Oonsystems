/**
 * Peças compartilhadas pelas telas de cadastro da Pizzaria.
 */

import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Copy, Pencil, Power, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InputMoeda } from '@/components/ui/input-moeda'
import { Input } from '@/components/ui/input'
import { confirmar } from '@/components/ui/confirmar'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { aplicarMascaraMoeda, formatarMoeda, numeroParaTextoMoeda } from '@/utils/formatacao'
import { cn } from '@/lib/utils'
import type { PizzaTamanho, PrecoPorTamanho } from '../pizzariaService'

/** Carrega uma lista da loja selecionada e recarrega ao trocar de loja */
export function useListaDaLoja<T>(carregar: () => Promise<T>, inicial: T) {
  const { estabelecimentoAtual } = useEstabelecimento()
  const [dados, setDados] = useState<T>(inicial)
  const [carregando, setCarregando] = useState(true)
  const estab = estabelecimentoAtual?.id

  const recarregar = useCallback(async () => {
    if (!estab) return
    try {
      setDados(await carregar())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar', { id: 'pizzaria-carregar' })
    } finally {
      setCarregando(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estab])

  useEffect(() => {
    setCarregando(true)
    recarregar()
  }, [recarregar])

  return { dados, carregando, recarregar }
}

/** Executa uma gravação com aviso de sucesso/erro; devolve true se deu certo */
export async function gravar(acao: () => Promise<unknown>, sucesso: string): Promise<boolean> {
  try {
    await acao()
    toast.success(sucesso)
    return true
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Erro ao salvar')
    return false
  }
}

export async function excluirComConfirmacao(nome: string, detalhe: string, acao: () => Promise<void>, depois: () => void) {
  const ok = await confirmar({ titulo: `Excluir "${nome}"?`, descricao: detalhe, perigo: true, confirmar: 'Excluir' })
  if (ok && (await gravar(acao, `"${nome}" excluído`))) depois()
}

export function SeloAtivo({ ativo }: { ativo: boolean }) {
  return (
    <span className={cn('rounded-full px-2 py-0.5 text-xs', ativo ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground')}>
      {ativo ? 'Ativo' : 'Inativo'}
    </span>
  )
}

export function AcoesLinha({
  ativo,
  onEditar,
  onAlternar,
  onExcluir,
  nome,
}: {
  ativo: boolean
  onEditar: () => void
  onAlternar: () => void
  onExcluir: () => void
  nome: string
}) {
  return (
    <div className="flex items-center justify-end gap-1">
      <button type="button" onClick={onEditar} className="rounded p-2 hover:bg-accent" title={`Editar ${nome}`} aria-label={`Editar ${nome}`}>
        <Pencil className="size-4 text-muted-foreground" />
      </button>
      <button
        type="button"
        onClick={onAlternar}
        className="rounded p-2 hover:bg-accent"
        title={ativo ? `Desativar ${nome}` : `Ativar ${nome}`}
        aria-label={ativo ? `Desativar ${nome}` : `Ativar ${nome}`}
      >
        <Power className={cn('size-4', ativo ? 'text-success' : 'text-muted-foreground/70')} />
      </button>
      <button type="button" onClick={onExcluir} className="rounded p-2 hover:bg-destructive/5" title={`Excluir ${nome}`} aria-label={`Excluir ${nome}`}>
        <Trash2 className="size-4 text-destructive" />
      </button>
    </div>
  )
}

/** Tabela no padrão do sistema (rola de lado no celular) */
export function TabelaCadastro({ colunas, children }: { colunas: Array<{ titulo: string; direita?: boolean; classe?: string }>; children: React.ReactNode }) {
  return (
    <div className="tabela-responsiva overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            {colunas.map((c) => (
              <th key={c.titulo} className={cn('px-4 py-3', c.direita ? 'text-right' : 'text-left', c.classe)}>{c.titulo}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export const classeLinha = 'border-t border-border transition-colors hover:bg-muted/40'
export const classeCelula = 'px-4 py-3'

/** Campo de custo: vazio = não informado (fica fora do lucro) */
export function InputCustoOpcional({ valor, onChange, rotulo }: { valor: number | null; onChange: (v: number | null) => void; rotulo: string }) {
  const [texto, setTexto] = useState(valor === null ? '' : numeroParaTextoMoeda(valor))
  useEffect(() => {
    setTexto(valor === null ? '' : numeroParaTextoMoeda(valor))
  }, [valor])
  return (
    <Input
      inputMode="numeric"
      aria-label={rotulo}
      placeholder="—"
      value={texto}
      onChange={(e) => {
        if (!e.target.value.replace(/\D/g, '')) {
          setTexto('')
          onChange(null)
          return
        }
        const { texto: t, numero } = aplicarMascaraMoeda(e.target.value)
        setTexto(t)
        onChange(numero)
      }}
    />
  )
}

/**
 * Preço, custo e disponibilidade em cada tamanho. Tamanho sem linha = não
 * disponível. "Mesmo preço em todos" copia a primeira linha marcada.
 */
export function GradePrecos({
  tamanhos,
  precos,
  onChange,
  podeGratis = false,
}: {
  tamanhos: PizzaTamanho[]
  precos: PrecoPorTamanho[]
  onChange: (p: PrecoPorTamanho[]) => void
  /** Bordas e adicionais podem custar R$ 0,00 */
  podeGratis?: boolean
}) {
  const doTamanho = (id: string) => precos.find((p) => p.tamanho_id === id)
  const atualizar = (id: string, mudanca: Partial<PrecoPorTamanho>) => {
    const atual = doTamanho(id) ?? { tamanho_id: id, preco: 0, custo: null, disponivel: true }
    const novo = { ...atual, ...mudanca }
    onChange([...precos.filter((p) => p.tamanho_id !== id), novo])
  }
  const marcar = (id: string, sim: boolean) => {
    if (sim) atualizar(id, { disponivel: true })
    else onChange(precos.filter((p) => p.tamanho_id !== id))
  }
  const copiarPrimeiro = () => {
    const primeiro = tamanhos.map((t) => doTamanho(t.id)).find(Boolean)
    if (!primeiro) return toast.error('Preencha o preço de um tamanho primeiro')
    onChange(tamanhos.map((t) => ({ ...primeiro, tamanho_id: t.id, disponivel: true })))
  }

  if (tamanhos.length === 0) {
    return <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">Cadastre os tamanhos primeiro (Pizzaria › Tamanhos).</p>
  }

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Tamanho</th>
              <th className="px-3 py-2 text-left font-medium">Preço</th>
              <th className="px-3 py-2 text-left font-medium">Custo <span className="font-normal">(opcional)</span></th>
            </tr>
          </thead>
          <tbody>
            {tamanhos.map((t) => {
              const p = doTamanho(t.id)
              return (
                <tr key={t.id} className="border-t border-border">
                  <td className="px-3 py-2">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" className="size-4 accent-primary" checked={!!p} onChange={(e) => marcar(t.id, e.target.checked)} />
                      <span className={cn(!p && 'text-muted-foreground')}>{t.nome}</span>
                      {!t.ativo && <span className="text-xs text-muted-foreground">(inativo)</span>}
                    </label>
                  </td>
                  <td className="px-3 py-2">
                    {p ? (
                      <InputMoeda value={p.preco} onChange={(v) => atualizar(t.id, { preco: v })} aria-invalid={!podeGratis && p.preco <= 0} />
                    ) : (
                      <span className="text-xs text-muted-foreground">Não disponível</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {p && <InputCustoOpcional valor={p.custo} onChange={(v) => atualizar(t.id, { custo: v })} rotulo={`Custo no tamanho ${t.nome}`} />}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {tamanhos.length > 1 && (
        <Button type="button" variant="ghost" size="sm" onClick={copiarPrimeiro}>
          <Copy /> Mesmo preço em todos os tamanhos
        </Button>
      )}
    </div>
  )
}

/** Resumo dos preços para a lista ("Broto R$ 30,00 · Grande R$ 50,00") */
export function resumoPrecos(tamanhos: PizzaTamanho[], precos: PrecoPorTamanho[]): string {
  const partes = tamanhos
    .map((t) => {
      const p = precos.find((x) => x.tamanho_id === t.id && x.disponivel)
      return p ? `${t.nome} ${formatarMoeda(p.preco)}` : null
    })
    .filter(Boolean)
  return partes.length ? partes.join(' · ') : 'Sem preço'
}

/** Confere a grade antes de salvar; devolve a mensagem de erro ou null */
export function validarGrade(precos: PrecoPorTamanho[], podeGratis: boolean): string | null {
  if (precos.length === 0) return 'Marque ao menos um tamanho com preço'
  if (!podeGratis && precos.some((p) => p.preco <= 0)) return 'Informe o preço em todos os tamanhos marcados'
  return null
}
