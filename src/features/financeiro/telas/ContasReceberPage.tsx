/**
 * Financeiro › Contas a receber (módulo à parte): valores lançados à mão
 * (clientes, convênios, aluguéis...) e as parcelas das vendas A Prazo do PDV,
 * numa lista só. Receber uma parcela de venda é o mesmo que marcá-la como
 * paga no Histórico de vendas (entra no faturamento das Métricas).
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertOctagon, CalendarClock, CheckCircle2, HandCoins, Pencil, Plus, Receipt, Search, Trash2, Undo2, Wallet } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { CartaoIndicador } from '@/components/ui/indicador'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { InputMoeda } from '@/components/ui/input-moeda'
import { confirmar } from '@/components/ui/confirmar'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { vendaService } from '@/services/vendaService'
import { formatarMoeda, formatarTelefone } from '@/utils/formatacao'
import {
  financeiroService,
  formatarData,
  hojeIso,
  lancamentoParcela,
  lancamentoReceber,
  resumoLancamentos,
  ROTULO_CATEGORIA_RECEBER,
  ROTULO_FORMA,
  ROTULO_RECORRENCIA,
  situacao,
  DIAS_PROXIMO,
  type CategoriaReceber,
  type ContaReceber,
  type DadosContaReceber,
  type ParcelaVenda,
  type Recorrencia,
} from '../financeiroService'
import { AbasFinanceiro, Campo, classeSelect, ModalQuitar, Pilulas, TagVencimento } from '../componentes'

type Filtro = 'abertas' | 'vencidas' | 'proximas' | 'recebidas' | 'todas'
type Origem = 'todas' | 'manuais' | 'vendas'

/** Linha da lista: conta lançada à mão ou parcela de venda A Prazo */
type Linha =
  | { tipo: 'manual'; id: string; vencimento: string; recebidoEm: string | null; valor: number; conta: ContaReceber }
  | { tipo: 'parcela'; id: string; vencimento: string; recebidoEm: string | null; valor: number; parcela: ParcelaVenda }

function passa(l: Linha, f: Filtro) {
  const s = situacao(l.vencimento, l.recebidoEm)
  if (f === 'todas') return true
  if (f === 'recebidas') return s === 'quitada'
  if (f === 'vencidas') return s === 'vencida'
  if (f === 'proximas') return s === 'hoje' || s === 'proxima'
  return s !== 'quitada'
}

