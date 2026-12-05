/**
 * Detalhes de um documento fiscal: venda, dados fiscais, itens, pagamentos,
 * situação, protocolos e histórico de eventos — com as ações permitidas.
 */

import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Ban, Copy, Download, ExternalLink, Printer, RefreshCw, RotateCcw, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Alerta } from '@/components/ui/feedback'
import { confirmar } from '@/components/ui/confirmar'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { usePermissoes } from '@/hooks/usePermissoes'
import { formatarMoeda } from '@/utils/formatacao'
import {
  ehCadastroIncompleto,
  fiscalService,
  formatarChave,
  formatarDocumento,
  type DocumentoFiscal,
  type EventoFiscal,
} from '../fiscalService'
import { baixarArquivoNota, imprimirDanfe, urlConsultaOficial } from '../impressaoDanfe'
import { codigoFormaPagamento, podeCancelar } from '../../../../supabase/functions/_shared/fiscal/notaNfce'
import { SeloAmbiente, StatusNota } from './StatusNota'

const NOME_TPAG: Record<string, string> = {
  '01': 'Dinheiro', '03': 'Cartão de crédito', '04': 'Cartão de débito', '05': 'Crédito loja (a prazo)',
  '10': 'Vale-alimentação', '11': 'Vale-refeição', '17': 'PIX dinâmico', '20': 'PIX estático', '99': 'Outros',
}
const ROTULO_EVENTO: Record<string, string> = {
  emissao_autorizada: 'NFC-e autorizada',
  emissao_rejeitada: 'Rejeitada pela SEFAZ',
  emissao_erro_comunicacao: 'Falha de comunicação',
  validacao: 'Cadastro incompleto',
  consulta: 'Consulta na Brasil NFe',
  consulta_autorizada: 'Consulta: nota autorizada',
  consulta_falhou: 'Consulta sem resposta',
  cancelamento: 'NFC-e cancelada',
  cancelamento_recusado: 'Cancelamento recusado',
  reimpressao: 'DANFE reimpresso',
}

const dataHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—')

