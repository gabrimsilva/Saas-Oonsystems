/**
 * Financeiro › Fornecedores: cadastro básico ligado às contas a pagar.
 * Mostra, por fornecedor, o que está em aberto, vencido e o que foi pago nos
 * últimos 12 meses. Quem tem contas não é excluído: é inativado (some das
 * novas contas, mas o histórico fica).
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Pencil, Plus, Search, Trash2, Truck, WalletCards } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { confirmar } from '@/components/ui/confirmar'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { formatarMoeda, formatarTelefone } from '@/utils/formatacao'
import {
  diasParaVencer,
  financeiroService,
  formatarDocumento,
  ROTULO_CATEGORIA_PAGAR,
  somenteDigitos,
  type CategoriaPagar,
  type ContaPagar,
  type DadosFornecedor,
  type Fornecedor,
} from '../financeiroService'
import { AbasFinanceiro, Campo, classeSelect, Pilulas } from '../componentes'

type Filtro = 'ativos' | 'inativos' | 'todos'

interface Totais { emAberto: number; vencido: number; pago12m: number; contas: number }

/** Dígitos verificadores de CPF/CNPJ (aceita vazio) */
export function documentoValido(doc: string): boolean {
  const d = somenteDigitos(doc)
  if (!d) return true
  if (/^(\d)\1+$/.test(d)) return false
  const calc = (base: string, pesos: number[]) => {
    const s = base.split('').reduce((t, n, i) => t + Number(n) * pesos[i], 0) % 11
    return s < 2 ? 0 : 11 - s
  }
  if (d.length === 11) {
    const p1 = [10, 9, 8, 7, 6, 5, 4, 3, 2]
    const d1 = ((d.slice(0, 9).split('').reduce((t, n, i) => t + Number(n) * p1[i], 0) * 10) % 11) % 10
    const p2 = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]
    const d2 = ((d.slice(0, 10).split('').reduce((t, n, i) => t + Number(n) * p2[i], 0) * 10) % 11) % 10
    return d1 === Number(d[9]) && d2 === Number(d[10])
  }
  if (d.length === 14) {
    const d1 = calc(d.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
    const d2 = calc(d.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
    return d1 === Number(d[12]) && d2 === Number(d[13])
  }
  return false
}

export function totaisPorFornecedor(contas: ContaPagar[], hoje = new Date()): Map<string, Totais> {
  const r = new Map<string, Totais>()
  for (const c of contas) {
    if (!c.fornecedor_id) continue
    const t = r.get(c.fornecedor_id) ?? { emAberto: 0, vencido: 0, pago12m: 0, contas: 0 }
    t.contas++
    if (c.pago_em) t.pago12m += c.valor_pago ?? c.valor
    else {
      t.emAberto += c.valor
      if (diasParaVencer(c.vencimento, hoje) < 0) t.vencido += c.valor
    }
    r.set(c.fornecedor_id, t)
  }
  return r
}

export default function FornecedoresPage() {
  const navigate = useNavigate()
  const { estabelecimentoAtual } = useEstabelecimento()
  const [fornecedores, setFornecedores] = useState<Fornecedor[] | null>(null)
  const [contas, setContas] = useState<ContaPagar[]>([])
  const [filtro, setFiltro] = useState<Filtro>('ativos')
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<Fornecedor | 'novo' | null>(null)

  const carregar = useCallback(async () => {
    try {
      const [f, c] = await Promise.all([financeiroService.listarFornecedores(), financeiroService.listarContasPagar()])
      setFornecedores(f)
      setContas(c)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar os fornecedores', { id: 'fornecedores' })
      setFornecedores([])
    }
  }, [])

  useEffect(() => {
    setFornecedores(null)
    void carregar()
  }, [carregar, estabelecimentoAtual?.id])

  const totais = useMemo(() => totaisPorFornecedor(contas), [contas])
  const contagem = useMemo(() => ({
    ativos: (fornecedores ?? []).filter((f) => f.ativo).length,
    inativos: (fornecedores ?? []).filter((f) => !f.ativo).length,
    todos: (fornecedores ?? []).length,
  }), [fornecedores])

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    const digitos = somenteDigitos(busca)
    return (fornecedores ?? [])
      .filter((f) => filtro === 'todos' || (filtro === 'ativos' ? f.ativo : !f.ativo))
      .filter((f) => !termo
        || [f.nome, f.contato, f.email].some((t) => t?.toLowerCase().includes(termo))
        || (digitos.length >= 3 && [f.documento, f.telefone].some((t) => somenteDigitos(t).includes(digitos))))
  }, [fornecedores, filtro, busca])

  const excluir = async (f: Fornecedor) => {
    const t = totais.get(f.id)
    if (t?.contas) {
      const ok = await confirmar({
        titulo: `Inativar ${f.nome}?`,
        descricao: 'Este fornecedor tem contas lançadas, por isso não pode ser excluído. Inativo, ele não aparece nas novas contas, mas o histórico continua.',
        confirmar: 'Inativar',
      })
      if (!ok) return
      try {
        await financeiroService.salvarFornecedor({ ...f, ativo: false }, f.id)
        toast.success('Fornecedor inativado')
        void carregar()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Erro ao inativar')
      }
      return
    }
    const ok = await confirmar({ titulo: `Excluir ${f.nome}?`, descricao: 'Esta ação não pode ser desfeita.', confirmar: 'Excluir', perigo: true })
    if (!ok) return
    try {
      await financeiroService.excluirFornecedor(f.id)
      toast.success('Fornecedor excluído')
      void carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao excluir')
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <AbasFinanceiro atual="fornecedores" />
      <CabecalhoPagina
        titulo="Fornecedores"
        descricao="Quem fornece para a loja. Cada fornecedor pode ser escolhido ao lançar uma conta a pagar."
        icone={Truck}
        acoes={<Button onClick={() => setEditando('novo')}><Plus /> Novo fornecedor</Button>}
      />

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <div className="relative min-w-[220px] max-w-sm flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" aria-hidden="true" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome, CNPJ, contato ou telefone..." className="pl-9" aria-label="Buscar fornecedores" />
          </div>
          <Pilulas
            rotulo="Filtrar fornecedores"
            valor={filtro}
            onChange={setFiltro}
            opcoes={[
              { id: 'ativos', rotulo: 'Ativos', qtd: contagem.ativos },
              { id: 'inativos', rotulo: 'Inativos', qtd: contagem.inativos },
              { id: 'todos', rotulo: 'Todos', qtd: contagem.todos },
            ]}
          />
        </div>

        {!fornecedores ? (
          <TabelaCarregando />
        ) : visiveis.length === 0 ? (
          <EstadoVazio
            icone={Truck}
            titulo={fornecedores.length === 0 ? 'Nenhum fornecedor cadastrado' : 'Nenhum fornecedor neste filtro'}
            descricao={fornecedores.length === 0 ? 'Cadastre seus fornecedores para vincular as contas a pagar e acompanhar quanto deve a cada um.' : undefined}
            acao={fornecedores.length === 0 ? <Button onClick={() => setEditando('novo')}><Plus /> Novo fornecedor</Button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Fornecedor</th>
                  <th className="px-4 py-3 text-left font-semibold">Contato</th>
                  <th className="px-4 py-3 text-right font-semibold">Em aberto</th>
                  <th className="px-4 py-3 text-right font-semibold">Pago (12 meses)</th>
                  <th className="px-4 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visiveis.map((f) => {
                  const t = totais.get(f.id)
                  return (
                    <tr key={f.id} className={f.ativo ? undefined : 'opacity-60'}>
                      <td className="min-w-[200px] px-4 py-3">
                        <span className="inline-flex items-center gap-2 font-medium text-foreground">
                          {f.nome}
                          {!f.ativo && <Badge variant="secondary">Inativo</Badge>}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {[f.documento && formatarDocumento(f.documento), f.categoria_padrao && ROTULO_CATEGORIA_PAGAR[f.categoria_padrao],
                            f.prazo_pagamento_dias !== null && `prazo ${f.prazo_pagamento_dias} dias`].filter(Boolean).join(' · ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-foreground/80">
                        {f.contato ?? '—'}
                        <span className="block text-xs text-muted-foreground">
                          {[f.telefone && formatarTelefone(f.telefone), f.email].filter(Boolean).join(' · ')}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        {formatarMoeda(t?.emAberto ?? 0)}
                        {!!t?.vencido && <span className="block text-xs font-medium text-destructive">{formatarMoeda(t.vencido)} vencido</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatarMoeda(t?.pago12m ?? 0)}</td>
                      <td className="px-2 py-2">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => navigate(`/sistema/contas-pagar?fornecedor=${f.id}`)} title="Ver as contas deste fornecedor">
                            <WalletCards /> Contas
                          </Button>
                          <Button size="sm" variant="ghost" className="size-8 p-0" title="Editar" aria-label={`Editar ${f.nome}`} onClick={() => setEditando(f)}>
                            <Pencil className="size-4" />
                          </Button>
                          {f.ativo && (
                            <Button size="sm" variant="ghost" className="size-8 p-0 text-destructive" title={t?.contas ? 'Inativar' : 'Excluir'} aria-label={`Excluir ${f.nome}`} onClick={() => void excluir(f)}>
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editando && <ModalFornecedor fornecedor={editando === 'novo' ? null : editando} onFechar={() => setEditando(null)} onSalvo={() => void carregar()} />}
    </div>
  )
}

function ModalFornecedor({ fornecedor, onFechar, onSalvo }: { fornecedor: Fornecedor | null; onFechar: () => void; onSalvo: () => void }) {
  const [dados, setDados] = useState<DadosFornecedor>(() => ({
    nome: fornecedor?.nome ?? '',
    documento: fornecedor?.documento ?? '',
    contato: fornecedor?.contato ?? '',
    telefone: fornecedor?.telefone ?? '',
    email: fornecedor?.email ?? '',
    categoria_padrao: fornecedor?.categoria_padrao ?? 'mercadorias',
    prazo_pagamento_dias: fornecedor?.prazo_pagamento_dias ?? null,
    observacoes: fornecedor?.observacoes ?? '',
    ativo: fornecedor?.ativo ?? true,
  }))
  const [salvando, setSalvando] = useState(false)
  const muda = <K extends keyof DadosFornecedor>(k: K, v: DadosFornecedor[K]) => setDados((d) => ({ ...d, [k]: v }))
  const docInvalido = !!dados.documento && !documentoValido(dados.documento)

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!dados.nome.trim()) return void toast.error('Informe o nome do fornecedor')
    if (docInvalido) return void toast.error('CPF/CNPJ inválido')
    if (dados.email && !/^\S+@\S+\.\S+$/.test(dados.email.trim())) return void toast.error('E-mail inválido')
    setSalvando(true)
    try {
      await financeiroService.salvarFornecedor({ ...dados, telefone: somenteDigitos(dados.telefone) || null }, fornecedor?.id)
      toast.success(fornecedor ? 'Fornecedor atualizado' : 'Fornecedor cadastrado')
      onSalvo()
      onFechar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao salvar')
    } finally {
      setSalvando(false)
    }
  }

  const docMascara = (v: string) => {
    const d = somenteDigitos(v).slice(0, 14)
    return d.length === 11 || d.length === 14 ? formatarDocumento(d) : d
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{fornecedor ? 'Editar fornecedor' : 'Novo fornecedor'}</DialogTitle>
          <DialogDescription>Categoria e prazo são sugeridos ao lançar uma conta deste fornecedor.</DialogDescription>
        </DialogHeader>
        <form id="form-fornecedor" onSubmit={salvar} className="space-y-4">
          <Campo rotulo="Nome ou razão social" id="fo-nome">
            <Input id="fo-nome" value={dados.nome} maxLength={120} autoFocus onChange={(e) => muda('nome', e.target.value)} />
          </Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="CPF ou CNPJ (opcional)" id="fo-doc">
              <Input id="fo-doc" value={docMascara(dados.documento ?? '')} inputMode="numeric" aria-invalid={docInvalido}
                onChange={(e) => muda('documento', somenteDigitos(e.target.value).slice(0, 14))} />
              {docInvalido && <p className="text-xs text-destructive">CPF/CNPJ inválido</p>}
            </Campo>
            <Campo rotulo="Pessoa de contato (opcional)" id="fo-contato">
              <Input id="fo-contato" value={dados.contato ?? ''} maxLength={120} onChange={(e) => muda('contato', e.target.value)} />
            </Campo>
            <Campo rotulo="Telefone / WhatsApp (opcional)" id="fo-tel">
              <Input id="fo-tel" value={formatarTelefone(dados.telefone ?? '')} inputMode="tel" maxLength={16}
                onChange={(e) => muda('telefone', somenteDigitos(e.target.value).slice(0, 11))} />
            </Campo>
            <Campo rotulo="E-mail (opcional)" id="fo-email">
              <Input id="fo-email" type="email" value={dados.email ?? ''} maxLength={160} onChange={(e) => muda('email', e.target.value)} />
            </Campo>
            <Campo rotulo="Categoria das contas" id="fo-cat">
              <select id="fo-cat" className={classeSelect} value={dados.categoria_padrao ?? ''} onChange={(e) => muda('categoria_padrao', (e.target.value || null) as CategoriaPagar | null)}>
                {Object.entries(ROTULO_CATEGORIA_PAGAR).map(([id, r]) => <option key={id} value={id}>{r}</option>)}
              </select>
            </Campo>
            <Campo rotulo="Prazo de pagamento em dias (opcional)" id="fo-prazo">
              <Input id="fo-prazo" type="number" min={0} max={365} value={dados.prazo_pagamento_dias ?? ''}
                onChange={(e) => muda('prazo_pagamento_dias', e.target.value === '' ? null : Math.max(0, Math.min(365, Number(e.target.value) || 0)))} />
            </Campo>
          </div>
          <Campo rotulo="Observações (opcional)" id="fo-obs">
            <Input id="fo-obs" value={dados.observacoes ?? ''} maxLength={500} onChange={(e) => muda('observacoes', e.target.value)} />
          </Campo>
          {fornecedor && (
            <Switch id="fo-ativo" checked={dados.ativo} onChange={(v) => muda('ativo', v)} label="Fornecedor ativo" description="Inativo não aparece ao lançar novas contas." />
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button type="submit" form="form-fornecedor" loading={salvando}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
