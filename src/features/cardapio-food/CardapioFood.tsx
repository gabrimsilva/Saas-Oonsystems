/**
 * Cardápio digital do plano Food: só o desenho da página pública. Dados,
 * regras, modais, sacola e checkout continuam na CatalogoPage, iguais aos
 * do catálogo convencional.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Bike, Clock, Info, Package, Search, ShoppingBag, Store, X } from 'lucide-react'
import type { ProdutoCatalogo } from '@/components/delivery/CatalogoProdutoCard'
import { normalizarBusca } from '@/components/catalogo/BuscaCatalogo'
import { formatarReais } from '@/components/catalogo/precos'
import type { CategoriaSupabase } from '@/services'
import type { TipoVenda } from '@/services/lojaOnlineService'
import type { ConfigDeliveryPublica } from '@/features/delivery/delivery'
import { cn } from '@/lib/utils'
import CardPratoFood, { FotoPrato, situacaoDoPrato } from './CardPratoFood'
import { iconeDaCategoria } from './categoriaIcone'
import { resumoHorario } from './horario'

export const BANNER_PADRAO_FOOD = '/food/banner-padrao.svg'
const FONTE_ID = 'fonte-cardapio-food'

interface Props {
  nome: string
  logoUrl: string
  bannerUrl: string
  horarioJson: string
  delivery: ConfigDeliveryPublica | null
  categorias: CategoriaSupabase[]
  produtos: ProdutoCatalogo[]
  vendasPorProduto: Map<string, number>
  /** Com pedidos ativos: preços e sacola */
  modoVenda?: TipoVenda
  loading: boolean
  erro: string | null
  linkMeusPedidos: string | null
  sacola: { quantidade: number; total: number } | null
  onAbrirSacola: () => void
  onAbrirDetalhes: (produto: ProdutoCatalogo) => void
  onAbrirInfo: () => void
}

/** Fonte dos títulos só nas páginas Food (o painel e o catálogo convencional não baixam) */
function useFonteFood() {
  // Paleta do cardápio (index.css, html[data-cardapio="food"]): página e janelas
  useEffect(() => {
    document.documentElement.setAttribute('data-cardapio', 'food')
    return () => document.documentElement.removeAttribute('data-cardapio')
  }, [])
  useEffect(() => {
    if (document.getElementById(FONTE_ID)) return
    const link = document.createElement('link')
    link.id = FONTE_ID
    link.rel = 'stylesheet'
    link.href = 'https://fonts.googleapis.com/css2?family=Outfit:wght@500;600;700&display=swap'
    document.head.appendChild(link)
  }, [])
}

function useMinuto() {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 60_000)
    return () => clearInterval(t)
  }, [])
  return agora
}

