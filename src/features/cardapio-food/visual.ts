/**
 * Classes do visual Food nas janelas abertas pelo cardápio (produto, pizza,
 * combo). Só entram quando a janela recebe `food`: PDV, comandas e o
 * catálogo convencional ficam como estão.
 */

/** Dialog: no celular vira painel que sobe do rodapé, com cantos arredondados em cima */
export const JANELA_FOOD =
  'max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:translate-x-0 max-sm:translate-y-0 max-sm:w-full max-sm:max-w-full max-sm:rounded-t-3xl max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:data-[state=open]:slide-in-from-bottom-8 [&>button:last-child]:z-10 [&>button:last-child]:rounded-full [&>button:last-child]:bg-card/95 [&>button:last-child]:p-2 [&>button:last-child]:text-foreground [&>button:last-child]:shadow-md'

/** AlertDialog (janela do produto): no celular ele ocupa a tela toda; no Food, painel até 92% da altura */
export const ALERTA_FOOD =
  'max-md:!top-auto max-md:!bottom-0 max-md:!h-auto max-md:!max-h-[92dvh] max-md:!rounded-t-3xl max-md:!rounded-b-none max-md:data-[state=open]:slide-in-from-bottom-8'
