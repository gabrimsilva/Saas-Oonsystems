/**
 * Peças da caixa de sugestões usadas no painel do cliente e na plataforma:
 * selos (status, urgência), filtros, lista e o detalhe de uma sugestão.
 */

import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  Clock3,
  FileText,
  MessageSquareReply,
  MessagesSquare,
  RotateCcw,
  Paperclip,
  Search,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { campoBase } from '@/components/ui/estilos'
import {
  formatarTamanho,
  ROTULO_CATEGORIA_SUGESTAO,
  ROTULO_STATUS_SUGESTAO,
  ROTULO_URGENCIA_SUGESTAO,
  sugestaoService,
  type AnexoSugestao,
  type CategoriaSugestao,
  type MensagemSugestao,
  type OrdemSugestoes,
  type StatusSugestao,
  type Sugestao,
  type UrgenciaSugestao,
} from '@/services/sugestaoService'

export const classeCampo = `${campoBase} min-h-9 px-3 py-2`

export const formatarDataHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'

// ------------------------------------------------------------------ selos
const ESTILO_STATUS: Record<StatusSugestao, { classe: string; icone: LucideIcon }> = {
  aberto: { classe: 'bg-info/10 text-info border-info/25', icone: CircleDot },
  pendente: { classe: 'bg-warning/10 text-warning-foreground border-warning/30', icone: Clock3 },
  concluido: { classe: 'bg-success/10 text-success border-success/25', icone: CheckCircle2 },
  cancelado: { classe: 'bg-muted text-muted-foreground border-border', icone: XCircle },
}

export function SeloStatus({ status }: { status: StatusSugestao }) {
  const { classe, icone: Icone } = ESTILO_STATUS[status]
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap', classe)}>
      <Icone className="size-3.5" aria-hidden="true" />
      {ROTULO_STATUS_SUGESTAO[status]}
    </span>
  )
}

const ESTILO_URGENCIA: Record<UrgenciaSugestao, string> = {
  baixa: 'text-muted-foreground',
  media: 'text-info',
  alta: 'text-warning-foreground',
  urgente: 'text-destructive',
}

export function SeloUrgencia({ urgencia }: { urgencia: UrgenciaSugestao }) {
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap', ESTILO_URGENCIA[urgencia])}>
      {urgencia === 'urgente' || urgencia === 'alta' ? (
        <AlertTriangle className="size-3.5" aria-hidden="true" />
      ) : (
        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      )}
      Urgência {ROTULO_URGENCIA_SUGESTAO[urgencia].toLowerCase()}
    </span>
  )
}

// ---------------------------------------------------------------- filtros
export type FiltroStatus = 'em_aberto' | StatusSugestao | 'todas'

export const FILTROS_STATUS: Array<{ id: FiltroStatus; rotulo: string; status: StatusSugestao[] }> = [
  { id: 'em_aberto', rotulo: 'Em aberto', status: ['aberto', 'pendente'] },
  { id: 'aberto', rotulo: 'Aberto', status: ['aberto'] },
  { id: 'pendente', rotulo: 'Pendente', status: ['pendente'] },
  { id: 'concluido', rotulo: 'Concluído', status: ['concluido'] },
  { id: 'cancelado', rotulo: 'Cancelado', status: ['cancelado'] },
  { id: 'todas', rotulo: 'Todas', status: [] },
]

export interface ValoresFiltro {
  status: FiltroStatus
  categoria: CategoriaSugestao | ''
  urgencia: UrgenciaSugestao | ''
  tenantId: string
  de: string
  ate: string
  busca: string
  ordem: OrdemSugestoes
}

export const FILTRO_INICIAL: ValoresFiltro = {
  status: 'em_aberto',
  categoria: '',
  urgencia: '',
  tenantId: '',
  de: '',
  ate: '',
  busca: '',
  ordem: 'recentes',
}

