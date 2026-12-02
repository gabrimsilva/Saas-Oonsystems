/**
 * Botão flutuante da caixa de sugestões (canto inferior direito do painel).
 * Abre direto o formulário; depois de enviar, oferece ir para "Sugestões".
 */

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lightbulb } from 'lucide-react'
import toast from 'react-hot-toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import ModalNovaSugestao from './ModalNovaSugestao'

export default function BotaoSugestao() {
  const [aberto, setAberto] = useState(false)
  const navigate = useNavigate()

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => setAberto(true)}
            className="fixed bottom-5 right-5 z-40 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-[transform,box-shadow] hover:scale-105 hover:shadow-xl focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 print:hidden"
            aria-label="Caixa de sugestões: enviar uma sugestão"
          >
            <Lightbulb className="size-5" aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="left" sideOffset={8}>Enviar uma sugestão</TooltipContent>
      </Tooltip>

      <ModalNovaSugestao
        aberto={aberto}
        onFechar={() => setAberto(false)}
        onEnviada={() =>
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
        }
      />
    </>
  )
}
