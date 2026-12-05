/**
 * Peças comuns do Financeiro: abas (Métricas · Contas a pagar · Contas a
 * receber · Fornecedores), etiqueta de vencimento, filtros em pílulas e a
 * janela de pagar/receber.
 */

import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarChart3, CheckCircle2, HandCoins, Truck, WalletCards } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { InputMoeda } from '@/components/ui/input-moeda'
import { usePermissoes } from '@/hooks/usePermissoes'
import { cn } from '@/lib/utils'
import { formatarMoeda } from '@/utils/formatacao'
import { useAlertaContasPagar } from './useAlertaContasPagar'
import { diasParaVencer, formatarData, hojeIso, ROTULO_FORMA, situacao, type FormaQuitacao } from './financeiroService'

// ------------------------------------------------------------------ abas
const ABAS = [
  { id: 'metricas', rotulo: 'Métricas', icone: BarChart3 },
  { id: 'contas-pagar', rotulo: 'Contas a pagar', icone: WalletCards },
  { id: 'contas-receber', rotulo: 'Contas a receber', icone: HandCoins },
  { id: 'fornecedores', rotulo: 'Fornecedores', icone: Truck },
] as const

export function AbasFinanceiro({ atual }: { atual: (typeof ABAS)[number]['id'] }) {
  const navigate = useNavigate()
  const { podeAcessarPagina } = usePermissoes()
  const visiveis = ABAS.filter((a) => podeAcessarPagina(a.id))
  const alerta = useAlertaContasPagar(visiveis.some((a) => a.id === 'contas-pagar'))
  if (visiveis.length < 2) return null

  return (
    <nav aria-label="Financeiro" className="-mx-1 overflow-x-auto">
      <div role="tablist" className="inline-flex min-w-full gap-1 border-b border-border px-1">
        {visiveis.map((a) => {
          const ativa = a.id === atual
          const Icone = a.icone
          return (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={ativa}
              onClick={() => !ativa && navigate(`/sistema/${a.id}`)}
              className={cn(
                '-mb-px inline-flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
                ativa ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              <Icone className="size-4" aria-hidden="true" />
              {a.rotulo}
              {a.id === 'contas-pagar' && alerta > 0 && (
                <span
                  className="rounded-full bg-warning/15 px-1.5 py-px text-[11px] font-semibold tabular-nums text-warning-foreground"
                  title={`${alerta} conta(s) vencida(s) ou vencendo em até 7 dias`}
                >
                  {alerta}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </nav>
  )
}

// ------------------------------------------------------------ vencimento
export function TagVencimento({ vencimento, quitadaEm, rotuloQuitada }: { vencimento: string; quitadaEm: string | null; rotuloQuitada: string }) {
  const s = situacao(vencimento, quitadaEm)
  if (s === 'quitada') {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-success">
        <CheckCircle2 className="size-3.5" aria-hidden="true" /> {rotuloQuitada} em {formatarData(quitadaEm)}
      </span>
    )
  }
  const dias = diasParaVencer(vencimento)
  return (
    <span className="whitespace-nowrap">
      <span className="text-foreground">{formatarData(vencimento)}</span>
      <span
        className={cn(
          'block text-xs font-medium',
          s === 'vencida' ? 'text-destructive' : s === 'hoje' || s === 'proxima' ? 'text-warning-foreground' : 'text-muted-foreground',
        )}
      >
        {s === 'vencida' ? `vencida há ${-dias}d` : s === 'hoje' ? 'vence hoje' : `em ${dias}d`}
      </span>
    </span>
  )
}

// --------------------------------------------------------------- filtros
export function Pilulas<T extends string>({ opcoes, valor, onChange, rotulo }: {
  opcoes: Array<{ id: T; rotulo: string; qtd?: number }>
  valor: T
  onChange: (v: T) => void
  rotulo: string
}) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={valor === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium',
            valor === o.id
              ? 'border-primary/30 bg-primary/10 text-primary'
              : 'border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground',
          )}
        >
          {o.rotulo}
          {o.qtd !== undefined && <span className="ml-1 tabular-nums opacity-70">({o.qtd})</span>}
        </button>
      ))}
    </div>
  )
}

export function Campo({ rotulo, children, className, id }: { rotulo: string; children: ReactNode; className?: string; id?: string }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
    </div>
  )
}

export const classeSelect =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25'

// ------------------------------------------------------- pagar / receber
/** Pagar com mais que isto de antecedência pede confirmação (evita quitar a do mês seguinte) */
const DIAS_ADIANTADO = 7

export function ModalQuitar({ aberto, titulo, descricao, valorSugerido, vencimento, verbo, onFechar, onConfirmar }: {
  aberto: boolean
  titulo: string
  descricao: string
  valorSugerido: number
  vencimento: string
  /** "pagamento" ou "recebimento" */
  verbo: 'pagamento' | 'recebimento'
  onFechar: () => void
  onConfirmar: (data: string, valor: number, forma: FormaQuitacao) => Promise<void>
}) {
  const [data, setData] = useState(hojeIso())
  const [valor, setValor] = useState(valorSugerido)
  const [forma, setForma] = useState<FormaQuitacao>('pix')
  const [salvando, setSalvando] = useState(false)
  const [confirmouAdiantado, setConfirmouAdiantado] = useState(false)
  const dias = diasParaVencer(vencimento)
  const adiantada = dias > DIAS_ADIANTADO
  const pode = valor > 0 && !!data && (!adiantada || confirmouAdiantado)

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pode || salvando) return
    setSalvando(true)
    try {
      await onConfirmar(data, valor, forma)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descricao}</DialogDescription>
        </DialogHeader>
        {adiantada && (
          <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" role="alert">
            <p className="font-medium">Esta conta só vence em {formatarData(vencimento)} (daqui a {dias} dias).</p>
            <p className="mt-1 text-muted-foreground">Confira se não é a do próximo período, criada quando a anterior foi quitada.</p>
            <label className="mt-2 flex cursor-pointer items-center gap-2 font-medium">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={confirmouAdiantado} onChange={(e) => setConfirmouAdiantado(e.target.checked)} />
              Sim, é um {verbo} adiantado
            </label>
          </div>
        )}
        <form id="form-quitar" onSubmit={confirmar} className="grid gap-4 sm:grid-cols-3">
          <Campo rotulo={verbo === 'pagamento' ? 'Pago em' : 'Recebido em'} id="quitar-data">
            <Input id="quitar-data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </Campo>
          <Campo rotulo="Valor" id="quitar-valor">
            <InputMoeda id="quitar-valor" value={valor} onChange={setValor} />
          </Campo>
          <Campo rotulo="Forma" id="quitar-forma">
            <select id="quitar-forma" className={classeSelect} value={forma} onChange={(e) => setForma(e.target.value as FormaQuitacao)}>
              {Object.entries(ROTULO_FORMA).map(([id, r]) => <option key={id} value={id}>{r}</option>)}
            </select>
          </Campo>
        </form>
        {valor > 0 && valor !== valorSugerido && (
          <p className="text-xs text-muted-foreground">Valor original: {formatarMoeda(valorSugerido)} (juros, multa ou desconto ficam registrados no valor informado).</p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button type="submit" form="form-quitar" disabled={!pode} loading={salvando}>
            Registrar {verbo}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