export function FiltrosSugestoes({
  valores,
  onChange,
  contagem,
  clientes,
}: {
  valores: ValoresFiltro
  onChange: (v: ValoresFiltro) => void
  /** Quantidade por filtro de status */
  contagem: Record<FiltroStatus, number>
  /** Só na plataforma: filtro por cliente */
  clientes?: Array<{ id: string; nome: string }>
}) {
  const muda = <K extends keyof ValoresFiltro>(campo: K, valor: ValoresFiltro[K]) => onChange({ ...valores, [campo]: valor })
  const temFiltroExtra =
    !!(valores.categoria || valores.urgencia || valores.tenantId || valores.de || valores.ate || valores.busca)

  return (
    <div className="space-y-3 border-b border-border p-4">
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Filtrar por status">
        {FILTROS_STATUS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={valores.status === f.id}
            onClick={() => muda('status', f.id)}
            className={cn(
              'cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium',
              valores.status === f.id
                ? 'border-primary/30 bg-primary/10 text-primary'
                : 'border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground',
            )}
          >
            {f.rotulo} <span className="tabular-nums opacity-70">({contagem[f.id]})</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(180px,1.4fr)_repeat(auto-fit,minmax(140px,1fr))]">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" aria-hidden="true" />
          <input
            value={valores.busca}
            onChange={(e) => muda('busca', e.target.value)}
            placeholder="Buscar título, texto ou nº"
            className={`${classeCampo} pl-9`}
            aria-label="Buscar sugestões"
          />
        </div>
        {clientes && (
          <select className={classeCampo} value={valores.tenantId} onChange={(e) => muda('tenantId', e.target.value)} aria-label="Cliente">
            <option value="">Todos os clientes</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        )}
        <select
          className={classeCampo}
          value={valores.categoria}
          onChange={(e) => muda('categoria', e.target.value as CategoriaSugestao | '')}
          aria-label="Categoria"
        >
          <option value="">Todas as categorias</option>
          {Object.entries(ROTULO_CATEGORIA_SUGESTAO).map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
        </select>
        <select
          className={classeCampo}
          value={valores.urgencia}
          onChange={(e) => muda('urgencia', e.target.value as UrgenciaSugestao | '')}
          aria-label="Urgência"
        >
          <option value="">Todas as urgências</option>
          {Object.entries(ROTULO_URGENCIA_SUGESTAO).map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
        </select>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="shrink-0">De</span>
          <input type="date" className={classeCampo} value={valores.de} max={valores.ate || undefined}
            onChange={(e) => muda('de', e.target.value)} aria-label="Enviadas a partir de" />
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="shrink-0">Até</span>
          <input type="date" className={classeCampo} value={valores.ate} min={valores.de || undefined}
            onChange={(e) => muda('ate', e.target.value)} aria-label="Enviadas até" />
        </label>
        <select
          className={classeCampo}
          value={valores.ordem}
          onChange={(e) => muda('ordem', e.target.value as OrdemSugestoes)}
          aria-label="Ordenar"
        >
          <option value="recentes">Mais recentes</option>
          <option value="antigas">Mais antigas</option>
          <option value="urgencia">Mais urgentes</option>
        </select>
      </div>

      {temFiltroExtra && (
        <button
          type="button"
          onClick={() => onChange({ ...FILTRO_INICIAL, status: valores.status, ordem: valores.ordem })}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" aria-hidden="true" /> Limpar filtros
        </button>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ lista
export function ListaSugestoes({
  sugestoes,
  onAbrir,
  nomeCliente,
}: {
  sugestoes: Sugestao[]
  onAbrir: (s: Sugestao) => void
  /** Só na plataforma: mostra de qual cliente é */
  nomeCliente?: (tenantId: string) => string
}) {
  // Na plataforma o selo "Nova resposta" não faz sentido (é o aviso do cliente)
  const doCliente = !nomeCliente
  return (
    <ul className="divide-y divide-border">
      {sugestoes.map((s) => (
        <li key={s.id}>
          <button
            type="button"
            onClick={() => onAbrir(s)}
            className="flex w-full cursor-pointer flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-xs tabular-nums text-muted-foreground">#{s.numero}</span>
              <span className="min-w-0 flex-1 truncate font-medium text-foreground">{s.titulo}</span>
              {(doCliente ? s.resposta_nao_lida : s.mensagem_cliente_nao_lida) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-[11px] font-semibold text-white">
                  <MessageSquareReply className="size-3" aria-hidden="true" /> {doCliente ? 'Nova resposta' : 'Nova mensagem do cliente'}
                </span>
              )}
              <SeloStatus status={s.status} />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {nomeCliente && <span className="font-medium text-foreground/80">{nomeCliente(s.tenant_id)}</span>}
              <span>{ROTULO_CATEGORIA_SUGESTAO[s.categoria]}</span>
              <SeloUrgencia urgencia={s.urgencia} />
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="size-3.5" aria-hidden="true" /> {formatarDataHora(s.criado_em)}
              </span>
              {s.autor_nome && <span>por {s.autor_nome}</span>}
              {s.anexos.length > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Paperclip className="size-3.5" aria-hidden="true" /> {s.anexos.length}
                </span>
              )}
              {s.devolutiva && (
                <span className="inline-flex items-center gap-1 font-medium text-primary">
                  <MessageSquareReply className="size-3.5" aria-hidden="true" /> Com devolutiva
                </span>
              )}
            </div>
          </button>
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- detalhe
function LinkAnexo({ anexo }: { anexo: AnexoSugestao }) {
  const [abrindo, setAbrindo] = useState(false)
  const abrir = async () => {
    setAbrindo(true)
    // Abre a aba antes (bloqueio de pop-up) e aponta para o link temporário
    // (com "noopener" o navegador não devolve a aba, então o vínculo é cortado à mão)
    const aba = window.open('', '_blank')
    if (aba) aba.opener = null
    try {
      const url = await sugestaoService.linkAnexo(anexo)
      if (aba) aba.location.href = url
      else window.location.href = url
    } catch (e) {
      aba?.close()
      toast.error(e instanceof Error ? e.message : 'Erro ao abrir o anexo')
    } finally {
      setAbrindo(false)
    }
  }
  return (
    <button
      type="button"
      onClick={abrir}
      disabled={abrindo}
      className="flex w-full items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-sm hover:border-border-strong hover:bg-accent/40 disabled:opacity-60"
    >
      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-foreground">{anexo.nome}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{abrindo ? 'Abrindo…' : formatarTamanho(anexo.tamanho)}</span>
    </button>
  )
}

export function DetalheSugestao({
  sugestao,
  nomeCliente,
  mensagens,
  lado,
}: {
  sugestao: Sugestao
  nomeCliente?: string
  mensagens: MensagemSugestao[] | null
  lado: 'cliente' | 'plataforma'
}) {
  const s = sugestao
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <SeloStatus status={s.status} />
        <span className="text-foreground/80">{ROTULO_CATEGORIA_SUGESTAO[s.categoria]}</span>
        <SeloUrgencia urgencia={s.urgencia} />
      </div>

      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
        {nomeCliente && <div><dt className="inline">Cliente: </dt><dd className="inline font-medium text-foreground">{nomeCliente}</dd></div>}
        <div><dt className="inline">Enviada em </dt><dd className="inline text-foreground">{formatarDataHora(s.criado_em)}</dd></div>
        {s.autor_nome && <div><dt className="inline">Por </dt><dd className="inline text-foreground">{s.autor_nome}</dd></div>}
        {s.status !== 'aberto' && (
          <div><dt className="inline">Status desde </dt><dd className="inline text-foreground">{formatarDataHora(s.status_em)}</dd></div>
        )}
      </dl>

      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Descrição</p>
        <p className="whitespace-pre-wrap break-words text-foreground">{s.descricao}</p>
      </div>

      {s.anexos.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Anexos ({s.anexos.length})</p>
          <div className="space-y-1.5">
            {s.anexos.map((a) => <LinkAnexo key={a.caminho} anexo={a} />)}
          </div>
        </div>
      )}

      <ConversaSugestao sugestao={s} mensagens={mensagens} lado={lado} />
    </div>
  )
}

/** Carrega a conversa de uma sugestão; `recarregar` depois de responder */
export function useConversaSugestao(sugestaoId: string | null) {
  const [mensagens, setMensagens] = useState<MensagemSugestao[] | null>(null)
  const recarregar = useCallback(async () => {
    if (!sugestaoId) return
    try {
      setMensagens(await sugestaoService.listarMensagens(sugestaoId))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar a conversa', { id: 'conversa-sugestao' })
      setMensagens([])
    }
  }, [sugestaoId])
  useEffect(() => {
    setMensagens(null)
    recarregar()
  }, [recarregar])
  return { mensagens, recarregar }
}

function ConversaSugestao({
  sugestao,
  mensagens,
  lado,
}: {
  sugestao: Sugestao
  mensagens: MensagemSugestao[] | null
  /** Quem está vendo: as próprias mensagens ficam à direita */
  lado: 'cliente' | 'plataforma'
}) {
  // Sugestões antigas sem histórico: mostra a devolutiva guardada na sugestão
  const lista: MensagemSugestao[] =
    mensagens && mensagens.length === 0 && sugestao.devolutiva
      ? [{ id: 'devolutiva', sugestao_id: sugestao.id, origem: 'plataforma', tipo: 'mensagem', texto: sugestao.devolutiva, autor_nome: null, criado_em: sugestao.devolutiva_em ?? sugestao.atualizado_em }]
      : mensagens ?? []

  return (
    <section aria-label="Conversa" className="rounded-lg border border-border bg-muted/30 p-3">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
        <MessagesSquare className="size-3.5" aria-hidden="true" /> Conversa com a OonSystems
      </p>
      {!mensagens ? (
        <p className="text-muted-foreground">Carregando…</p>
      ) : lista.length === 0 ? (
        <p className="text-muted-foreground">Ainda sem resposta.</p>
      ) : (
        <ol className="space-y-2.5">
          {lista.map((m) => <ItemConversa key={m.id} m={m} meu={m.origem === lado} />)}
        </ol>
      )}
    </section>
  )
}

function ItemConversa({ m, meu }: { m: MensagemSugestao; meu: boolean }) {
  const quem = m.origem === 'plataforma' ? 'OonSystems' : m.autor_nome || 'Cliente'
  const quando = formatarDataHora(m.criado_em)

  if (m.tipo === 'status') {
    const status = m.texto as StatusSugestao
    return (
      <li className="flex flex-wrap items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
        <span>{quem} mudou o status para</span>
        {ROTULO_STATUS_SUGESTAO[status] ? <SeloStatus status={status} /> : <span>{m.texto}</span>}
        <span>· {quando}</span>
      </li>
    )
  }

  if (m.tipo === 'cancelamento' || m.tipo === 'reabertura') {
    const cancel = m.tipo === 'cancelamento'
    return (
      <li className={cn('rounded-lg border p-2.5', cancel ? 'border-destructive/25 bg-destructive/5' : 'border-warning/35 bg-warning/10')}>
        <p className={cn('mb-0.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold', cancel ? 'text-destructive' : 'text-warning-foreground')}>
          {cancel ? <XCircle className="size-3.5" aria-hidden="true" /> : <RotateCcw className="size-3.5" aria-hidden="true" />}
          {cancel ? `Cancelada por ${quem}` : `Reaberta por ${quem}`}
          <span className="font-normal text-muted-foreground">· {quando}</span>
        </p>
        <p className="whitespace-pre-wrap break-words text-foreground">{m.texto}</p>
      </li>
    )
  }

  return (
    <li className={cn('flex', meu ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] rounded-lg border px-3 py-2',
          m.origem === 'plataforma' ? 'border-primary/25 bg-primary/5' : 'border-border bg-card',
        )}
      >
        <p className="mb-0.5 text-xs">
          <span className={cn('font-semibold', m.origem === 'plataforma' ? 'text-primary' : 'text-foreground')}>{quem}</span>
          <span className="text-muted-foreground"> · {quando}</span>
        </p>
        <p className="whitespace-pre-wrap break-words text-foreground">{m.texto}</p>
      </div>
    </li>
  )
}

/** Contagem para os botões de status */
export function contarPorStatus(lista: Sugestao[]): Record<FiltroStatus, number> {
  const r = Object.fromEntries(FILTROS_STATUS.map((f) => [f.id, 0])) as Record<FiltroStatus, number>
  for (const s of lista) {
    for (const f of FILTROS_STATUS) if (!f.status.length || f.status.includes(s.status)) r[f.id]++
  }
  return r
}

export function statusDoFiltro(id: FiltroStatus): StatusSugestao[] {
  return FILTROS_STATUS.find((f) => f.id === id)?.status ?? []
}