export function DetalhesNotaModal({
  documento,
  onFechar,
  onAtualizado,
}: {
  documento: DocumentoFiscal | null
  onFechar: () => void
  onAtualizado: (d: DocumentoFiscal) => void
}) {
  const { fiscal } = usePermissoes()
  const [eventos, setEventos] = useState<EventoFiscal[]>([])
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [cancelando, setCancelando] = useState(false)
  const [justificativa, setJustificativa] = useState('')

  useEffect(() => {
    setCancelando(false)
    setJustificativa('')
    if (documento) fiscalService.eventos(documento.id).then(setEventos).catch(() => setEventos([]))
  }, [documento])

  if (!documento) return null
  const d = documento
  const autorizada = d.status === 'autorizada'
  const temArquivo = autorizada || d.status === 'cancelada'
  const pendente = ['rejeitada', 'erro_comunicacao', 'pendente', 'processando'].includes(d.status)

  const executar = async (rotulo: string, acao: () => Promise<void>) => {
    setOcupado(rotulo)
    try {
      await acao()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível concluir.')
    } finally {
      setOcupado(null)
    }
  }

  const atualizar = (novo: DocumentoFiscal | null | undefined) => {
    if (!novo) return
    onAtualizado(novo)
    fiscalService.eventos(novo.id).then(setEventos).catch(() => undefined)
  }

  const consultar = () =>
    executar('consultar', async () => {
      const r = await fiscalService.consultar(d.id)
      atualizar(r.documento)
      toast(r.encontrada ? `Situação: ${r.documento.mensagem ?? r.documento.status}` : r.mensagem ?? 'Nota não encontrada na Brasil NFe.')
    })

  const reprocessar = () =>
    executar('reprocessar', async () => {
      const r = await fiscalService.reprocessar(d.id)
      atualizar(r.documento)
      if (r.pendencias?.length) toast.error(`Ainda faltam informações: ${r.pendencias.join(' · ')}`)
      else if (r.documento?.status === 'autorizada') toast.success('NFC-e autorizada.')
      else toast(r.documento?.mensagem ?? r.erro ?? 'Reenvio concluído.')
    })

  const cancelar = () =>
    executar('cancelar', async () => {
      const texto = justificativa.trim()
      if (texto.length < 15) {
        toast.error('A justificativa precisa ter pelo menos 15 caracteres.')
        return
      }
      const ok = await confirmar({
        titulo: 'Cancelar esta NFC-e na SEFAZ?',
        descricao: 'O cancelamento fiscal não pode ser desfeito. A venda e o estoque não mudam: faça o cancelamento comercial separadamente, se for o caso.',
        confirmar: 'Cancelar NFC-e',
        perigo: true,
      })
      if (!ok) return
      const r = await fiscalService.cancelar(d.id, texto)
      atualizar(r.documento)
      setCancelando(false)
      toast.success('NFC-e cancelada.')
    })

  const copiarChave = async () => {
    if (!d.chave) return
    await navigator.clipboard.writeText(d.chave)
    toast.success('Chave de acesso copiada.')
  }

  const consultaOficial = () =>
    executar('oficial', async () => {
      const url = await urlConsultaOficial(d.id)
      if (url) window.open(url, '_blank', 'noopener')
      else toast.error('O XML não traz o endereço de consulta da SEFAZ.')
    })

  return (
    <Dialog open={!!documento} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {d.numero ? `NFC-e nº ${d.numero}${d.serie ? ` · série ${d.serie}` : ''}` : 'NFC-e sem número'}
            <StatusNota documento={d} />
            <SeloAmbiente ambiente={d.ambiente} />
          </DialogTitle>
          <DialogDescription>
            {d.origem_numero ?? 'Venda'} · registrada em {dataHora(d.criado_em)}
          </DialogDescription>
        </DialogHeader>

        {d.ambiente === 2 && (
          <Alerta tipo="info">Documento de homologação: sem valor fiscal.</Alerta>
        )}
        {d.mensagem && d.status !== 'autorizada' && (
          <Alerta tipo={d.status === 'cancelada' ? 'info' : 'erro'} titulo={ehCadastroIncompleto(d) ? 'Corrija o cadastro e regularize' : d.codigo_sefaz ? `Retorno da SEFAZ (${d.codigo_sefaz})` : 'Retorno'}>
            {d.mensagem}
          </Alerta>
        )}

        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Valor total</dt><dd className="font-semibold">{formatarMoeda(d.valor_total)}</dd></div>
          <div><dt className="text-muted-foreground">Consumidor</dt><dd>{d.consumidor_documento ? formatarDocumento(d.consumidor_documento) : 'Não identificado'}{d.consumidor_nome ? ` · ${d.consumidor_nome}` : ''}</dd></div>
          <div className="sm:col-span-2"><dt className="text-muted-foreground">Chave de acesso</dt><dd className="font-mono text-xs break-all">{d.chave ? formatarChave(d.chave) : '—'}</dd></div>
          <div><dt className="text-muted-foreground">Protocolo de autorização</dt><dd>{d.protocolo ?? '—'}</dd></div>
          <div><dt className="text-muted-foreground">Autorizada em</dt><dd>{dataHora(d.autorizada_em)}</dd></div>
          <div><dt className="text-muted-foreground">CNPJ emitente</dt><dd>{formatarDocumento(d.cnpj_emitente)}</dd></div>
          <div><dt className="text-muted-foreground">Tentativas</dt><dd>{d.tentativas}{d.ultima_tentativa_em ? ` · última em ${dataHora(d.ultima_tentativa_em)}` : ''}</dd></div>
          {d.status === 'cancelada' && (
            <>
              <div><dt className="text-muted-foreground">Cancelada em</dt><dd>{dataHora(d.cancelada_em)}</dd></div>
              <div><dt className="text-muted-foreground">Protocolo do cancelamento</dt><dd>{d.cancelamento_protocolo ?? '—'}</dd></div>
              <div className="sm:col-span-2"><dt className="text-muted-foreground">Justificativa</dt><dd>{d.cancelamento_justificativa}</dd></div>
            </>
          )}
        </dl>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Itens</h3>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr><th className="px-3 py-2">Produto</th><th className="px-3 py-2">NCM / CFOP</th><th className="px-3 py-2 text-right">Qtd</th><th className="px-3 py-2 text-right">Valor</th></tr>
              </thead>
              <tbody>
                {(d.snapshot.itens ?? []).map((i, idx) => (
                  <tr key={idx} className="border-t border-border">
                    <td className="px-3 py-2">{i.nome}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{i.fiscal?.ncm ?? '—'} / {i.fiscal?.codigo_tributacao ? `regra ${i.fiscal.codigo_tributacao}` : i.fiscal?.cfop ?? '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{i.quantidade}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatarMoeda(i.valorTotal)}
                      {i.desconto ? <span className="block text-xs text-muted-foreground">− {formatarMoeda(i.desconto)} desc.</span> : null}
                      {i.outras ? <span className="block text-xs text-muted-foreground">+ {formatarMoeda(i.outras)} outras</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Pagamentos</h3>
          <ul className="space-y-1 text-sm">
            {(d.snapshot.pagamentos ?? []).map((p, idx) => (
              <li key={idx} className="flex justify-between">
                <span>{NOME_TPAG[codigoFormaPagamento(p.forma)] ?? p.forma}</span>
                <span className="tabular-nums">{formatarMoeda(p.valor)}{p.valorRecebido ? ` (recebido ${formatarMoeda(p.valorRecebido)})` : ''}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Histórico</h3>
          <ol className="space-y-2 border-l border-border pl-4 text-sm">
            {eventos.length === 0 && <li className="text-muted-foreground">Sem eventos registrados.</li>}
            {eventos.map((e) => (
              <li key={e.id}>
                <p className="font-medium">{ROTULO_EVENTO[e.tipo] ?? e.tipo}{e.codigo ? ` · ${e.codigo}` : ''}</p>
                <p className="text-xs text-muted-foreground">{dataHora(e.criado_em)}</p>
                {e.mensagem && <p className="text-xs text-foreground/80">{e.mensagem}</p>}
              </li>
            ))}
          </ol>
        </section>

        {cancelando && (
          <section className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
            <Label htmlFor="justificativa-cancelamento">Justificativa do cancelamento (15 a 1000 caracteres)</Label>
            <Textarea id="justificativa-cancelamento" rows={3} maxLength={1000} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} placeholder="Ex.: Venda cancelada a pedido do cliente antes da entrega." />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setCancelando(false)}>Voltar</Button>
              <Button variant="destructive" size="sm" loading={ocupado === 'cancelar'} onClick={cancelar}>Enviar cancelamento</Button>
            </div>
          </section>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          {pendente && fiscal.reprocessar && (
            <Button size="sm" loading={ocupado === 'reprocessar'} onClick={reprocessar}><RotateCcw /> Regularizar</Button>
          )}
          <Button size="sm" variant="outline" loading={ocupado === 'consultar'} onClick={consultar}><Search /> Consultar situação</Button>
          {autorizada && fiscal.reimprimir && (
            <Button size="sm" variant="outline" loading={ocupado === 'imprimir'} onClick={() => executar('imprimir', async () => { await imprimirDanfe(d.id, { reimpressao: true }) })}>
              <Printer /> Reimprimir DANFE
            </Button>
          )}
          {temArquivo && (
            <>
              <Button size="sm" variant="outline" loading={ocupado === 'xml'} onClick={() => executar('xml', () => baixarArquivoNota(d.id, 'xml'))}><Download /> XML</Button>
              <Button size="sm" variant="outline" loading={ocupado === 'pdf'} onClick={() => executar('pdf', () => baixarArquivoNota(d.id, 'pdf'))}><Download /> DANFE (PDF)</Button>
            </>
          )}
          {d.status === 'cancelada' && d.cancelamento_xml_path && (
            <Button size="sm" variant="outline" loading={ocupado === 'xmlc'} onClick={() => executar('xmlc', () => baixarArquivoNota(d.id, 'cancelamento'))}><Download /> XML do cancelamento</Button>
          )}
          {d.chave && <Button size="sm" variant="ghost" onClick={copiarChave}><Copy /> Copiar chave</Button>}
          {temArquivo && <Button size="sm" variant="ghost" loading={ocupado === 'oficial'} onClick={consultaOficial}><ExternalLink /> Consulta oficial</Button>}
          {autorizada && fiscal.cancelar && !cancelando && (
            podeCancelar(d.autorizada_em)
              ? <Button size="sm" variant="outline" className="text-destructive" onClick={() => setCancelando(true)}><Ban /> Cancelar NFC-e</Button>
              : <span className="self-center text-xs text-muted-foreground">Prazo de cancelamento (30 min) encerrado</span>
          )}
          {d.status === 'processando' && <Button size="sm" variant="ghost" onClick={consultar}><RefreshCw /> Atualizar</Button>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
