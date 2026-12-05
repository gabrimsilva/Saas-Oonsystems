/**
 * Caixa no PDV: barra com a situação do caixa e as ações do dia.
 *  - Abrir caixa: informa o dinheiro que já está na gaveta (fundo de troco).
 *  - Suprimento: dinheiro que entra na gaveta sem ser venda (ex.: mais troco).
 *  - Sangria: dinheiro retirado da gaveta (ex.: depósito, pagamento).
 *  - Fechar caixa: mostra as vendas do período por forma de pagamento, o
 *    dinheiro esperado na gaveta e compara com o valor contado (sobra/falta).
 * Vender sem caixa aberto continua possível, a menos que o administrador
 * ligue "Exigir caixa aberto" no Histórico de caixas.
 */

import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { ArrowDownCircle, ArrowUpCircle, Lock, LockOpen, Printer, Vault } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { InputMoeda } from '@/components/ui/input-moeda'
import { Carregando } from '@/components/ui/feedback'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { cn } from '@/lib/utils'
import { formatarMoeda } from '@/utils/formatacao'
import {
  caixaService,
  ROTULO_CANAL_CAIXA,
  ROTULO_FORMA_CAIXA,
  situacaoDiferenca,
  type ResumoCaixa,
  type SessaoCaixa,
} from './caixaService'

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

// ------------------------------------------------------------------ estado
export interface EstadoCaixa {
  /** false = recurso ainda não instalado no banco (a barra some) */
  disponivel: boolean
  carregando: boolean
  sessao: SessaoCaixa | null
  exigir: boolean
  recarregar: () => Promise<void>
}

export function useCaixaAtual(): EstadoCaixa {
  const { estabelecimentoAtual } = useEstabelecimento()
  const [estado, setEstado] = useState<Omit<EstadoCaixa, 'recarregar'>>({ disponivel: true, carregando: true, sessao: null, exigir: false })

  const recarregar = useCallback(async () => {
    try {
      const [sessao, exigir] = await Promise.all([caixaService.caixaAberto(), caixaService.exigirCaixaAberto()])
      setEstado({ disponivel: true, carregando: false, sessao, exigir })
    } catch {
      setEstado({ disponivel: false, carregando: false, sessao: null, exigir: false })
    }
  }, [])

  useEffect(() => {
    if (!estabelecimentoAtual?.id) return
    setEstado((e) => ({ ...e, carregando: true }))
    void recarregar()
  }, [recarregar, estabelecimentoAtual?.id])

  return { ...estado, recarregar }
}