export default function CardapioFood(props: Props) {
  const { nome, logoUrl, bannerUrl, horarioJson, delivery, categorias, produtos, vendasPorProduto, modoVenda, loading, erro } = props
  useFonteFood()
  const agora = useMinuto()
  const [termo, setTermo] = useState('')
  const [ativa, setAtiva] = useState<string | null>(null)
  const barraRef = useRef<HTMLDivElement>(null)
  const abasRef = useRef<HTMLDivElement>(null)

  const busca = normalizarBusca(termo)
  const secoes = useMemo(() => {
    const visiveis = busca ? produtos.filter((p) => normalizarBusca(`${p.nome} ${p.descricao ?? ''}`).includes(busca)) : produtos
    return categorias
      .map((c) => ({ categoria: c, itens: visiveis.filter((p) => p.categoria.toLowerCase() === c.nome.toLowerCase()) }))
      .filter((s) => s.itens.length > 0)
  }, [categorias, produtos, busca])

  const maisPedidos = useMemo(() => {
    if (busca) return []
    const lista = produtos
      .filter((p) => (vendasPorProduto.get(p.id) ?? 0) > 0 && !situacaoDoPrato(p, modoVenda).esgotado)
      .sort((a, b) => (vendasPorProduto.get(b.id) ?? 0) - (vendasPorProduto.get(a.id) ?? 0))
      .slice(0, 8)
    return lista.length >= 3 ? lista : []
  }, [produtos, vendasPorProduto, modoVenda, busca])

  // Aba ativa acompanha a rolagem
  useEffect(() => {
    if (secoes.length === 0) return
    const alturaBarra = barraRef.current?.offsetHeight ?? 120
    const obs = new IntersectionObserver(
      (entradas) => {
        const visivel = entradas.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (visivel) setAtiva(visivel.target.id.replace('secao-', ''))
      },
      { rootMargin: `-${alturaBarra + 8}px 0px -60% 0px` },
    )
    secoes.forEach((s) => {
      const el = document.getElementById(`secao-${s.categoria.id}`)
      if (el) obs.observe(el)
    })
    return () => obs.disconnect()
  }, [secoes])

  useEffect(() => {
    if (!ativa || !abasRef.current) return
    const aba = abasRef.current.querySelector<HTMLElement>(`[data-aba="${ativa}"]`)
    if (aba) abasRef.current.scrollTo({ left: aba.offsetLeft - 16, behavior: 'smooth' })
  }, [ativa])

  const irPara = (id: string) => {
    const el = document.getElementById(`secao-${id}`)
    if (!el) return
    const topo = el.getBoundingClientRect().top + window.scrollY - (barraRef.current?.offsetHeight ?? 0) - 8
    window.scrollTo({ top: topo, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    setAtiva(id)
  }

  // Aberto/fechado: o Delivery (servidor) manda quando existe; senão a grade de horários
  const resumo = resumoHorario(horarioJson, agora)
  const pausado = !!delivery?.pausado
  const aberto = delivery ? delivery.aberto_agora && !pausado : resumo?.aberto ?? null
  const detalhe = resumo && aberto !== null && resumo.aberto === aberto ? resumo.detalhe : null

  const chips: Array<{ Icone: typeof Bike; texto: string }> = []
  if (delivery && modoVenda) {
    if (delivery.aceita_entrega) {
      const menorBairro = delivery.bairros.length ? Math.min(...delivery.bairros.map((b) => b.taxa)) : null
      const taxa = delivery.tipo_taxa === 'fixa' ? delivery.taxa_fixa : menorBairro
      chips.push({
        Icone: Bike,
        texto: taxa === null ? 'Entrega' : taxa === 0 ? 'Entrega grátis' : delivery.tipo_taxa === 'fixa' ? `Entrega ${formatarReais(taxa)}` : `Entrega a partir de ${formatarReais(taxa)}`,
      })
      if (delivery.previsao_entrega_min) chips.push({ Icone: Clock, texto: `${delivery.previsao_entrega_min}–${delivery.previsao_entrega_min + 10} min` })
    }
    if (delivery.aceita_retirada) chips.push({ Icone: Store, texto: 'Retirada no local' })
    if (delivery.aceita_entrega && delivery.pedido_minimo_entrega > 0) {
      chips.push({ Icone: ShoppingBag, texto: `Pedido mín. ${formatarReais(delivery.pedido_minimo_entrega)}` })
    }
  }

  const iniciais = nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?'

  return (
    <div className="cardapio-food relative flex-1">
      {/* Banner: o da loja (Configurações › Visuais) ou o padrão do Food */}
      <div className="relative h-40 w-full overflow-hidden bg-primary sm:h-56 lg:h-72">
        <img
          src={bannerUrl || BANNER_PADRAO_FOOD}
          alt=""
          className="size-full object-cover"
          onError={(e) => {
            const img = e.target as HTMLImageElement
            if (!img.src.endsWith(BANNER_PADRAO_FOOD)) img.src = BANNER_PADRAO_FOOD
          }}
        />
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/25 to-transparent" aria-hidden="true" />
      </div>

      {/* Cartão da loja */}
      <div className="relative z-[1] mx-auto max-w-5xl px-4">
        <section className="-mt-12 rounded-2xl border border-border bg-card p-4 shadow-md sm:p-5">
          <div className="flex items-start gap-3 sm:gap-4">
            <div className="-mt-10 size-16 shrink-0 overflow-hidden rounded-full border-4 border-card bg-primary shadow-md sm:-mt-12 sm:size-20">
              {logoUrl ? (
                <img src={logoUrl} alt="" className="size-full object-cover bg-card" />
              ) : (
                <span className="font-food flex size-full items-center justify-center text-xl font-bold text-primary-foreground">{iniciais}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="font-food text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl">{nome}</h1>
              {pausado ? (
                <p className="mt-1 text-sm font-semibold text-warning-foreground">
                  Pausado no momento{delivery?.mensagem_pausa ? ` · ${delivery.mensagem_pausa}` : ''}
                </p>
              ) : aberto !== null ? (
                <p className={cn('mt-1 flex items-center gap-2 text-sm font-semibold', aberto ? 'text-success' : 'text-destructive')}>
                  <span className={cn('size-2 rounded-full', aberto ? 'bg-success animate-pulse motion-reduce:animate-none' : 'bg-destructive')} aria-hidden="true" />
                  {aberto ? 'Aberto agora' : 'Fechado'}
                  {detalhe && <span className="font-normal text-muted-foreground">· {detalhe}</span>}
                </p>
              ) : null}
            </div>
          </div>

          {chips.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {chips.map(({ Icone, texto }) => (
                <li key={texto} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-primary/10 px-3 py-1 text-[13px] text-foreground">
                  <Icone className="size-3.5 text-primary" aria-hidden="true" />
                  {texto}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-border pt-3">
            <button type="button" onClick={props.onAbrirInfo} className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-primary hover:underline cursor-pointer">
              <Info className="size-4" aria-hidden="true" /> Informações da loja
            </button>
            {props.linkMeusPedidos && (
              <a href={props.linkMeusPedidos} className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                <Package className="size-4" aria-hidden="true" /> Meus pedidos
              </a>
            )}
          </div>
        </section>
      </div>

      {/* Busca e categorias (fixas no topo) */}
      <div ref={barraRef} className="sticky top-0 z-20 mt-4 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto max-w-5xl px-4 pt-3">
          <label className="relative block">
            <span className="sr-only">Buscar no cardápio</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              placeholder="Buscar no cardápio"
              className="h-11 w-full rounded-xl border border-input bg-card pl-10 pr-10 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring [&::-webkit-search-cancel-button]:hidden"
            />
            {termo && (
              <button type="button" onClick={() => setTermo('')} aria-label="Limpar busca" className="absolute right-1.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground cursor-pointer">
                <X className="size-4" />
              </button>
            )}
          </label>
          <nav ref={abasRef} aria-label="Categorias do cardápio" className="sem-barra -mx-4 mt-1 flex gap-1 overflow-x-auto px-4">
            {secoes.map(({ categoria }) => {
              const Icone = iconeDaCategoria(categoria.nome)
              const atual = ativa === categoria.id
              return (
                <button
                  key={categoria.id}
                  type="button"
                  data-aba={categoria.id}
                  onClick={() => irPara(categoria.id)}
                  aria-current={atual ? 'true' : undefined}
                  className={cn(
                    'flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-[3px] px-3 pb-3 pt-2.5 text-sm font-semibold transition-colors cursor-pointer',
                    atual ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icone className={cn('size-[18px]', atual && 'text-primary')} aria-hidden="true" />
                  {categoria.nome}
                </button>
              )
            })}
          </nav>
        </div>
      </div>

      <main className="relative z-[1] mx-auto max-w-5xl space-y-5 px-4 py-5">
        {erro && <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-center text-destructive">{erro}</p>}

        {loading && (
          <div className="space-y-3 rounded-2xl border border-border bg-card p-4" aria-label="Carregando cardápio">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="flex gap-3 py-2">
                <div className="flex-1 space-y-2"><div className="h-4 w-2/3 animate-pulse rounded bg-muted" /><div className="h-3 w-full animate-pulse rounded bg-muted" /><div className="h-4 w-20 animate-pulse rounded bg-muted" /></div>
                <div className="size-24 animate-pulse rounded-xl bg-muted" />
              </div>
            ))}
          </div>
        )}

        {!loading && maisPedidos.length > 0 && (
          <section aria-labelledby="mais-pedidos">
            <h2 id="mais-pedidos" className="font-food mb-3 text-xl font-bold tracking-tight text-foreground sm:text-2xl">Mais pedidos</h2>
            <div className="sem-barra -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1">
              {maisPedidos.map((p) => {
                const { preco } = situacaoDoPrato(p, modoVenda)
                return (
                  <button key={p.id} type="button" onClick={() => props.onAbrirDetalhes(p)}
                    className="w-40 shrink-0 snap-start overflow-hidden rounded-2xl border border-border bg-card text-left shadow-xs transition-transform hover:-translate-y-0.5 cursor-pointer sm:w-48">
                    <FotoPrato produto={p} className="h-28 w-full sm:h-32" />
                    <div className="p-3">
                      <p className="font-food line-clamp-2 text-[15px] font-semibold leading-tight text-foreground">{p.nome}</p>
                      {preco !== null && (
                        <p className="mt-1 whitespace-nowrap text-sm">
                          {p.pizza && <span className="text-xs text-muted-foreground">a partir de </span>}
                          <span className="font-food font-semibold text-primary">{formatarReais(preco)}</span>
                        </p>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {!loading && secoes.map(({ categoria, itens }) => (
          <section key={categoria.id} id={`secao-${categoria.id}`} aria-labelledby={`titulo-${categoria.id}`} className="scroll-mt-40">
            <h2 id={`titulo-${categoria.id}`} className="font-food mb-2 text-xl font-bold tracking-tight text-foreground sm:text-2xl">{categoria.nome}</h2>
            <div className="grid md:grid-cols-2 md:gap-x-10">
              {itens.map((p) => (
                <div key={p.id} className="border-b border-border last:border-b-0 md:[&:nth-last-child(2):nth-child(odd)]:border-b-0">
                  <CardPratoFood produto={p} modoVenda={modoVenda} onAbrir={props.onAbrirDetalhes} />
                </div>
              ))}
            </div>
          </section>
        ))}

        {!loading && secoes.length === 0 && (
          <p className="py-12 text-center text-muted-foreground">
            {busca ? `Nada encontrado para "${termo.trim()}".` : 'O cardápio ainda não tem itens.'}
          </p>
        )}
      </main>

      {/* Sacola */}
      {props.sacola && props.sacola.quantidade > 0 && (
        <>
          <div className="h-20" aria-hidden="true" />
          <button
            type="button"
            onClick={props.onAbrirSacola}
            className="fixed inset-x-4 bottom-4 z-40 mx-auto flex h-14 max-w-md items-center gap-3 rounded-2xl bg-primary px-4 text-primary-foreground shadow-xl transition-transform hover:bg-primary-hover active:scale-[.98] cursor-pointer"
            aria-label={`Ver sacola com ${props.sacola.quantidade} itens`}
          >
            <ShoppingBag className="size-5" aria-hidden="true" />
            <span className="font-semibold">Ver sacola</span>
            <span className="rounded-md bg-white/20 px-2 py-0.5 text-sm font-semibold tabular-nums">{props.sacola.quantidade}</span>
            <span className="font-food ml-auto text-lg font-semibold whitespace-nowrap">{formatarReais(props.sacola.total)}</span>
          </button>
        </>
      )}
    </div>
  )
}
