/**
 * Botão flutuante da caixa de sugestões (canto inferior direito do painel).
 * Sem novidades, abre o formulário; com resposta nova da OonSystems, mostra o
 * número e leva para "Sugestões". Também avisa na tela quando chega resposta.
 */

import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lightbulb, MessageSquareReply } from 'lucide-react'
import toast from 'react-hot-toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useRespostasSugestoes } from '@/hooks/useRespostasSugestoes'
import ModalNovaSugestao from './ModalNovaSugestao'

const CHAVE_AVISADAS = 'oonsystems_sugestoes_avisadas'

export default function BotaoSugestao({ naPaginaSugestoes = false }: { naPaginaSugestoes?: boolean }) {
  const [aberto, setAberto] = useState(false)
  const navigate = useNavigate()
  const respostas = useRespostasSugestoes()
  useAvisoDeResposta(respostas, naPaginaSugestoes)

  const rotulo = respostas === 1 ? '1 resposta nova da OonSystems' : `${respostas} respostas novas da OonSystems`
  const clicar = () => (respostas > 0 && !naPaginaSugestoes ? navigate('/sistema/sugestoes') : setAberto(true))

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={clicar}
            className="fixed bottom-5 right-5 z-40 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-[transform,box-shadow] hover:scale-105 hover:shadow-xl focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 print:hidden"
            aria-label={respostas > 0 && !naPaginaSugestoes ? `Caixa de sugestões: ${rotulo}` : 'Caixa de sugestões: enviar uma sugestão'}
          >
            <Lightbulb className="size-5" aria-hidden="true" />
            {respostas > 0 && (
              <span
                className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-semibold tabular-nums text-white ring-2 ring-background"
                aria-hidden="true"
              >
                {respostas > 9 ? '9+' : respostas}
              </span>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="left" sideOffset={8}>
          {respostas > 0 && !naPaginaSugestoes ? `${rotulo}: ver` : 'Enviar uma sugestão'}
        </TooltipContent>
      </Tooltip>

      <ModalNovaSugestao
        aberto={aberto}
        onFechar={() => setAberto(false)}
        onEnviada={() => {
          if (naPaginaSugestoes) return
          toast(
            (t) => (
              <span className="text-sm">
                Acompanhe a resposta em{' '}
                <button
                  type="button"
                  className="font-semibold text-primary underline-offset-2 hover:underline"
                  onClick={() => {
                    toast.dismiss(t.id)
                    navigate('/sistema/sugestoes')
                  }}
                >
                  Sugestões
                </button>
              </span>
            ),
            { duration: 6000 },
          )
        }}
      />
    </>
  )
}

/**
 * Aviso na tela quando há resposta nova: ao entrar no painel e sempre que o
 * número sobe. Lembra (na aba) quantas já avisou, para não repetir a cada tela.
 */
function useAvisoDeResposta(respostas: number, naPaginaSugestoes: boolean) {
  const navigate = useNavigate()
  const navegar = useRef(navigate)
  navegar.current = navigate

  useEffect(() => {
    let avisadas = 0
    try { avisadas = Number(sessionStorage.getItem(CHAVE_AVISADAS)) || 0 } catch { /* sem storage */ }
    // Leu algumas: o próximo aviso conta a partir do número atual
    if (respostas < avisadas) {
      try { sessionStorage.setItem(CHAVE_AVISADAS, String(respostas)) } catch { /* sem storage */ }
      return
    }
    if (respostas === 0 || respostas === avisadas || naPaginaSugestoes) return
    try { sessionStorage.setItem(CHAVE_AVISADAS, String(respostas)) } catch { /* sem storage */ }

    toast(
      (t) => (
        <span className="flex items-center gap-3 text-sm">
          <MessageSquareReply className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <span>
            {respostas === 1
              ? 'A OonSystems respondeu 1 sugestão sua.'
              : `A OonSystems respondeu ${respostas} sugestões suas.`}{' '}
            <button
              type="button"
              className="font-semibold text-primary underline-offset-2 hover:underline"
              onClick={() => {
                toast.dismiss(t.id)
                navegar.current('/sistema/sugestoes')
              }}
            >
              Ver respostas
            </button>
          </span>
        </span>
      ),
      { id: 'sugestoes-respondidas', duration: 10000 },
    )
  }, [respostas, naPaginaSugestoes])
}
