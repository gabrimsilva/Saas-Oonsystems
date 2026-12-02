/**
 * Plataforma > Sugestões: caixa de sugestões de todos os clientes. Filtra por
 * cliente, categoria, urgência, status e data; responde com devolutiva e muda
 * o status. Cancelar exige justificativa (regra também no banco).
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, CircleDot, Clock3, Lightbulb, MessageSquareReply } from 'lucide-react'
import { Textarea } from '@/components/ui/textarea'
import { EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import {
  contarPorStatus,
  DetalheSugestao,
  FILTRO_INICIAL,
  FiltrosSugestoes,
  ListaSugestoes,
  statusDoFiltro,
  useConversaSugestao,
  type ValoresFiltro,
} from '@/components/sugestoes/comum'
import {
  AJUDA_STATUS_SUGESTAO,
  filtrarSugestoes,
  ordenarSugestoes,
  ROTULO_STATUS_SUGESTAO,
  sugestaoService,
  type StatusSugestao,
  type Sugestao,
} from '@/services/sugestaoService'
import { nomeDoCliente } from '@/services/plataformaService'
import { useDadosPlataforma } from './PlataformaLayout'
import { BotaoPrimario, BotaoSecundario, CartaoIndicador, Modal } from './comum'

export default function SugestoesPage() {
  const { clientes, recarregarSugestoes } = useDadosPlataforma()
  const [sugestoes, setSugestoes] = useState<Sugestao[] | null>(null)
  const [filtro, setFiltro] = useState<ValoresFiltro>(FILTRO_INICIAL)
  const [aberta, setAberta] = useState<Sugestao | null>(null)

  const carregar = useCallback(async () => {
    recarregarSugestoes() // número no menu
    try {
      setSugestoes(await sugestaoService.listar())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar as sugestões', { id: 'sugestoes' })
      setSugestoes([])
    }
  }, [recarregarSugestoes])

  useEffect(() => { carregar() }, [carregar])

  // Abrir marca a mensagem do cliente como lida (o selo e o número somem)
  const abrir = (s: Sugestao) => {
    setAberta(s)
    if (!s.mensagem_cliente_nao_lida) return
    setSugestoes((atual) => (atual ?? []).map((x) => (x.id === s.id ? { ...x, mensagem_cliente_nao_lida: false } : x)))
    sugestaoService.marcarLidaPlataforma(s.id).then(() => recarregarSugestoes()).catch(() => { /* volta na próxima carga */ })
  }

  const nomes = useMemo(() => new Map(clientes.map((c) => [c.id, nomeDoCliente(c)])), [clientes])
  const nomeCliente = useCallback((id: string) => nomes.get(id) ?? 'Cliente removido', [nomes])

  // Só clientes que já enviaram sugestões, em ordem alfabética
  const opcoesClientes = useMemo(() => {
    const ids = new Set((sugestoes ?? []).map((s) => s.tenant_id))
    return [...ids].map((id) => ({ id, nome: nomeCliente(id) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  }, [sugestoes, nomeCliente])

  const semStatus = useMemo(
    () => filtrarSugestoes(sugestoes ?? [], { ...filtro, status: [] }, filtro.busca),
    [sugestoes, filtro],
  )
  const contagem = useMemo(() => contarPorStatus(semStatus), [semStatus])
  const visiveis = useMemo(
    () => ordenarSugestoes(filtrarSugestoes(semStatus, { status: statusDoFiltro(filtro.status) }), filtro.ordem),
    [semStatus, filtro.status, filtro.ordem],
  )

  const todas = sugestoes ?? []
  const novas = todas.filter((s) => s.status === 'aberto').length
  const pendentes = todas.filter((s) => s.status === 'pendente').length
  const mensagensCliente = todas.filter((s) => s.mensagem_cliente_nao_lida).length
  const urgentes = todas.filter((s) => (s.status === 'aberto' || s.status === 'pendente') && (s.urgencia === 'urgente' || s.urgencia === 'alta')).length

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Sugestões</h1>
        <p className="text-sm text-muted-foreground">
          Caixa de sugestões dos clientes em teste e ativos. Responda com uma devolutiva e atualize o status.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <CartaoIndicador titulo="Novas (aberto)" valor={novas} detalhe="aguardando a primeira análise"
          icone={<CircleDot className="h-5 w-5" />} cor={novas ? 'text-info' : 'text-foreground'} />
        <CartaoIndicador titulo="Mensagens do cliente" valor={mensagensCliente} detalhe="respostas ou reaberturas não lidas"
          icone={<MessageSquareReply className="h-5 w-5" />} cor={mensagensCliente ? 'text-destructive' : 'text-foreground'} />
        <CartaoIndicador titulo="Pendentes" valor={pendentes} detalhe="em análise ou aguardando"
          icone={<Clock3 className="h-5 w-5" />} />
        <CartaoIndicador titulo="Alta urgência em aberto" valor={urgentes} detalhe="urgência alta ou urgente"
          icone={<AlertTriangle className="h-5 w-5" />} cor={urgentes ? 'text-destructive' : 'text-foreground'} />
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <FiltrosSugestoes valores={filtro} onChange={setFiltro} contagem={contagem} clientes={opcoesClientes} />
        {!sugestoes ? (
          <TabelaCarregando />
        ) : visiveis.length === 0 ? (
          <EstadoVazio
            icone={Lightbulb}
            titulo={sugestoes.length === 0 ? 'Nenhuma sugestão recebida ainda' : 'Nenhuma sugestão neste filtro'}
            className="py-12"
          />
        ) : (
          <ListaSugestoes sugestoes={visiveis} onAbrir={abrir} nomeCliente={nomeCliente} />
        )}
      </section>

      {aberta && (
        <ModalResponder
          sugestao={aberta}
          nomeCliente={nomeCliente(aberta.tenant_id)}
          onFechar={() => setAberta(null)}
          onSalvo={carregar}
        />
      )}
    </div>
  )
}

const STATUS: StatusSugestao[] = ['aberto', 'pendente', 'concluido', 'cancelado']

function ModalResponder({
  sugestao,
  nomeCliente,
  onFechar,
  onSalvo,
}: {
  sugestao: Sugestao
  nomeCliente: string
  onFechar: () => void
  onSalvo: () => void
}) {
  const [status, setStatus] = useState<StatusSugestao>(sugestao.status === 'aberto' ? 'pendente' : sugestao.status)
  const [devolutiva, setDevolutiva] = useState('')
  const { mensagens } = useConversaSugestao(sugestao.id)
  const [justificativa, setJustificativa] = useState(sugestao.justificativa_cancelamento ?? '')
  const [salvando, setSalvando] = useState(false)
  const [tentou, setTentou] = useState(false)

  const cancelando = status === 'cancelado'
  const justificativaCurta = cancelando && justificativa.trim().length < 10

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (salvando) return
    setTentou(true)
    if (justificativaCurta) return toast.error('Para cancelar, escreva a justificativa (pelo menos 10 caracteres)')
    setSalvando(true)
    try {
      await sugestaoService.responder(sugestao.id, status, devolutiva, justificativa)
      toast.success(`Sugestão #${sugestao.numero} atualizada`)
      onSalvo()
      onFechar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao salvar')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Modal
      aberto
      onFechar={onFechar}
      largura="sm:max-w-2xl"
      titulo={`#${sugestao.numero} · ${sugestao.titulo}`}
      rodape={
        <>
          <BotaoSecundario onClick={onFechar}>Fechar</BotaoSecundario>
          <BotaoPrimario type="submit" form="form-responder-sugestao" carregando={salvando} perigo={cancelando}>
            {cancelando ? 'Cancelar sugestão' : 'Salvar resposta'}
          </BotaoPrimario>
        </>
      }
    >
      <DetalheSugestao sugestao={sugestao} nomeCliente={nomeCliente} mensagens={mensagens} lado="plataforma" />

      <form id="form-responder-sugestao" onSubmit={salvar} className="space-y-4 border-t border-border pt-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-foreground">Status</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup">
            {STATUS.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={status === s}
                onClick={() => setStatus(s)}
                title={AJUDA_STATUS_SUGESTAO[s]}
                className={`rounded-md border px-3 py-2 text-sm font-medium ${
                  status === s
                    ? s === 'cancelado'
                      ? 'border-destructive/40 bg-destructive/10 text-destructive'
                      : 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground'
                }`}
              >
                {ROTULO_STATUS_SUGESTAO[s]}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{AJUDA_STATUS_SUGESTAO[status]}</p>
        </fieldset>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">
            Nova mensagem para o cliente <span className="font-normal text-muted-foreground">(opcional; entra na conversa e o cliente é avisado)</span>
          </span>
          <Textarea
            value={devolutiva}
            maxLength={5000}
            rows={4}
            placeholder="Ex.: Obrigado! Já está na nossa lista e deve entrar na próxima atualização."
            onChange={(e) => setDevolutiva(e.target.value)}
          />
        </label>

        {cancelando && (
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-destructive">Justificativa do cancelamento (obrigatória)</span>
            <Textarea
              value={justificativa}
              maxLength={2000}
              rows={3}
              autoFocus
              placeholder="Explique ao cliente por que a sugestão não será feita."
              onChange={(e) => setJustificativa(e.target.value)}
              aria-invalid={tentou && justificativaCurta}
            />
            <span className={`mt-1 block text-xs ${tentou && justificativaCurta ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>
              Mínimo de 10 caracteres. O cliente vê a justificativa.
            </span>
          </label>
        )}
      </form>
    </Modal>
  )
}