// ------------------------------------------------------------------- barra
export function BarraCaixa({ caixa }: { caixa: EstadoCaixa }) {
  const [janela, setJanela] = useState<'abrir' | 'suprimento' | 'sangria' | 'fechar' | null>(null)
  if (!caixa.disponivel || caixa.carregando) return null
  const { sessao } = caixa

  return (
    <>
      <div
        className={cn(
          'flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5 text-sm',
          sessao ? 'border-success/30 bg-success/5' : 'border-border bg-card',
        )}
        role="status"
      >
        <span className={cn('flex size-8 items-center justify-center rounded-lg', sessao ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground')} aria-hidden="true">
          {sessao ? <LockOpen className="size-4" /> : <Lock className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          {sessao ? (
            <>
              <p className="font-semibold text-foreground">Caixa aberto</p>
              <p className="text-xs text-muted-foreground">
                Desde {hora(sessao.aberto_em)}{sessao.aberto_por_nome ? ` por ${sessao.aberto_por_nome}` : ''} · fundo de troco {formatarMoeda(sessao.valor_abertura)}
              </p>
            </>
          ) : (
            <>
              <p className="font-semibold text-foreground">Caixa fechado</p>
              <p className="text-xs text-muted-foreground">
                {caixa.exigir ? 'Abra o caixa para começar a vender.' : 'Abra o caixa para conferir o dinheiro no fim do turno.'}
              </p>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {sessao ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setJanela('suprimento')}><ArrowDownCircle /> Suprimento</Button>
              <Button size="sm" variant="outline" onClick={() => setJanela('sangria')}><ArrowUpCircle /> Sangria</Button>
              <Button size="sm" onClick={() => setJanela('fechar')}><Lock /> Fechar caixa</Button>
            </>
          ) : (
            <Button size="sm" onClick={() => setJanela('abrir')}><LockOpen /> Abrir caixa</Button>
          )}
        </div>
      </div>

      {janela === 'abrir' && <ModalAbrirCaixa onFechar={() => setJanela(null)} onAberto={caixa.recarregar} />}
      {sessao && (janela === 'suprimento' || janela === 'sangria') && (
        <ModalMovimento tipo={janela} sessao={sessao} onFechar={() => setJanela(null)} />
      )}
      {sessao && janela === 'fechar' && <ModalFecharCaixa sessao={sessao} onFechar={() => setJanela(null)} onFechado={caixa.recarregar} />}
    </>
  )
}

/** Tela do PDV quando a loja exige caixa aberto e ele está fechado */
export function AvisoCaixaObrigatorio({ caixa }: { caixa: EstadoCaixa }) {
  const [abrindo, setAbrindo] = useState(false)
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"><Vault className="size-6" aria-hidden="true" /></span>
      <p className="text-base font-semibold">Abra o caixa para vender</p>
      <p className="max-w-sm text-sm text-muted-foreground">Esta loja exige o caixa aberto no PDV. Informe o dinheiro que está na gaveta para começar.</p>
      <Button onClick={() => setAbrindo(true)}><LockOpen /> Abrir caixa</Button>
      {abrindo && <ModalAbrirCaixa onFechar={() => setAbrindo(false)} onAberto={caixa.recarregar} />}
    </div>
  )
}

// ----------------------------------------------------------------- janelas
function ModalAbrirCaixa({ onFechar, onAberto }: { onFechar: () => void; onAberto: () => Promise<void> }) {
  const [valor, setValor] = useState(0)
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)

  const abrir = async (e: React.FormEvent) => {
    e.preventDefault()
    setSalvando(true)
    try {
      await caixaService.abrir(valor, obs)
      toast.success('Caixa aberto')
      await onAberto()
      onFechar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível abrir o caixa')
      await onAberto() // outro operador pode ter aberto antes
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Abrir caixa</DialogTitle>
          <DialogDescription>Conte o dinheiro que já está na gaveta (fundo de troco). Ele é a base da conferência no fechamento.</DialogDescription>
        </DialogHeader>
        <form id="form-abrir-caixa" onSubmit={abrir} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="caixa-abertura">Dinheiro na gaveta</Label>
            <InputMoeda id="caixa-abertura" value={valor} onChange={setValor} />
            <p className="text-xs text-muted-foreground">Pode ser R$ 0,00 se a gaveta estiver vazia.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="caixa-obs">Observação (opcional)</Label>
            <Input id="caixa-obs" value={obs} maxLength={300} onChange={(e) => setObs(e.target.value)} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button type="submit" form="form-abrir-caixa" loading={salvando}><LockOpen /> Abrir caixa</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ModalMovimento({ tipo, sessao, onFechar }: { tipo: 'suprimento' | 'sangria'; sessao: SessaoCaixa; onFechar: () => void }) {
  const [valor, setValor] = useState(0)
  const [motivo, setMotivo] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [disponivel, setDisponivel] = useState<number | null>(null)
  const sangria = tipo === 'sangria'

  useEffect(() => {
    if (!sangria) return
    caixaService.resumo(sessao.id).then((r) => setDisponivel(r.esperado_dinheiro)).catch(() => setDisponivel(null))
  }, [sangria, sessao.id])

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!(valor > 0)) return void toast.error('Informe o valor')
    if (sangria && !motivo.trim()) return void toast.error('Informe o motivo da sangria')
    setSalvando(true)
    try {
      await caixaService.movimentar(sessao.id, tipo, valor, motivo)
      toast.success(sangria ? 'Sangria registrada' : 'Suprimento registrado')
      onFechar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao registrar')
    } finally {
      setSalvando(false)
    }
  }

  const passou = sangria && disponivel !== null && valor > disponivel

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{sangria ? 'Sangria (retirada de dinheiro)' : 'Suprimento (entrada de dinheiro)'}</DialogTitle>
          <DialogDescription>
            {sangria
              ? 'Registre o dinheiro retirado da gaveta (depósito, pagamento, cofre). Ele sai do valor esperado no fechamento.'
              : 'Registre o dinheiro colocado na gaveta que não veio de venda (ex.: mais troco).'}
          </DialogDescription>
        </DialogHeader>
        <form id="form-movimento" onSubmit={salvar} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="mov-valor">Valor</Label>
            <InputMoeda id="mov-valor" value={valor} onChange={setValor} />
            {sangria && disponivel !== null && (
              <p className={cn('text-xs', passou ? 'font-medium text-warning-foreground' : 'text-muted-foreground')}>
                Dinheiro esperado na gaveta agora: {formatarMoeda(disponivel)}{passou ? ' · a retirada passa desse valor' : ''}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mov-motivo">Motivo{sangria ? '' : ' (opcional)'}</Label>
            <Input id="mov-motivo" value={motivo} maxLength={200} placeholder={sangria ? 'Ex.: depósito no banco' : 'Ex.: troco extra'} onChange={(e) => setMotivo(e.target.value)} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button type="submit" form="form-movimento" loading={salvando}>Registrar {sangria ? 'sangria' : 'suprimento'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Linhas do resumo (usadas no fechamento e no histórico) */
export function TabelaResumoCaixa({ resumo }: { resumo: ResumoCaixa }) {
  const formas = Object.entries(resumo.formas).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
  const canais = Object.entries(resumo.canais).filter(([, v]) => v > 0)
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="rounded-lg border border-border p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Vendas no caixa</p>
        <dl className="space-y-1 text-sm">
          {formas.length === 0 && <p className="text-muted-foreground">Nenhuma venda no período.</p>}
          {formas.map(([f, v]) => (
            <div key={f} className="flex justify-between gap-2"><dt>{ROTULO_FORMA_CAIXA[f] ?? f}</dt><dd className="tabular-nums">{formatarMoeda(v)}</dd></div>
          ))}
          <div className="flex justify-between gap-2 border-t border-border pt-1 font-semibold">
            <dt>Total ({resumo.quantidade_vendas} venda{resumo.quantidade_vendas === 1 ? '' : 's'})</dt>
            <dd className="tabular-nums">{formatarMoeda(resumo.total_vendas)}</dd>
          </div>
          {canais.length > 1 && (
            <p className="pt-1 text-xs text-muted-foreground">{canais.map(([c, v]) => `${ROTULO_CANAL_CAIXA[c] ?? c}: ${formatarMoeda(v)}`).join(' · ')}</p>
          )}
        </dl>
      </div>
      <div className="rounded-lg border border-border p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Dinheiro na gaveta</p>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between gap-2"><dt>Fundo de troco (abertura)</dt><dd className="tabular-nums">{formatarMoeda(resumo.abertura)}</dd></div>
          <div className="flex justify-between gap-2"><dt>+ Vendas em dinheiro</dt><dd className="tabular-nums">{formatarMoeda(resumo.vendas_dinheiro)}</dd></div>
          <div className="flex justify-between gap-2"><dt>+ Suprimentos</dt><dd className="tabular-nums">{formatarMoeda(resumo.suprimentos)}</dd></div>
          <div className="flex justify-between gap-2"><dt>− Sangrias</dt><dd className="tabular-nums">{formatarMoeda(resumo.sangrias)}</dd></div>
          <div className="flex justify-between gap-2 border-t border-border pt-1 font-semibold"><dt>Esperado</dt><dd className="tabular-nums">{formatarMoeda(resumo.esperado_dinheiro)}</dd></div>
        </dl>
      </div>
    </div>
  )
}

export function SeloDiferenca({ diferenca }: { diferenca: number }) {
  const s = situacaoDiferenca(diferenca)
  return (
    <span className={cn('font-semibold tabular-nums', s === 'confere' ? 'text-success' : s === 'sobra' ? 'text-info' : 'text-destructive')}>
      {s === 'confere' ? 'Confere' : s === 'sobra' ? `Sobra de ${formatarMoeda(diferenca)}` : `Falta de ${formatarMoeda(-diferenca)}`}
    </span>
  )
}

function ModalFecharCaixa({ sessao, onFechar, onFechado }: { sessao: SessaoCaixa; onFechar: () => void; onFechado: () => Promise<void> }) {
  const { estabelecimentoAtual } = useEstabelecimento()
  const [resumo, setResumo] = useState<ResumoCaixa | null>(null)
  const [contado, setContado] = useState(0)
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [final, setFinal] = useState<ResumoCaixa | null>(null)

  useEffect(() => {
    caixaService.resumo(sessao.id).then(setResumo).catch((e) => {
      toast.error(e instanceof Error ? e.message : 'Erro ao calcular o caixa')
      onFechar()
    })
  }, [sessao.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const fechar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (salvando) return
    setSalvando(true)
    try {
      const r = await caixaService.fechar(sessao.id, contado, obs)
      setFinal(r)
      toast.success('Caixa fechado')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível fechar o caixa')
    } finally {
      setSalvando(false)
    }
  }

  const concluir = async () => {
    await onFechado()
    onFechar()
  }

  const diferencaPrevia = resumo ? Math.round((contado - resumo.esperado_dinheiro) * 100) / 100 : 0

  return (
    <Dialog open onOpenChange={(v) => !v && (final ? void concluir() : onFechar())}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{final ? 'Caixa fechado' : 'Fechar caixa'}</DialogTitle>
          <DialogDescription>
            Aberto em {dataHora(sessao.aberto_em)}{sessao.aberto_por_nome ? ` por ${sessao.aberto_por_nome}` : ''}.
            {!final && ' Conte o dinheiro da gaveta e informe o valor abaixo.'}
          </DialogDescription>
        </DialogHeader>

        {!resumo ? (
          <Carregando texto="Calculando o caixa..." />
        ) : final ? (
          <div className="space-y-4">
            <TabelaResumoCaixa resumo={final} />
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
              <span>Contado: <strong className="tabular-nums">{formatarMoeda(final.valor_contado ?? 0)}</strong></span>
              <SeloDiferenca diferenca={final.diferenca ?? 0} />
            </div>
          </div>
        ) : (
          <form id="form-fechar-caixa" onSubmit={fechar} className="space-y-4">
            <TabelaResumoCaixa resumo={resumo} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="caixa-contado">Dinheiro contado na gaveta</Label>
                <InputMoeda id="caixa-contado" value={contado} onChange={setContado} />
                <p className="text-sm"><SeloDiferenca diferenca={diferencaPrevia} /></p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="caixa-obs-fech">Observação (opcional)</Label>
                <Input id="caixa-obs-fech" value={obs} maxLength={300} placeholder="Ex.: falta explicada por troco errado" onChange={(e) => setObs(e.target.value)} />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Cartões e PIX não precisam ser contados: confira-os pelo extrato da maquininha e do banco.
            </p>
          </form>
        )}

        <DialogFooter>
          {final ? (
            <>
              <Button variant="outline" onClick={() => imprimirFechamento(estabelecimentoAtual?.nome ?? '', sessao, final, obs)}><Printer /> Imprimir</Button>
              <Button onClick={() => void concluir()}>Concluir</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onFechar}>Cancelar</Button>
              <Button type="submit" form="form-fechar-caixa" disabled={!resumo} loading={salvando}><Lock /> Fechar caixa</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------- impressão
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** Relatório de fechamento em papel (impressora do navegador ou térmica) */
export function imprimirFechamento(loja: string, sessao: SessaoCaixa, r: ResumoCaixa, observacao?: string | null) {
  const linha = (a: string, b: string, forte = false) =>
    `<tr${forte ? ' class="f"' : ''}><td>${esc(a)}</td><td class="v">${esc(b)}</td></tr>`
  const formas = Object.entries(r.formas).filter(([, v]) => v > 0).map(([f, v]) => linha(ROTULO_FORMA_CAIXA[f] ?? f, formatarMoeda(v))).join('')
  const dif = r.diferenca ?? 0
  const s = situacaoDiferenca(dif)
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Fechamento de caixa</title><style>
    body{font-family:monospace;font-size:12px;width:72mm;margin:0 auto;padding:4mm}
    h1{font-size:14px;text-align:center;margin:0 0 4px} p{margin:2px 0;text-align:center}
    table{width:100%;border-collapse:collapse;margin-top:6px} td{padding:1px 0} .v{text-align:right}
    .f td{font-weight:bold;border-top:1px dashed #000} hr{border:0;border-top:1px dashed #000}
  </style></head><body>
    <h1>FECHAMENTO DE CAIXA</h1><p>${esc(loja)}</p>
    <p>Abertura: ${esc(dataHora(sessao.aberto_em))}${sessao.aberto_por_nome ? ` · ${esc(sessao.aberto_por_nome)}` : ''}</p>
    <p>Fechamento: ${esc(dataHora(new Date().toISOString()))}</p><hr>
    <table>${formas || linha('Nenhuma venda', formatarMoeda(0))}${linha(`Total (${r.quantidade_vendas} vendas)`, formatarMoeda(r.total_vendas), true)}</table><hr>
    <table>${linha('Fundo de troco', formatarMoeda(r.abertura))}${linha('+ Vendas em dinheiro', formatarMoeda(r.vendas_dinheiro))}
    ${linha('+ Suprimentos', formatarMoeda(r.suprimentos))}${linha('- Sangrias', formatarMoeda(r.sangrias))}
    ${linha('Esperado', formatarMoeda(r.esperado_dinheiro), true)}${linha('Contado', formatarMoeda(r.valor_contado ?? 0))}
    ${linha(s === 'confere' ? 'Diferença' : s === 'sobra' ? 'Sobra' : 'Falta', formatarMoeda(Math.abs(dif)), true)}</table>
    ${observacao ? `<hr><p>${esc(observacao)}</p>` : ''}
    <br><p>_____________________________</p><p>Assinatura</p>
    <script>window.onload=function(){window.print();setTimeout(function(){window.close()},300)}</script>
  </body></html>`
  const w = window.open('', '_blank', 'width=420,height=640')
  if (!w) return void toast.error('Permita janelas pop-up para imprimir.')
  w.document.write(html)
  w.document.close()
}