export default function ContasReceberPage() {
  const { estabelecimentoAtual } = useEstabelecimento()
  const [contas, setContas] = useState<ContaReceber[] | null>(null)
  const [parcelas, setParcelas] = useState<ParcelaVenda[]>([])
  const [filtro, setFiltro] = useState<Filtro>('abertas')
  const [origem, setOrigem] = useState<Origem>('todas')
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<ContaReceber | 'nova' | null>(null)
  const [recebendo, setRecebendo] = useState<ContaReceber | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    try {
      const [c, p] = await Promise.all([
        financeiroService.listarContasReceber(),
        financeiroService.listarParcelasVendas().catch(() => [] as ParcelaVenda[]),
      ])
      setContas(c)
      setParcelas(p)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar as contas', { id: 'contas-receber' })
      setContas([])
    }
  }, [])

  useEffect(() => {
    setContas(null)
    void carregar()
  }, [carregar, estabelecimentoAtual?.id])

  const linhas = useMemo<Linha[]>(() => [
    ...(contas ?? []).map((c): Linha => ({ tipo: 'manual', id: c.id, vencimento: c.vencimento, recebidoEm: c.recebido_em, valor: c.valor, conta: c })),
    ...parcelas.map((p): Linha => {
      const l = lancamentoParcela(p)
      return { tipo: 'parcela', id: p.id, vencimento: p.data_vencimento, recebidoEm: l.quitadaEm, valor: p.valor, parcela: p }
    }),
  ], [contas, parcelas])

  const resumo = useMemo(
    () => resumoLancamentos([...(contas ?? []).map(lancamentoReceber), ...parcelas.map(lancamentoParcela)], hojeIso().slice(0, 7)),
    [contas, parcelas],
  )

  const daOrigem = useMemo(
    () => linhas.filter((l) => origem === 'todas' || (origem === 'manuais' ? l.tipo === 'manual' : l.tipo === 'parcela')),
    [linhas, origem],
  )

  const contagem = useMemo(() => {
    const r: Record<Filtro, number> = { abertas: 0, vencidas: 0, proximas: 0, recebidas: 0, todas: 0 }
    for (const l of daOrigem) for (const f of Object.keys(r) as Filtro[]) if (passa(l, f)) r[f]++
    return r
  }, [daOrigem])

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return daOrigem
      .filter((l) => passa(l, filtro))
      .filter((l) => {
        if (!termo) return true
        const textos = l.tipo === 'manual'
          ? [l.conta.descricao, l.conta.cliente_nome, l.conta.documento_numero, ROTULO_CATEGORIA_RECEBER[l.conta.categoria]]
          : [l.parcela.cliente, l.parcela.venda_numero, 'venda a prazo']
        return textos.some((t) => t?.toLowerCase().includes(termo))
      })
      .sort((a, b) => (filtro === 'recebidas' ? (b.recebidoEm ?? '').localeCompare(a.recebidoEm ?? '') : a.vencimento.localeCompare(b.vencimento)))
  }, [daOrigem, filtro, busca])

  const excluir = async (c: ContaReceber) => {
    const ok = await confirmar({ titulo: `Excluir "${c.descricao}"?`, descricao: 'Esta ação não pode ser desfeita.', confirmar: 'Excluir', perigo: true })
    if (!ok) return
    try {
      await financeiroService.excluirContaReceber(c.id)
      toast.success('Conta excluída')
      void carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao excluir')
    }
  }

  const desfazer = async (c: ContaReceber) => {
    const ok = await confirmar({
      titulo: `Desfazer o recebimento de "${c.descricao}"?`,
      descricao: c.recorrencia !== 'unica' ? 'A conta volta a ficar em aberto e a próxima da recorrência, ainda não recebida, é removida.' : 'A conta volta a ficar em aberto.',
      confirmar: 'Desfazer',
    })
    if (!ok) return
    try {
      await financeiroService.desfazerRecebimento(c.id)
      toast.success('Recebimento desfeito')
      void carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao desfazer')
    }
  }

  const alternarParcela = async (p: ParcelaVenda) => {
    if (p.pago) {
      const ok = await confirmar({ titulo: 'Desfazer o recebimento desta parcela?', descricao: 'A parcela volta a ficar em aberto e sai do faturamento das Métricas.', confirmar: 'Desfazer' })
      if (!ok) return
    }
    setOcupado(p.id)
    try {
      await vendaService.definirParcelaPaga(p.id, !p.pago)
      toast.success(p.pago ? 'Recebimento desfeito' : 'Parcela recebida')
      void carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao atualizar a parcela')
    } finally {
      setOcupado(null)
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <AbasFinanceiro atual="contas-receber" />
      <CabecalhoPagina
        titulo="Contas a receber"
        descricao="Valores que a loja tem a receber: lançamentos seus e as parcelas das vendas a prazo do PDV."
        icone={HandCoins}
        acoes={<Button onClick={() => setEditando('nova')}><Plus /> Nova conta</Button>}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <CartaoIndicador titulo="Vencidas" valor={formatarMoeda(resumo.vencidas.valor)} descricao={`${resumo.vencidas.qtd} conta(s) em atraso`}
          icone={AlertOctagon} tom={resumo.vencidas.qtd ? 'perigo' : 'neutro'} colorirValor={resumo.vencidas.qtd > 0} />
        <CartaoIndicador titulo="A receber em 30 dias" valor={formatarMoeda(resumo.em30.valor)} descricao={`${resumo.em30.qtd} conta(s)`}
          icone={CalendarClock} tom="info" />
        <CartaoIndicador titulo="Recebido no mês" valor={formatarMoeda(resumo.quitadoNoMes.valor)} descricao={`${resumo.quitadoNoMes.qtd} recebimento(s)`}
          icone={Wallet} tom="sucesso" colorirValor />
        <CartaoIndicador titulo="Total em aberto" valor={formatarMoeda(resumo.emAberto.valor)} descricao={`${resumo.emAberto.qtd} conta(s)`} icone={HandCoins} />
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <div className="relative min-w-[220px] max-w-sm flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" aria-hidden="true" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar conta, cliente ou venda..." className="pl-9" aria-label="Buscar contas" />
          </div>
          <select className={`${classeSelect} w-auto`} value={origem} onChange={(e) => setOrigem(e.target.value as Origem)} aria-label="Origem">
            <option value="todas">Todas as origens</option>
            <option value="manuais">Lançadas à mão</option>
            <option value="vendas">Vendas a prazo</option>
          </select>
          <Pilulas
            rotulo="Filtrar contas"
            valor={filtro}
            onChange={setFiltro}
            opcoes={[
              { id: 'abertas', rotulo: 'A receber', qtd: contagem.abertas },
              { id: 'vencidas', rotulo: 'Vencidas', qtd: contagem.vencidas },
              { id: 'proximas', rotulo: `Próximos ${DIAS_PROXIMO} dias`, qtd: contagem.proximas },
              { id: 'recebidas', rotulo: 'Recebidas', qtd: contagem.recebidas },
              { id: 'todas', rotulo: 'Todas', qtd: contagem.todas },
            ]}
          />
        </div>

        {!contas ? (
          <TabelaCarregando />
        ) : visiveis.length === 0 ? (
          <EstadoVazio
            icone={HandCoins}
            titulo={linhas.length === 0 ? 'Nada a receber por enquanto' : 'Nenhuma conta neste filtro'}
            descricao={linhas.length === 0 ? 'Lance valores a receber de clientes, convênios ou aluguéis. As vendas a prazo do PDV aparecem aqui automaticamente.' : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Conta</th>
                  <th className="px-4 py-3 text-left font-semibold">Cliente</th>
                  <th className="px-4 py-3 text-left font-semibold">Vencimento</th>
                  <th className="px-4 py-3 text-right font-semibold">Valor</th>
                  <th className="px-4 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visiveis.map((l) => l.tipo === 'manual' ? (
                  <tr key={`m-${l.id}`}>
                    <td className="min-w-[180px] px-4 py-3">
                      <span className="font-medium text-foreground">{l.conta.descricao}</span>
                      <span className="block text-xs text-muted-foreground">
                        {[ROTULO_CATEGORIA_RECEBER[l.conta.categoria], l.conta.recorrencia !== 'unica' && ROTULO_RECORRENCIA[l.conta.recorrencia], l.conta.documento_numero && `doc. ${l.conta.documento_numero}`, l.conta.observacao].filter(Boolean).join(' · ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-foreground/80">
                      {l.conta.cliente_nome ?? '—'}
                      {l.conta.cliente_telefone && <span className="block text-xs text-muted-foreground">{formatarTelefone(l.conta.cliente_telefone)}</span>}
                    </td>
                    <td className="px-4 py-3"><TagVencimento vencimento={l.vencimento} quitadaEm={l.recebidoEm} rotuloQuitada="Recebida" /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatarMoeda(l.conta.recebido_em ? l.conta.valor_recebido ?? l.valor : l.valor)}
                      {l.conta.recebido_em && l.conta.forma && <span className="block text-xs text-muted-foreground">{ROTULO_FORMA[l.conta.forma]}</span>}
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex items-center justify-end gap-1">
                        {l.conta.recebido_em ? (
                          <Button size="sm" variant="outline" onClick={() => void desfazer(l.conta)}><Undo2 /> Desfazer</Button>
                        ) : (
                          <>
                            <Button size="sm" variant="ghost" className="size-8 p-0" title="Editar" aria-label={`Editar ${l.conta.descricao}`} onClick={() => setEditando(l.conta)}>
                              <Pencil className="size-4" />
                            </Button>
                            <Button size="sm" variant="ghost" className="size-8 p-0 text-destructive" title="Excluir" aria-label={`Excluir ${l.conta.descricao}`} onClick={() => void excluir(l.conta)}>
                              <Trash2 className="size-4" />
                            </Button>
                            <Button size="sm" onClick={() => setRecebendo(l.conta)}><CheckCircle2 /> Receber</Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={`p-${l.id}`}>
                    <td className="min-w-[180px] px-4 py-3">
                      <span className="inline-flex items-center gap-2 font-medium text-foreground">
                        <Receipt className="size-4 text-muted-foreground" aria-hidden="true" />
                        Venda #{l.parcela.venda_numero ?? '—'}
                        <Badge variant="secondary">Venda a prazo</Badge>
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        Parcela {l.parcela.numero_parcela}{l.parcela.total_parcelas ? ` de ${l.parcela.total_parcelas}` : ''}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-foreground/80">{l.parcela.cliente ?? '—'}</td>
                    <td className="px-4 py-3"><TagVencimento vencimento={l.vencimento} quitadaEm={l.recebidoEm} rotuloQuitada="Recebida" /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatarMoeda(l.valor)}</td>
                    <td className="px-2 py-2">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          variant={l.parcela.pago ? 'outline' : 'default'}
                          loading={ocupado === l.parcela.id}
                          onClick={() => void alternarParcela(l.parcela)}
                        >
                          {l.parcela.pago ? <><Undo2 /> Desfazer</> : <><CheckCircle2 /> Receber</>}
                        </Button>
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
        <ModalContaReceber conta={editando === 'nova' ? null : editando} onFechar={() => setEditando(null)} onSalvo={() => void carregar()} />
      )}
      {recebendo && (
        <ModalQuitar
          aberto
          verbo="recebimento"
          titulo={`Receber "${recebendo.descricao}"`}
          descricao={`Vencimento ${formatarData(recebendo.vencimento)} · ${formatarMoeda(recebendo.valor)}${recebendo.cliente_nome ? ` · ${recebendo.cliente_nome}` : ''}`}
          valorSugerido={recebendo.valor}
          vencimento={recebendo.vencimento}
          onFechar={() => setRecebendo(null)}
          onConfirmar={async (d, v, f) => {
            try {
              const proxima = await financeiroService.receberConta(recebendo.id, d, v, f)
              toast.success(proxima ? 'Recebida. A próxima já foi criada.' : 'Conta recebida')
              setRecebendo(null)
              void carregar()
            } catch (e) {
              toast.error(e instanceof Error ? e.message : 'Erro ao registrar o recebimento')
            }
          }}
        />
      )}
    </div>
  )
}

function ModalContaReceber({ conta, onFechar, onSalvo }: { conta: ContaReceber | null; onFechar: () => void; onSalvo: () => void }) {
  const [dados, setDados] = useState<DadosContaReceber>(() => ({
    descricao: conta?.descricao ?? '',
    cliente_nome: conta?.cliente_nome ?? '',
    cliente_telefone: conta?.cliente_telefone ?? '',
    categoria: conta?.categoria ?? 'vendas',
    documento_numero: conta?.documento_numero ?? '',
    valor: conta?.valor ?? 0,
    vencimento: conta?.vencimento ?? hojeIso(),
    recorrencia: conta?.recorrencia ?? 'unica',
    observacao: conta?.observacao ?? '',
  }))
  const [salvando, setSalvando] = useState(false)
  const muda = <K extends keyof DadosContaReceber>(k: K, v: DadosContaReceber[K]) => setDados((d) => ({ ...d, [k]: v }))

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!dados.descricao.trim()) return void toast.error('Informe a descrição')
    if (!(dados.valor > 0)) return void toast.error('Informe o valor')
    if (!dados.vencimento) return void toast.error('Informe o vencimento')
    setSalvando(true)
    try {
      await financeiroService.salvarContaReceber({ ...dados, cliente_telefone: (dados.cliente_telefone ?? '').replace(/\D/g, '') || null }, conta?.id)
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
          <DialogTitle>{conta ? 'Editar conta a receber' : 'Nova conta a receber'}</DialogTitle>
          <DialogDescription>Contas mensais e anuais criam a próxima automaticamente quando são recebidas.</DialogDescription>
        </DialogHeader>
        <form id="form-conta-receber" onSubmit={salvar} className="space-y-4">
          <Campo rotulo="Descrição" id="cr-descricao">
            <Input id="cr-descricao" value={dados.descricao} maxLength={120} autoFocus placeholder="Ex.: Convênio empresa X" onChange={(e) => muda('descricao', e.target.value)} />
          </Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Cliente (opcional)" id="cr-cliente">
              <Input id="cr-cliente" value={dados.cliente_nome ?? ''} maxLength={120} onChange={(e) => muda('cliente_nome', e.target.value)} />
            </Campo>
            <Campo rotulo="Telefone (opcional)" id="cr-tel">
              <Input id="cr-tel" value={formatarTelefone(dados.cliente_telefone ?? '')} maxLength={16} inputMode="tel" onChange={(e) => muda('cliente_telefone', e.target.value.replace(/\D/g, '').slice(0, 11))} />
            </Campo>
            <Campo rotulo="Categoria" id="cr-categoria">
              <select id="cr-categoria" className={classeSelect} value={dados.categoria} onChange={(e) => muda('categoria', e.target.value as CategoriaReceber)}>
                {Object.entries(ROTULO_CATEGORIA_RECEBER).map(([id, r]) => <option key={id} value={id}>{r}</option>)}
              </select>
            </Campo>
            <Campo rotulo="Nº do documento (opcional)" id="cr-doc">
              <Input id="cr-doc" value={dados.documento_numero ?? ''} maxLength={60} onChange={(e) => muda('documento_numero', e.target.value)} />
            </Campo>
            <Campo rotulo="Valor" id="cr-valor">
              <InputMoeda id="cr-valor" value={dados.valor} onChange={(v) => muda('valor', v)} />
            </Campo>
            <Campo rotulo="Vencimento" id="cr-venc">
              <Input id="cr-venc" type="date" value={dados.vencimento} onChange={(e) => muda('vencimento', e.target.value)} />
            </Campo>
            <Campo rotulo="Recorrência" id="cr-rec">
              <select id="cr-rec" className={classeSelect} value={dados.recorrencia} onChange={(e) => muda('recorrencia', e.target.value as Recorrencia)}>
                {Object.entries(ROTULO_RECORRENCIA).map(([id, r]) => <option key={id} value={id}>{r}</option>)}
              </select>
            </Campo>
          </div>
          <Campo rotulo="Observação (opcional)" id="cr-obs">
            <Input id="cr-obs" value={dados.observacao ?? ''} maxLength={300} onChange={(e) => muda('observacao', e.target.value)} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button type="submit" form="form-conta-receber" loading={salvando}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
