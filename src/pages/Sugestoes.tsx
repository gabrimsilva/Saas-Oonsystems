/**
 * Sugestões (painel do cliente): envia sugestões para a OonSystems e acompanha
 * status, devolutiva e anexos. Todos os usuários do cliente veem as do cliente.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Lightbulb, MessageSquareReply, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  contarPorStatus,
  DetalheSugestao,
  FILTRO_INICIAL,
  FiltrosSugestoes,
  ListaSugestoes,
  statusDoFiltro,
  type ValoresFiltro,
} from '@/components/sugestoes/comum'
import ModalNovaSugestao from '@/components/sugestoes/ModalNovaSugestao'
import { informarRespostasSugestoes } from '@/hooks/useRespostasSugestoes'
import {
  filtrarSugestoes,
  ordenarSugestoes,
  sugestaoService,
  type Sugestao,
} from '@/services/sugestaoService'

export default function Sugestoes() {
  const [sugestoes, setSugestoes] = useState<Sugestao[] | null>(null)
  const [filtro, setFiltro] = useState<ValoresFiltro>(FILTRO_INICIAL)
  const [nova, setNova] = useState(false)
  const [aberta, setAberta] = useState<Sugestao | null>(null)

  const carregar = useCallback(async () => {
    try {
      const lista = await sugestaoService.listarDoCliente()
      setSugestoes(lista)
      informarRespostasSugestoes(lista.filter((s) => s.resposta_nao_lida).length)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar as sugestões', { id: 'sugestoes' })
      setSugestoes([])
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])

  // Abrir a sugestão marca a resposta como lida (o selo some na hora)
  const abrir = (s: Sugestao) => {
    setAberta(s)
    if (!s.resposta_nao_lida) return
    setSugestoes((atual) => {
      const nova = (atual ?? []).map((x) => (x.id === s.id ? { ...x, resposta_nao_lida: false } : x))
      informarRespostasSugestoes(nova.filter((x) => x.resposta_nao_lida).length)
      return nova
    })
    sugestaoService.marcarLida(s.id).catch(() => { /* volta a aparecer na próxima carga */ })
  }

  const naoLidas = (sugestoes ?? []).filter((s) => s.resposta_nao_lida).length

  // Contagem por status respeita os outros filtros
  const semStatus = useMemo(
    () => filtrarSugestoes(sugestoes ?? [], { ...filtro, status: [] }, filtro.busca),
    [sugestoes, filtro],
  )
  const contagem = useMemo(() => contarPorStatus(semStatus), [semStatus])
  const visiveis = useMemo(
    () => ordenarSugestoes(filtrarSugestoes(semStatus, { status: statusDoFiltro(filtro.status) }), filtro.ordem),
    [semStatus, filtro.status, filtro.ordem],
  )

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Sugestões"
        descricao="Envie ideias, melhorias e problemas para a equipe OonSystems e acompanhe as respostas."
        icone={Lightbulb}
        acoes={<Button onClick={() => setNova(true)}><Plus /> Nova sugestão</Button>}
      />

      {naoLidas > 0 && (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground">
          <MessageSquareReply className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <span>
            {naoLidas === 1
              ? 'A OonSystems respondeu 1 sugestão sua. Ela está marcada com "Nova resposta" abaixo.'
              : `A OonSystems respondeu ${naoLidas} sugestões suas. Elas estão marcadas com "Nova resposta" abaixo.`}
          </span>
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <FiltrosSugestoes valores={filtro} onChange={setFiltro} contagem={contagem} />
        {!sugestoes ? (
          <TabelaCarregando />
        ) : visiveis.length === 0 ? (
          <EstadoVazio
            icone={Lightbulb}
            titulo={sugestoes.length === 0 ? 'Nenhuma sugestão enviada ainda' : 'Nenhuma sugestão neste filtro'}
            descricao={sugestoes.length === 0 ? 'Sua opinião ajuda a melhorar o sistema. Envie a primeira!' : undefined}
            className="py-12"
          />
        ) : (
          <ListaSugestoes sugestoes={visiveis} onAbrir={abrir} />
        )}
      </section>

      <ModalNovaSugestao aberto={nova} onFechar={() => setNova(false)} onEnviada={carregar} />

      <Dialog open={!!aberta} onOpenChange={(v) => !v && setAberta(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          {aberta && (
            <>
              <DialogHeader>
                <DialogTitle className="pr-6">
                  <span className="mr-2 text-muted-foreground tabular-nums">#{aberta.numero}</span>
                  {aberta.titulo}
                </DialogTitle>
                <DialogDescription className="sr-only">Detalhes da sugestão</DialogDescription>
              </DialogHeader>
              <DetalheSugestao sugestao={aberta} />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
