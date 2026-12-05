/**
 * Financeiro › Contas a pagar: despesas da loja, ligadas aos fornecedores.
 * Contas mensais e anuais geram a próxima ao serem pagas. Vencidas e as que
 * vencem em até 7 dias ganham um aviso discreto (aqui, na aba e no menu).
 * O que é pago entra no "Lucro real" das Métricas.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertOctagon, CalendarClock, CheckCircle2, Pencil, Plus, Repeat, Search, Trash2, Undo2, Wallet, WalletCards } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Alerta, CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { CartaoIndicador } from '@/components/ui/indicador'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { InputMoeda } from '@/components/ui/input-moeda'
import { confirmar } from '@/components/ui/confirmar'
import { avisoComDesfazer } from '@/components/ui/desfazer'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { formatarMoeda } from '@/utils/formatacao'
import {
  DIAS_PROXIMO,
  financeiroService,
  formatarData,
  hojeIso,
  lancamentoPagar,
  resumoLancamentos,
  ROTULO_CATEGORIA_PAGAR,
  ROTULO_FORMA,
  ROTULO_RECORRENCIA,
  situacao,
  type CategoriaPagar,
  type ContaPagar,
  type DadosContaPagar,
  type Fornecedor,
  type Recorrencia,
} from '../financeiroService'
import { AbasFinanceiro, Campo, classeSelect, ModalQuitar, Pilulas, TagVencimento } from '../componentes'
import { recarregarAlertaContasPagar } from '../useAlertaContasPagar'

type Filtro = 'abertas' | 'vencidas' | 'proximas' | 'pagas' | 'todas'

function passa(c: ContaPagar, f: Filtro) {
  const s = situacao(c.vencimento, c.pago_em)
  if (f === 'todas') return true
  if (f === 'pagas') return s === 'quitada'
  if (f === 'vencidas') return s === 'vencida'
  if (f === 'proximas') return s === 'hoje' || s === 'proxima'
  return s !== 'quitada'
}

export default function ContasPagarPage() {
  const { estabelecimentoAtual } = useEstabelecimento()
  const [contas, setContas] = useState<ContaPagar[] | null>(null)
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([])
  const [filtro, setFiltro] = useState<Filtro>('abertas')
  const [filtroFornecedor, setFiltroFornecedor] = useState(() => new URLSearchParams(window.location.search).get('fornecedor') ?? '')
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<ContaPagar | 'nova' | null>(null)
  const [pagando, setPagando] = useState<ContaPagar | null>(null)

  const carregar = useCallback(async () => {
    void recarregarAlertaContasPagar()
    try {
      const [c, f] = await Promise.all([financeiroService.listarContasPagar(), financeiroService.listarFornecedores()])
      setContas(c)
      setFornecedores(f)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar as contas', { id: 'contas-pagar' })
      setContas([])
    }
  }, [])

  useEffect(() => {
    setContas(null)
    void carregar()
  }, [carregar, estabelecimentoAtual?.id])

  const nomeFornecedor = useMemo(() => new Map(fornecedores.map((f) => [f.id, f.nome])), [fornecedores])
  const resumo = useMemo(() => resumoLancamentos((contas ?? []).map(lancamentoPagar), hojeIso().slice(0, 7)), [contas])
  const custoFixo = useMemo(
    () => (contas ?? []).filter((c) => !c.pago_em && c.recorrencia !== 'unica').reduce((t, c) => t + (c.recorrencia === 'anual' ? c.valor / 12 : c.valor), 0),
    [contas],
  )

  const doFornecedor = useMemo(
    () => (contas ?? []).filter((c) => !filtroFornecedor || c.fornecedor_id === filtroFornecedor),
    [contas, filtroFornecedor],
  )

  const contagem = useMemo(() => {
    const r: Record<Filtro, number> = { abertas: 0, vencidas: 0, proximas: 0, pagas: 0, todas: 0 }
    for (const c of doFornecedor) for (const f of Object.keys(r) as Filtro[]) if (passa(c, f)) r[f]++
    return r
  }, [doFornecedor])

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return doFornecedor
      .filter((c) => passa(c, filtro))
      .filter((c) => !termo || [c.descricao, c.documento_numero, nomeFornecedor.get(c.fornecedor_id ?? ''), ROTULO_CATEGORIA_PAGAR[c.categoria]]
        .some((t) => t?.toLowerCase().includes(termo)))
      .sort((a, b) => (filtro === 'pagas' ? (b.pago_em ?? '').localeCompare(a.pago_em ?? '') : a.vencimento.localeCompare(b.vencimento)))
  }, [doFornecedor, filtro, busca, nomeFornecedor])

  const excluir = async (c: ContaPagar) => {
    const ok = await confirmar({
      titulo: `Excluir "${c.descricao}"?`,
      descricao: c.recorrencia !== 'unica' ? 'É a próxima conta desta recorrência: excluindo, a recorrência termina aqui.' : 'Esta ação não pode ser desfeita.',
      confirmar: 'Excluir',
      perigo: true,
    })
    if (!ok) return
    try {
      await financeiroService.excluirContaPagar(c.id)
      toast.success('Conta excluída')
      void carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao excluir')
    }
  }

  const desfazer = async (c: ContaPagar) => {
    const ok = await confirmar({
      titulo: `Desfazer o pagamento de "${c.descricao}"?`,
      descricao: c.recorrencia !== 'unica'
        ? 'A conta volta a ficar em aberto e a próxima da recorrência, ainda não paga, é removida.'
        : 'A conta volta a ficar em aberto.',
      confirmar: 'Desfazer',
    })
    if (!ok) return
    try {
      await financeiroService.desfazerPagamento(c.id)
      toast.success('Pagamento desfeito')
      void carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao desfazer')
    }
  }

  const pagar = async (c: ContaPagar, data: string, valor: number, forma: Parameters<typeof financeiroService.pagarConta>[3]) => {
    try {
      const proxima = await financeiroService.pagarConta(c.id, data, valor, forma)
      setPagando(null)
      avisoComDesfazer(proxima ? `"${c.descricao}" paga. A próxima já foi criada.` : `"${c.descricao}" paga.`, async () => {
        try {
          await financeiroService.desfazerPagamento(c.id)
          toast.success('Pagamento desfeito')
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Erro ao desfazer')
        }
        void carregar()
      }, 10000)
      void carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao registrar o pagamento')
    }
  }

  const atencao = resumo.vencidas.qtd + resumo.proximas.qtd

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <AbasFinanceiro atual="contas-pagar" />
      <CabecalhoPagina
        titulo="Contas a pagar"
        descricao="Despesas da loja. Contas mensais e anuais criam a próxima automaticamente quando são pagas."
        icone={WalletCards}
        acoes={<Button onClick={() => setEditando('nova')}><Plus /> Nova conta</Button>}
      />

      {atencao > 0 && (
        <Alerta
          tipo="atencao"
          acao={filtro !== 'proximas' && resumo.proximas.qtd > 0
            ? <Button size="sm" variant="outline" onClick={() => setFiltro('proximas')}>Ver próximas</Button>
            : undefined}
        >
          {[
            resumo.vencidas.qtd > 0 && `${resumo.vencidas.qtd} vencida(s) (${formatarMoeda(resumo.vencidas.valor)})`,
            resumo.proximas.qtd > 0 && `${resumo.proximas.qtd} vencendo em até ${DIAS_PROXIMO} dias (${formatarMoeda(resumo.proximas.valor)})`,
          ].filter(Boolean).join(' · ')}
        </Alerta>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <CartaoIndicador titulo="Vencidas" valor={formatarMoeda(resumo.vencidas.valor)} descricao={`${resumo.vencidas.qtd} conta(s)`}
          icone={AlertOctagon} tom={resumo.vencidas.qtd ? 'perigo' : 'neutro'} colorirValor={resumo.vencidas.qtd > 0} />
        <CartaoIndicador titulo="A pagar em 30 dias" valor={formatarMoeda(resumo.em30.valor)} descricao={`${resumo.em30.qtd} conta(s)`}
          icone={CalendarClock} tom="atencao" />
        <CartaoIndicador titulo="Pago no mês" valor={formatarMoeda(resumo.quitadoNoMes.valor)} descricao={`${resumo.quitadoNoMes.qtd} conta(s)`}
          icone={Wallet} tom="primario" />
        <CartaoIndicador titulo="Custo fixo mensal" valor={formatarMoeda(custoFixo)} descricao="contas recorrentes (anuais ÷ 12)" icone={Repeat} />
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <div className="relative min-w-[220px] max-w-sm flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" aria-hidden="true" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar conta, documento ou fornecedor..." className="pl-9" aria-label="Buscar contas" />
          </div>
          {fornecedores.length > 0 && (
            <select className={`${classeSelect} w-auto max-w-[220px]`} value={filtroFornecedor} onChange={(e) => setFiltroFornecedor(e.target.value)} aria-label="Filtrar por fornecedor">
              <option value="">Todos os fornecedores</option>
              {fornecedores.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
          )}
          <Pilulas
            rotulo="Filtrar contas"
            valor={filtro}
            onChange={setFiltro}
            opcoes={[
              { id: 'abertas', rotulo: 'A pagar', qtd: contagem.abertas },
              { id: 'vencidas', rotulo: 'Vencidas', qtd: contagem.vencidas },
              { id: 'proximas', rotulo: `Próximos ${DIAS_PROXIMO} dias`, qtd: contagem.proximas },
              { id: 'pagas', rotulo: 'Pagas', qtd: contagem.pagas },
              { id: 'todas', rotulo: 'Todas', qtd: contagem.todas },
            ]}
          />
        </div>

        {!contas ? (
          <TabelaCarregando />
        ) : visiveis.length === 0 ? (
          <EstadoVazio
            icone={WalletCards}
            titulo={contas.length === 0 ? 'Nenhuma conta cadastrada' : 'Nenhuma conta neste filtro'}
            descricao={contas.length === 0 ? 'Cadastre as despesas da loja (fornecedores, aluguel, luz...) para acompanhar o lucro real nas Métricas.' : undefined}
            acao={contas.length === 0 ? <Button onClick={() => setEditando('nova')}><Plus /> Nova conta</Button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Conta</th>
                  <th className="px-4 py-3 text-left font-semibold">Fornecedor</th>
                  <th className="px-4 py-3 text-left font-semibold">Vencimento</th>
                  <th className="px-4 py-3 text-right font-semibold">Valor</th>
                  <th className="px-4 py-3 text-left font-semibold">Recorrência</th>
                  <th className="px-4 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visiveis.map((c) => (
                  <tr key={c.id}>
                    <td className="min-w-[180px] px-4 py-3">
                      <span className="font-medium text-foreground">{c.descricao}</span>
                      <span className="block text-xs text-muted-foreground">
                        {[ROTULO_CATEGORIA_PAGAR[c.categoria], c.documento_numero && `doc. ${c.documento_numero}`, c.observacao].filter(Boolean).join(' · ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-foreground/80">{c.fornecedor_id ? nomeFornecedor.get(c.fornecedor_id) ?? '—' : '—'}</td>
                    <td className="px-4 py-3"><TagVencimento vencimento={c.vencimento} quitadaEm={c.pago_em} rotuloQuitada="Paga" /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatarMoeda(c.pago_em ? c.valor_pago ?? c.valor : c.valor)}
                      {c.pago_em && c.forma && <span className="block text-xs text-muted-foreground">{ROTULO_FORMA[c.forma]}</span>}
                    </td>
                    <td className="px-4 py-3 text-foreground/80">{ROTULO_RECORRENCIA[c.recorrencia]}</td>
                    <td className="px-2 py-2">
                      <div className="flex items-center justify-end gap-1">
                        {c.pago_em ? (
                          <Button size="sm" variant="outline" onClick={() => void desfazer(c)} aria-label={`Desfazer pagamento de ${c.descricao}`}>
                            <Undo2 /> Desfazer
                          </Button>
                        ) : (
                          <>
                            <Button size="sm" variant="ghost" className="size-8 p-0" title="Editar" aria-label={`Editar ${c.descricao}`} onClick={() => setEditando(c)}>
                              <Pencil className="size-4" />
                            </Button>
                            <Button size="sm" variant="ghost" className="size-8 p-0 text-destructive" title="Excluir" aria-label={`Excluir ${c.descricao}`} onClick={() => void excluir(c)}>
                              <Trash2 className="size-4" />
                            </Button>
                            <Button size="sm" onClick={() => setPagando(c)}><CheckCircle2 /> Pagar</Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editando && (
        <ModalContaPagar
          conta={editando === 'nova' ? null : editando}
          fornecedores={fornecedores}
          onFechar={() => setEditando(null)}
          onSalvo={() => void carregar()}
        />
      )}
      {pagando && (
        <ModalQuitar
          aberto
          verbo="pagamento"
          titulo={`Pagar "${pagando.descricao}"`}
          descricao={`Vencimento ${formatarData(pagando.vencimento)} · ${formatarMoeda(pagando.valor)}${pagando.recorrencia !== 'unica' ? ` · a próxima (${ROTULO_RECORRENCIA[pagando.recorrencia].toLowerCase()}) será criada` : ''}`}
          valorSugerido={pagando.valor}
          vencimento={pagando.vencimento}
          onFechar={() => setPagando(null)}
          onConfirmar={(d, v, f) => pagar(pagando, d, v, f)}
        />
      )}
    </div>
  )
}

function ModalContaPagar({ conta, fornecedores, onFechar, onSalvo }: {
  conta: ContaPagar | null
  fornecedores: Fornecedor[]
  onFechar: () => void
  onSalvo: () => void
}) {
  const [dados, setDados] = useState<DadosContaPagar>(() => ({
    fornecedor_id: conta?.fornecedor_id ?? null,
    descricao: conta?.descricao ?? '',
    categoria: conta?.categoria ?? 'mercadorias',
    documento_numero: conta?.documento_numero ?? '',
    valor: conta?.valor ?? 0,
    vencimento: conta?.vencimento ?? hojeIso(),
    recorrencia: conta?.recorrencia ?? 'unica',
    observacao: conta?.observacao ?? '',
  }))
  const [salvando, setSalvando] = useState(false)
  const muda = <K extends keyof DadosContaPagar>(k: K, v: DadosContaPagar[K]) => setDados((d) => ({ ...d, [k]: v }))
  const ativos = fornecedores.filter((f) => f.ativo || f.id === dados.fornecedor_id)

  // Ao escolher o fornecedor numa conta nova: categoria e vencimento sugeridos pelo cadastro
  const escolherFornecedor = (id: string) => {
    const f = fornecedores.find((x) => x.id === id)
    setDados((d) => {
      const novo = { ...d, fornecedor_id: id || null }
      if (!conta && f) {
        if (f.categoria_padrao) novo.categoria = f.categoria_padrao
        if (f.prazo_pagamento_dias !== null && f.prazo_pagamento_dias !== undefined) {
          const v = new Date()
          v.setDate(v.getDate() + f.prazo_pagamento_dias)
          novo.vencimento = hojeIso(v)
        }
        if (!d.descricao.trim()) novo.descricao = f.nome
      }
      return novo
    })
  }

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!dados.descricao.trim()) return void toast.error('Informe a descrição')
    if (!(dados.valor > 0)) return void toast.error('Informe o valor')
    if (!dados.vencimento) return void toast.error('Informe o vencimento')
    setSalvando(true)
    try {
      await financeiroService.salvarContaPagar(dados, conta?.id)
      toast.success(conta ? 'Conta atualizada' : 'Conta cadastrada')
      onSalvo()
      onFechar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao salvar')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{conta ? 'Editar conta' : 'Nova conta a pagar'}</DialogTitle>
          <DialogDescription>Contas mensais e anuais criam a próxima automaticamente quando são pagas.</DialogDescription>
        </DialogHeader>
        <form id="form-conta-pagar" onSubmit={salvar} className="space-y-4">
          <Campo rotulo="Fornecedor (opcional)" id="cp-fornecedor">
            <select id="cp-fornecedor" className={classeSelect} value={dados.fornecedor_id ?? ''} onChange={(e) => escolherFornecedor(e.target.value)}>
              <option value="">Sem fornecedor</option>
              {ativos.map((f) => <option key={f.id} value={f.id}>{f.nome}{f.ativo ? '' : ' (inativo)'}</option>)}
            </select>
            {fornecedores.length === 0 && <p className="text-xs text-muted-foreground">Cadastre fornecedores na aba Fornecedores para vinculá-los às contas.</p>}
          </Campo>
          <Campo rotulo="Descrição" id="cp-descricao">
            <Input id="cp-descricao" value={dados.descricao} maxLength={120} autoFocus placeholder="Ex.: Compra de bebidas" onChange={(e) => muda('descricao', e.target.value)} />
          </Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Categoria" id="cp-categoria">
              <select id="cp-categoria" className={classeSelect} value={dados.categoria} onChange={(e) => muda('categoria', e.target.value as CategoriaPagar)}>
                {Object.entries(ROTULO_CATEGORIA_PAGAR).map(([id, r]) => <option key={id} value={id}>{r}</option>)}
              </select>
            </Campo>
            <Campo rotulo="Nº do documento (opcional)" id="cp-doc">
              <Input id="cp-doc" value={dados.documento_numero ?? ''} maxLength={60} placeholder="Nota, boleto..." onChange={(e) => muda('documento_numero', e.target.value)} />
            </Campo>
            <Campo rotulo="Valor" id="cp-valor">
              <InputMoeda id="cp-valor" value={dados.valor} onChange={(v) => muda('valor', v)} />
            </Campo>
            <Campo rotulo="Vencimento" id="cp-venc">
              <Input id="cp-venc" type="date" value={dados.vencimento} onChange={(e) => muda('vencimento', e.target.value)} />
            </Campo>
            <Campo rotulo="Recorrência" id="cp-rec">
              <select id="cp-rec" className={classeSelect} value={dados.recorrencia} onChange={(e) => muda('recorrencia', e.target.value as Recorrencia)}>
                {Object.entries(ROTULO_RECORRENCIA).map(([id, r]) => <option key={id} value={id}>{r}</option>)}
              </select>
            </Campo>
          </div>
          <Campo rotulo="Observação (opcional)" id="cp-obs">
            <Input id="cp-obs" value={dados.observacao ?? ''} maxLength={300} onChange={(e) => muda('observacao', e.target.value)} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button type="submit" form="form-conta-pagar" loading={salvando}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
