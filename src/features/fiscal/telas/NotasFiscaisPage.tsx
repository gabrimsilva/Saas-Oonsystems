/**
 * Fiscal › Notas fiscais: histórico de NFC-e com indicadores, filtros,
 * detalhes (modal) e exportação para a contabilidade.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Archive, Ban, CheckCircle2, Clock, FileText, Printer, Search, Wallet } from 'lucide-react'
import { Alerta, CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { CartaoIndicador } from '@/components/ui/indicador'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { usePermissoes } from '@/hooks/usePermissoes'
import { formatarMoeda } from '@/utils/formatacao'
import { ROTULO_STATUS, fiscalService, formatarDocumento, type DocumentoFiscal, type StatusDocumento } from '../fiscalService'
import { imprimirDanfe } from '../impressaoDanfe'
import { DetalhesNotaModal } from '../componentes/DetalhesNotaModal'
import { FiltroPeriodo, SeletorAmbiente, periodoDoAtalho, type Periodo } from '../componentes/FiltroPeriodo'
import { StatusNota } from '../componentes/StatusNota'

const STATUS: StatusDocumento[] = ['autorizada', 'cancelada', 'rejeitada', 'erro_comunicacao', 'processando', 'pendente']

export default function NotasFiscaisPage() {
  const { estabelecimentoAtual } = useEstabelecimento()
  const { fiscal, statusFiscal } = usePermissoes()
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho('mes'))
  const [ambiente, setAmbiente] = useState<1 | 2>(statusFiscal.ambiente)
  const [status, setStatus] = useState<StatusDocumento | ''>('')
  const [busca, setBusca] = useState('')
  const [buscaAplicada, setBuscaAplicada] = useState('')
  const [docs, setDocs] = useState<DocumentoFiscal[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aberto, setAberto] = useState<DocumentoFiscal | null>(null)
  const [exportarAberto, setExportarAberto] = useState(false)
  const [imprimindo, setImprimindo] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro(null)
    try {
      setDocs(await fiscalService.documentos({ ...periodo, ambiente, status: status ? [status] : undefined, busca: buscaAplicada }))
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar as notas.')
    } finally {
      setCarregando(false)
    }
  }, [periodo, ambiente, status, buscaAplicada])

  useEffect(() => {
    void carregar()
  }, [carregar, estabelecimentoAtual?.id])

  const ind = useMemo(() => {
    const soma = (s: StatusDocumento) => docs.filter((d) => d.status === s)
    return {
      total: docs.length,
      autorizadas: soma('autorizada').length,
      canceladas: soma('cancelada').length,
      pendentes: docs.filter((d) => ['pendente', 'processando', 'erro_comunicacao', 'rejeitada'].includes(d.status)).length,
      valor: soma('autorizada').reduce((a, d) => a + Number(d.valor_total), 0),
    }
  }, [docs])

  const atualizarDoc = (novo: DocumentoFiscal) => {
    setDocs((lista) => lista.map((d) => (d.id === novo.id ? novo : d)))
    setAberto(novo)
  }

  const reimprimir = async (d: DocumentoFiscal) => {
    setImprimindo(d.id)
    try {
      await imprimirDanfe(d.id, { reimpressao: true })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível imprimir.')
    } finally {
      setImprimindo(null)
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Notas fiscais"
        descricao={`NFC-e emitidas em ${estabelecimentoAtual?.nome ?? 'estabelecimento'}.`}
        icone={FileText}
        acoes={fiscal.exportar ? <Button variant="outline" onClick={() => setExportarAberto(true)}><Archive /> Exportar para contabilidade</Button> : undefined}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <CartaoIndicador titulo="Documentos" valor={ind.total} icone={FileText} />
        <CartaoIndicador titulo="Autorizadas" valor={ind.autorizadas} icone={CheckCircle2} tom="sucesso" colorirValor />
        <CartaoIndicador titulo="Canceladas" valor={ind.canceladas} icone={Ban} />
        <CartaoIndicador titulo="Pendentes" valor={ind.pendentes} icone={Clock} tom="atencao" />
        <CartaoIndicador titulo="Valor autorizado" valor={formatarMoeda(ind.valor)} icone={Wallet} tom="primario" className="col-span-2 lg:col-span-1" />
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-3">
        <FiltroPeriodo valor={periodo} onChange={setPeriodo} idBase="nf" />
        <SeletorAmbiente valor={ambiente} onChange={setAmbiente} id="nf-ambiente" />
        <div className="space-y-1">
          <Label htmlFor="nf-status" className="text-xs text-muted-foreground">Situação</Label>
          <select id="nf-status" value={status} onChange={(e) => setStatus(e.target.value as StatusDocumento | '')} className="h-9 rounded-md border border-input bg-card px-3 text-sm">
            <option value="">Todas</option>
            {STATUS.map((s) => <option key={s} value={s}>{ROTULO_STATUS[s]}</option>)}
          </select>
        </div>
        <form className="flex min-w-60 flex-1 items-end gap-2" onSubmit={(e) => { e.preventDefault(); setBuscaAplicada(busca) }}>
          <div className="flex-1 space-y-1">
            <Label htmlFor="nf-busca" className="text-xs text-muted-foreground">Nº da nota, venda, CPF/CNPJ ou chave</Label>
            <Input id="nf-busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" />
          </div>
          <Button type="submit" variant="outline" size="icon" aria-label="Buscar"><Search /></Button>
        </form>
      </div>

      {ambiente === 2 && <Alerta tipo="info">Mostrando documentos de homologação (testes, sem valor fiscal).</Alerta>}
      {erro && <Alerta tipo="erro">{erro}</Alerta>}

      {carregando ? (
        <TabelaCarregando colunas={7} />
      ) : docs.length === 0 ? (
        <EstadoVazio icone={FileText} titulo="Nenhuma nota no período" descricao="Ajuste os filtros ou o ambiente." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Nº / Série</th>
                <th className="px-3 py-2">Venda</th>
                <th className="px-3 py-2">Data e hora</th>
                <th className="px-3 py-2">Consumidor</th>
                <th className="px-3 py-2 text-right">Valor</th>
                <th className="px-3 py-2">Situação</th>
                <th className="px-3 py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="border-t border-border hover:bg-accent/40">
                  <td className="px-3 py-2 tabular-nums">{d.numero ?? '—'}{d.serie ? ` / ${d.serie}` : ''}</td>
                  <td className="px-3 py-2">{d.origem_numero ?? '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{new Date(d.autorizada_em ?? d.criado_em).toLocaleString('pt-BR')}</td>
                  <td className="px-3 py-2">{d.consumidor_documento ? formatarDocumento(d.consumidor_documento) : <span className="text-muted-foreground">Não identificado</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatarMoeda(d.valor_total)}</td>
                  <td className="px-3 py-2"><StatusNota documento={d} /></td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      {d.status === 'autorizada' && fiscal.reimprimir && (
                        <Button size="icon-sm" variant="ghost" aria-label="Reimprimir DANFE" title="Reimprimir DANFE" loading={imprimindo === d.id} onClick={() => reimprimir(d)}><Printer /></Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => setAberto(d)}>Detalhes</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <DetalhesNotaModal documento={aberto} onFechar={() => setAberto(null)} onAtualizado={atualizarDoc} />
      <ExportarModal aberto={exportarAberto} onFechar={() => setExportarAberto(false)} ambientePadrao={ambiente} />
    </div>
  )
}

function ExportarModal({ aberto, onFechar, ambientePadrao }: { aberto: boolean; onFechar: () => void; ambientePadrao: 1 | 2 }) {
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho('mes_anterior'))
  const [ambiente, setAmbiente] = useState<1 | 2>(ambientePadrao)
  const [status, setStatus] = useState<Set<StatusDocumento>>(new Set(['autorizada', 'cancelada']))
  const [gerando, setGerando] = useState(false)

  useEffect(() => {
    if (aberto) setAmbiente(ambientePadrao)
  }, [aberto, ambientePadrao])

  const alternar = (s: StatusDocumento) =>
    setStatus((atual) => {
      const n = new Set(atual)
      if (n.has(s)) n.delete(s)
      else n.add(s)
      return n
    })

  const gerar = async () => {
    setGerando(true)
    try {
      const r = await fiscalService.exportar({ ...periodo, ambiente, status: [...status] })
      if (r.url) window.location.href = r.url
      toast.success(`Exportação pronta: ${r.documentos} documento${r.documentos === 1 ? '' : 's'}.`)
      onFechar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível exportar.')
    } finally {
      setGerando(false)
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Exportar para a contabilidade</DialogTitle>
          <DialogDescription>Arquivo ZIP com os XMLs autorizados, XMLs de cancelamento, relatório CSV e resumo de valores.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FiltroPeriodo valor={periodo} onChange={setPeriodo} idBase="exp" />
          <SeletorAmbiente valor={ambiente} onChange={setAmbiente} id="exp-ambiente" />
          {ambiente === 2 && <Alerta tipo="info">Homologação é exportada separada da produção e não tem valor fiscal.</Alerta>}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Situações</legend>
            <div className="flex flex-wrap gap-3">
              {STATUS.map((s) => (
                <label key={s} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={status.has(s)} onCheckedChange={() => alternar(s)} /> {ROTULO_STATUS[s]}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar} disabled={gerando}>Cancelar</Button>
          <Button onClick={gerar} loading={gerando}><Archive /> Gerar ZIP</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
