/**
 * Emissão da NFC-e depois de uma venda (PDV, delivery, comandas) e o cartão
 * que acompanha a emissão no canto da tela.
 *
 * A venda já está gravada quando a emissão começa: qualquer falha fiscal
 * deixa a venda intacta e o documento fica em Fiscal › Pendências.
 * Nada aqui afirma "autorizada" sem o retorno da SEFAZ (via Edge Function).
 */

import { useSyncExternalStore } from 'react'
import { CheckCircle2, CloudOff, FileWarning, Loader2, Printer, X, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { fiscalService, type DocumentoFiscal, type OrigemFiscal, type StatusFiscal } from './fiscalService'
import { imprimirDanfe } from './impressaoDanfe'

type Fase = 'emitindo' | 'autorizada' | 'rejeitada' | 'pendencia' | 'comunicacao' | 'em_andamento'

interface Emissao {
  chave: string
  rotulo: string
  fase: Fase
  mensagem?: string
  documento?: DocumentoFiscal | null
  imprimindo?: boolean
}

let emissoes: Emissao[] = []
const ouvintes = new Set<() => void>()
const publicar = (lista: Emissao[]) => {
  emissoes = lista
  ouvintes.forEach((f) => f())
}
const atualizar = (chave: string, mudancas: Partial<Emissao>) =>
  publicar(emissoes.map((e) => (e.chave === chave ? { ...e, ...mudancas } : e)))
const remover = (chave: string) => publicar(emissoes.filter((e) => e.chave !== chave))

/**
 * Emite a NFC-e de uma venda já registrada (não espera: o caixa continua).
 * Só faz algo com o recurso contratado e a emissão automática ligada.
 */
export function emitirNfceDaVenda(
  status: Pick<StatusFiscal, 'contratado' | 'emissao_automatica' | 'imprimir_automatico' | 'impressora' | 'largura_papel'>,
  origem: { tipo: OrigemFiscal; id: string; rotulo: string; cpf?: string | null },
  opcoes: { forcar?: boolean } = {},
) {
  if (!status.contratado) return
  if (!status.emissao_automatica && !opcoes.forcar) return
  const chave = `${origem.tipo}:${origem.id}`
  if (emissoes.some((e) => e.chave === chave && e.fase === 'emitindo')) return
  publicar([...emissoes.filter((e) => e.chave !== chave), { chave, rotulo: origem.rotulo, fase: 'emitindo' }])

  void fiscalService
    .emitir(origem.tipo, origem.id, origem.cpf)
    .then(async (r) => {
      const doc = r.documento
      if (r.pendencias?.length) {
        atualizar(chave, { fase: 'pendencia', documento: doc, mensagem: r.pendencias.join(' · ') })
        return
      }
      if (r.em_andamento) {
        atualizar(chave, { fase: 'em_andamento', documento: doc, mensagem: 'Esta venda já está sendo emitida em outra tela.' })
        return
      }
      if (doc?.status === 'autorizada') {
        atualizar(chave, { fase: 'autorizada', documento: doc, mensagem: doc.numero ? `NFC-e nº ${doc.numero}${doc.serie ? ` série ${doc.serie}` : ''}` : undefined })
        if (status.imprimir_automatico && !r.ja_existia) {
          atualizar(chave, { imprimindo: true })
          await imprimirDanfe(doc.id, { impressora: status.impressora, larguraPapel: status.largura_papel }).catch(() => 'falhou')
          atualizar(chave, { imprimindo: false })
        }
        setTimeout(() => remover(chave), 12_000)
        return
      }
      if (doc?.status === 'erro_comunicacao' || r.erro) {
        atualizar(chave, { fase: 'comunicacao', documento: doc, mensagem: r.erro ?? doc?.mensagem ?? undefined })
        return
      }
      atualizar(chave, { fase: 'rejeitada', documento: doc, mensagem: doc?.mensagem ?? 'A SEFAZ não autorizou a nota.' })
    })
    .catch((err: unknown) => {
      atualizar(chave, { fase: 'comunicacao', mensagem: err instanceof Error ? err.message : 'Falha ao emitir' })
    })
}

const VISUAL: Record<Fase, { titulo: string; icone: typeof Loader2; classe: string }> = {
  emitindo: { titulo: 'Emitindo NFC-e — aguardando autorização', icone: Loader2, classe: 'border-info/30 text-info' },
  em_andamento: { titulo: 'Emissão em andamento', icone: Loader2, classe: 'border-info/30 text-info' },
  autorizada: { titulo: 'NFC-e autorizada', icone: CheckCircle2, classe: 'border-success/30 text-success' },
  rejeitada: { titulo: 'NFC-e rejeitada', icone: XCircle, classe: 'border-destructive/30 text-destructive' },
  pendencia: { titulo: 'Emissão pendente: cadastro fiscal incompleto', icone: FileWarning, classe: 'border-warning/40 text-warning-foreground' },
  comunicacao: { titulo: 'Comunicação indisponível — emissão pendente', icone: CloudOff, classe: 'border-warning/40 text-warning-foreground' },
}

/** Cartões de acompanhamento (montado uma vez no layout do sistema). */
export function AcompanhamentoNfce({ onVerPendencias }: { onVerPendencias?: () => void }) {
  const lista = useSyncExternalStore(
    (f) => {
      ouvintes.add(f)
      return () => ouvintes.delete(f)
    },
    () => emissoes,
  )
  if (lista.length === 0) return null
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {lista.map((e) => {
        const v = VISUAL[e.fase]
        const Icone = v.icone
        const girando = e.fase === 'emitindo' || e.fase === 'em_andamento'
        return (
          <div key={e.chave} className={cn('pointer-events-auto rounded-xl border bg-card p-3 shadow-lg', v.classe)}>
            <div className="flex items-start gap-2">
              <Icone className={cn('mt-0.5 size-5 shrink-0', girando && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{v.titulo}</p>
                <p className="text-xs text-muted-foreground">{e.rotulo}</p>
                {e.mensagem && <p className="mt-1 line-clamp-3 text-xs text-foreground/80">{e.mensagem}</p>}
                {e.fase === 'comunicacao' && (
                  <p className="mt-1 text-xs text-foreground/70">A venda está salva. A nota será reenviada automaticamente.</p>
                )}
              </div>
              {!girando && (
                <button type="button" onClick={() => remover(e.chave)} className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer" aria-label="Fechar aviso">
                  <X className="size-4" />
                </button>
              )}
            </div>
            {(e.fase === 'autorizada' || e.fase === 'pendencia' || e.fase === 'rejeitada' || e.fase === 'comunicacao') && (
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                {e.fase === 'autorizada' && e.documento && (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={e.imprimindo}
                    onClick={() => {
                      atualizar(e.chave, { imprimindo: true })
                      void imprimirDanfe(e.documento!.id, { reimpressao: true }).finally(() => atualizar(e.chave, { imprimindo: false }))
                    }}
                  >
                    <Printer /> Imprimir DANFE
                  </Button>
                )}
                {e.fase !== 'autorizada' && onVerPendencias && (
                  <Button size="sm" variant="outline" onClick={() => { remover(e.chave); onVerPendencias() }}>
                    Ver pendências
                  </Button>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
