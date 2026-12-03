import { UtensilsCrossed } from 'lucide-react'
import { MODALIDADES, type Modalidade } from '@/features/modalidade/modalidade'

/** Selo discreto da modalidade Food (convencional não mostra nada) */
export function SeloModalidade({ modalidade }: { modalidade: Modalidade }) {
  if (modalidade !== 'food') return null
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning-foreground"
      title={MODALIDADES.food.descricao}
    >
      <UtensilsCrossed className="h-3 w-3" aria-hidden="true" /> {MODALIDADES.food.rotulo}
    </span>
  )
}
