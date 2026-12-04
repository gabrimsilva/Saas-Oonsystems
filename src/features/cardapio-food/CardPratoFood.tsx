import { memo } from 'react'
import { Plus } from 'lucide-react'
import type { ProdutoCatalogo } from '@/components/delivery/CatalogoProdutoCard'
import { formatarReais, precoAnterior, precoUnitario } from '@/components/catalogo/precos'
import type { TipoVenda } from '@/services/lojaOnlineService'
import { cn } from '@/lib/utils'
import { iconeDaCategoria } from './categoriaIcone'

export const SEM_FOTO = '/placeholder-food.svg'

/** Mesmas regras do card convencional: preço só com pedidos ativos e produto sem saldo apagado */
export function situacaoDoPrato(produto: ProdutoCatalogo, modoVenda?: TipoVenda) {
  const preco = modoVenda ? precoUnitario(produto, modoVenda) : null
  const anterior = modoVenda ? precoAnterior(produto, modoVenda) : null
  const esgotado = !!modoVenda && produto.controlaEstoque !== false && (produto.quantidadeEstoque ?? 1) <= 0
  const indisponivel = !!produto.requiresStock && (produto.quantidadeEstoque === 0 || !produto.estoqueDisponivel)
  return { preco, anterior, esgotado: esgotado || indisponivel }
}

export function FotoPrato({ produto, className }: { produto: ProdutoCatalogo; className?: string }) {
  if (!produto.urlImagem || produto.urlImagem === SEM_FOTO) {
    const Icone = iconeDaCategoria(produto.categoria)
    return (
      <div className={cn('flex items-center justify-center bg-primary/10 text-primary', className)} aria-hidden="true">
        <Icone className="size-1/3" strokeWidth={1.6} />
      </div>
    )
  }
  return (
    <img
      src={produto.urlImagem}
      alt=""
      loading="lazy"
      decoding="async"
      className={cn('object-cover bg-muted', className)}
      onError={(e) => { (e.target as HTMLImageElement).src = SEM_FOTO }}
    />
  )
}

interface Props {
  produto: ProdutoCatalogo
  modoVenda?: TipoVenda
  onAbrir: (produto: ProdutoCatalogo) => void
}

function CardPratoFood({ produto, modoVenda, onAbrir }: Props) {
  const { preco, anterior, esgotado } = situacaoDoPrato(produto, modoVenda)
  const acao = produto.pizza ? 'Montar pizza' : produto.combo ? 'Montar combo' : 'Ver detalhes'

  return (
    <button
      type="button"
      onClick={() => onAbrir(produto)}
      aria-label={`${produto.nome}. ${acao}`}
      className={cn(
        'group flex w-full gap-3 py-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg',
        esgotado && 'opacity-60',
      )}
    >
      <div className="min-w-0 flex-1">
        <h3 className="font-food text-[17px] font-semibold leading-tight text-foreground">{produto.nome}</h3>
        {produto.descricao && (
          <p className="mt-1 line-clamp-2 text-sm leading-snug text-muted-foreground">{produto.descricao}</p>
        )}
        <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
          {esgotado ? (
            <span className="text-sm font-semibold text-muted-foreground">Esgotado</span>
          ) : preco !== null ? (
            <>
              {produto.pizza && <span className="text-xs text-muted-foreground">a partir de</span>}
              <span className="font-food text-[17px] font-semibold text-foreground whitespace-nowrap">{formatarReais(preco)}</span>
              {anterior !== null && (
                <span className="text-sm text-muted-foreground line-through whitespace-nowrap">{formatarReais(anterior)}</span>
              )}
            </>
          ) : (
            <span className="text-sm font-medium text-primary">{acao}</span>
          )}
        </div>
      </div>
      <div className="relative size-24 shrink-0 sm:size-28">
        <FotoPrato produto={produto} className={cn('size-full rounded-xl', esgotado && 'grayscale')} />
        {preco !== null && !esgotado && (
          <span
            aria-hidden="true"
            className="absolute -bottom-1.5 -right-1.5 flex size-9 items-center justify-center rounded-full border-[3px] border-card bg-primary text-primary-foreground shadow-md transition-transform group-hover:scale-105 group-active:scale-95"
          >
            <Plus className="size-5" strokeWidth={2.6} />
          </span>
        )}
      </div>
    </button>
  )
}

export default memo(CardPratoFood)
