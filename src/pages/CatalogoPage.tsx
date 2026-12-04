import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import toast from "react-hot-toast"
import Footer from "@/components/Footer"
import FiltroCategorias from "@/components/delivery/FiltroCategorias"
import BotaoVoltarTopo from "@/components/delivery/BotaoVoltarTopo"
import CatalogoProdutoCard, { type ProdutoCatalogo } from "@/components/delivery/CatalogoProdutoCard"
import CatalogoProdutoModal from "@/components/CatalogoProdutoModal"
import ModalInformacoesEstabelecimento from "@/components/ModalInformacoesEstabelecimento"
import LojaStatusBadge from "@/components/LojaStatusBadge"
import { ProdutoCardSkeletonGrid } from "@/components/skeletons/ProdutoCardSkeleton"
import CarrinhoCatalogoSheet from "@/components/catalogo/CarrinhoCatalogoSheet"
import SeletorModoVenda from "@/components/catalogo/SeletorModoVenda"
import BuscaCatalogo, { normalizarBusca } from "@/components/catalogo/BuscaCatalogo"
import OrdenacaoCatalogo, { ordenarProdutos, type Ordenacao } from "@/components/catalogo/OrdenacaoCatalogo"
import { useFlipAnimation } from "@/hooks/useFlipAnimation"
import { formatarReais, precoUnitario } from "@/components/catalogo/precos"
import { configuracaoService, supabase, type CategoriaSupabase } from "@/services"
import {
  lojaOnlineService,
  CONFIG_PUBLICA_PADRAO,
  type ConfigCatalogoPublica,
  type FormaPagamentoPedido
} from "@/services/lojaOnlineService"
import { useEstabelecimentoPublico } from "@/contexts/EstabelecimentoPublicoContext"
import { useCarrinhoCatalogo, chaveItem, type ItemCarrinhoCatalogo } from "@/hooks/useCarrinhoCatalogo"
import { complementosService } from '@/features/complementos/complementosService'
import { adicionalDe, type EntradaComplementos, type MapaComplementos } from '@/features/complementos/complementos'
import { Info, Package, ShoppingCart } from "lucide-react"
import { chaveTelefoneLoja } from '@/services/tenant'
import MontarPizzaModal from '@/features/pizzaria/MontarPizzaModal'
import { precoAPartirDe, precoDaMontagem, type CardapioPizza, type MontagemPizza } from '@/features/pizzaria/montagem'
import type { ConfigDeliveryPublica } from '@/features/delivery/delivery'
import MontarComboModal from '@/features/pizzaria/MontarComboModal'
import type { ComboCardapio, EntradaCombo } from '@/features/pizzaria/combos'
import CardapioFood from '@/features/cardapio-food/CardapioFood'

const FORMAS_NA_ENTREGA: FormaPagamentoPedido[] = ['pix', 'dinheiro', 'cartao_debito', 'cartao_credito']

/** Formas aceitas na retirada/entrega a partir de `metodos_pagamento` (sem configuração: todas) */
function formasNaEntrega(metodosPagamento: string | undefined): FormaPagamentoPedido[] {
  try {
    const lista = JSON.parse(metodosPagamento ?? '')
    if (Array.isArray(lista)) {
      const aceitas = FORMAS_NA_ENTREGA.filter(f => lista.includes(f))
      if (aceitas.length > 0) return aceitas
    }
  } catch {
    /* sem configuração */
  }
  return FORMAS_NA_ENTREGA
}

export default function CatalogoPage() {
  const { estabelecimento } = useEstabelecimentoPublico()
  const estabelecimentoId = estabelecimento?.id ?? null
  const [lojaConfig, setLojaConfig] = useState<ConfigCatalogoPublica>(CONFIG_PUBLICA_PADRAO)
  // O desenho (convencional ou cardápio Food) só é escolhido depois de saber o tipo da loja
  const [modalidadeConhecida, setModalidadeConhecida] = useState(false)
  const food = lojaConfig.modalidade === 'food'
  const noCarrinho = food ? 'à sacola' : 'ao carrinho'
  const [formasEntrega, setFormasEntrega] = useState<FormaPagamentoPedido[]>(FORMAS_NA_ENTREGA)
  const [carrinhoAberto, setCarrinhoAberto] = useState(false)
  const carrinho = useCarrinhoCatalogo(estabelecimentoId)
  const pedidosAtivos = lojaConfig.pedidos_ativos
  const modo = pedidosAtivos && lojaConfig.atacado_ativo ? carrinho.modo : 'varejo'
  const [produtos, setProdutos] = useState<ProdutoCatalogo[]>([])
  const [categorias, setCategorias] = useState<CategoriaSupabase[]>([])
  const [categoriaAtiva, setCategoriaAtiva] = useState('todos')
  const [termoBusca, setTermoBusca] = useState('')
  const [ordenacao, setOrdenacao] = useState<Ordenacao>('mais-vendidos')
  const [vendasPorProduto, setVendasPorProduto] = useState<Map<string, number>>(new Map())
  const gradeRef = useRef<HTMLDivElement>(null)
  const capturarPosicoes = useFlipAnimation(gradeRef, ordenacao)
  const [configuracao, setConfiguracao] = useState({
    nomeEstabelecimento: '',
    logoUrl: '',
    bannerUrl: '',
    telefone: '',
    email: '',
    horarioFuncionamento: ''
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [modalDetalhesAberto, setModalDetalhesAberto] = useState(false)
  const [modalInfoAberto, setModalInfoAberto] = useState(false)
  const [produtoSelecionado, setProdutoSelecionado] = useState<ProdutoCatalogo | null>(null)
  // Pizzaria (módulo opcional): cardápio de pizzas e a pizza sendo montada/editada
  const [cardapioPizza, setCardapioPizza] = useState<CardapioPizza | null>(null)
  // Delivery (módulo do Food): entrega/retirada, taxa, horário
  const [delivery, setDelivery] = useState<ConfigDeliveryPublica | null>(null)
  // Combos fechados (módulo Pizzaria)
  const [combos, setCombos] = useState<ComboCardapio[]>([])
  const [montandoCombo, setMontandoCombo] = useState<{ combo: ComboCardapio; inicial?: EntradaCombo; chave?: string; quantidade?: number } | null>(null)
  // Complementos (módulo opcional): null = loja sem o módulo
  const [complementosPorProduto, setComplementosPorProduto] = useState<MapaComplementos | null>(null)
  // Item do carrinho sendo editado pelo modal do produto (complementos)
  const [editandoItem, setEditandoItem] = useState<{ chave: string; edicao: { varianteId: string | null; quantidade: number; complementos: EntradaComplementos | null } } | null>(null)
  const [montando, setMontando] = useState<{ produto: ProdutoCatalogo; inicial?: { montagem: MontagemPizza; quantidade: number }; chave?: string } | null>(null)

  // Carregar dados iniciais
  useEffect(() => {
    if (estabelecimentoId) carregarDados(estabelecimentoId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estabelecimentoId])

  const carregarDados = async (estabId: string) => {
    try {
      setLoading(true)
      setError(null)

      // Configuração pública primeiro (é rápida): define o desenho da página
      const configPromise = lojaOnlineService.buscarConfigPublica(estabId)
      configPromise.then(cfg => { setLojaConfig(cfg); setModalidadeConhecida(true) })

      // O visitante enxerga produtos e categorias de todas as lojas: filtrar
      // sempre pela loja do slug.
      const [produtosResult, categoriasResult, estoque, configLoja, configsMap, vendidosResult, cardapio, configDelivery, listaCombos, mapaComplementos] = await Promise.all([
        // Colunas explícitas: o visitante não tem acesso ao custo
        supabase
          .from('produtos')
          .select('id, nome, descricao, preco, preco_promocional, preco_online, preco_atacado, categoria_nome, imagem_path, requires_stock, ativo, tipo')
          .eq('estabelecimento_id', estabId)
          .eq('ativo', true)
          .order('categoria_nome', { ascending: true })
          .order('nome', { ascending: true }),
        supabase
          .from('categorias')
          .select('*')
          .eq('estabelecimento_id', estabId)
          .eq('ativa', true)
          // Mesma ordem definida em Catálogo e estoque > Categorias
          .order('ordem', { ascending: true, nullsFirst: false })
          .order('nome', { ascending: true }),
        lojaOnlineService.buscarEstoquePublico(estabId),
        configPromise,
        configuracaoService.buscarMultiplas([
          'nome_estabelecimento',
          'logo_url',
          'banner_url',
          'telefone',
          'email',
          'horario_funcionamento',
          'metodos_pagamento'
        ]),
        // "Mais vendidos": só a quantidade vendida por produto desta loja
        supabase.rpc('catalogo_mais_vendidos', { p_estabelecimento_id: estabId }),
        lojaOnlineService.buscarCardapioPizza(estabId),
        lojaOnlineService.buscarDelivery(estabId),
        lojaOnlineService.buscarCombos(estabId),
        complementosService.buscarDoCardapio(estabId)
      ])
      setComplementosPorProduto(mapaComplementos)

      if (produtosResult.error) throw produtosResult.error
      if (categoriasResult.error) throw categoriasResult.error
      if (vendidosResult.error) console.warn('Erro ao buscar mais vendidos:', vendidosResult.error)
      setVendasPorProduto(new Map(
        ((vendidosResult.data as Array<{ produto_id: string; quantidade: number }> | null) || [])
          .map(v => [v.produto_id, Number(v.quantidade) || 0])
      ))

      // Saldo e variantes por produto
      const estoquePorProduto = new Map<string, { quantidade: number; variantes: Array<{ id: string; nome: string; quantidade: number }> }>()
      estoque.forEach(linha => {
        const atual = estoquePorProduto.get(linha.produto_id) ?? { quantidade: linha.quantidade, variantes: [] }
        if (linha.variante_id) {
          atual.variantes.push({
            id: linha.variante_id,
            nome: linha.variante_nome || 'Opção',
            quantidade: Math.max(linha.variante_quantidade, 0)
          })
        }
        estoquePorProduto.set(linha.produto_id, atual)
      })

      // Converter produtos para formato do catálogo
      const produtosCatalogo: ProdutoCatalogo[] = (produtosResult.data || []).flatMap((p): ProdutoCatalogo[] => {
        // Linha de pizza: só com o módulo ligado e algum sabor à venda; preço "a partir de"
        if (p.tipo === 'pizza') {
          const aPartirDe = cardapio?.linhas.some(l => l.produto_id === p.id) ? precoAPartirDe(cardapio, p.id) : null
          if (aPartirDe === null) return []
          return [{
            id: p.id,
            nome: p.nome,
            descricao: p.descricao || '',
            preco: aPartirDe,
            precoOnline: null,
            precoAtacado: null,
            categoria: p.categoria_nome || 'Pizzas',
            urlImagem: p.imagem_path || '/placeholder-food.svg',
            estoqueDisponivel: true,
            controlaEstoque: false,
            pizza: true,
          }]
        }
        const estoqueProduto = estoquePorProduto.get(p.id)
        // Mesma regra do servidor: sem item de estoque ou requires_stock = false não controla
        const controlaEstoque = p.requires_stock !== false && !!estoqueProduto
        const saldo = Math.max(estoqueProduto?.quantidade ?? 0, 0)
        return [{
          id: p.id,
          nome: p.nome,
          descricao: p.descricao || '',
          preco: Number(p.preco),
          precoPromocional: p.preco_promocional != null ? Number(p.preco_promocional) : undefined,
          precoOnline: p.preco_online != null ? Number(p.preco_online) : null,
          precoAtacado: p.preco_atacado != null ? Number(p.preco_atacado) : null,
          categoria: p.categoria_nome || 'Outros',
          urlImagem: p.imagem_path || '/placeholder-food.svg',
          estoqueDisponivel: controlaEstoque ? saldo > 0 : true,
          quantidadeEstoque: controlaEstoque ? saldo : undefined,
          requiresStock: controlaEstoque,
          controlaEstoque,
          variantes: estoqueProduto?.variantes.length ? estoqueProduto.variantes : undefined
        }]
      })

      setCardapioPizza(cardapio)
      setDelivery(configDelivery)
      setCombos(listaCombos)
      // Combos entram na vitrine como cards de preço fixo
      produtosCatalogo.push(...listaCombos.map((c): ProdutoCatalogo => ({
        id: c.id,
        nome: c.nome,
        descricao: c.descricao || '',
        preco: c.preco,
        precoOnline: null,
        precoAtacado: null,
        categoria: 'Combos',
        urlImagem: c.imagem || '/placeholder-food.svg',
        estoqueDisponivel: true,
        controlaEstoque: false,
        combo: true,
      })))
      setProdutos(produtosCatalogo)
      setCategorias(categoriasResult.data || [])
      setLojaConfig(configLoja)
      setFormasEntrega(formasNaEntrega(configsMap.get('metodos_pagamento')?.valor))
      carrinho.manterApenas(new Set(produtosCatalogo.map(p => p.id)))

      // Configurações
      const telefone = configsMap.get('telefone')?.valor || ''
      if (telefone.trim() !== '') {
        localStorage.setItem(chaveTelefoneLoja(), telefone)
      }

      setConfiguracao({
        nomeEstabelecimento: configsMap.get('nome_estabelecimento')?.valor || estabelecimento?.nome || '',
        logoUrl: configsMap.get('logo_url')?.valor || '',
        bannerUrl: configsMap.get('banner_url')?.valor || '',
        telefone,
        email: configsMap.get('email')?.valor || '',
        horarioFuncionamento: configsMap.get('horario_funcionamento')?.valor || ''
      })
    } catch (err) {
      console.error('Erro ao carregar catálogo:', err)
      setError('Erro ao carregar o catálogo. Tente novamente mais tarde.')
    } finally {
      setLoading(false)
    }
  }

  const handleAbrirDetalhes = useCallback((produto: ProdutoCatalogo) => {
    if (produto.pizza) {
      setMontando({ produto })
      return
    }
    if (produto.combo) {
      const combo = combos.find(c => c.id === produto.id)
      if (combo) setMontandoCombo({ combo })
      return
    }
    setProdutoSelecionado(produto)
    setModalDetalhesAberto(true)
  }, [combos])

  const handleFecharModal = () => {
    setModalDetalhesAberto(false)
    setProdutoSelecionado(null)
    setEditandoItem(null)
  }

  // ---- Pedidos online (carrinho) ----
  const produtosPorId = useMemo(() => new Map(produtos.map(p => [p.id, p])), [produtos])

  const totalCarrinho = useMemo(
    () =>
      carrinho.itens.reduce((soma, item) => {
        const produto = produtosPorId.get(item.produtoId)
        if (produto && item.combo) return soma + produto.preco * item.quantidade
        if (produto && item.pizza) {
          return soma + (cardapioPizza ? precoDaMontagem(cardapioPizza, item.produtoId, item.pizza, item.quantidade)?.total ?? 0 : 0)
        }
        if (!produto) return soma
        const grupos = complementosPorProduto?.[item.produtoId] ?? []
        const adicional = item.complementos ? adicionalDe(grupos, item.complementos) : 0
        return soma + (precoUnitario(produto, modo) + adicional) * item.quantidade
      }, 0),
    [carrinho.itens, produtosPorId, modo, cardapioPizza, complementosPorProduto]
  )

  const { adicionar } = carrinho
  const handleAdicionarAoCarrinho = useCallback((item: ItemCarrinhoCatalogo) => {
    if (editandoItem) {
      carrinho.substituir(editandoItem.chave, item)
      setEditandoItem(null)
      toast.success('Item atualizado')
      return
    }
    adicionar(item)
    const produto = produtosPorId.get(item.produtoId)
    toast.success(`${item.quantidade}x ${produto?.nome ?? 'produto'} adicionado ${noCarrinho}`)
  }, [adicionar, produtosPorId, editandoItem, carrinho.substituir, noCarrinho])

  // Estoque: soma todas as linhas do mesmo produto/variante (com complementos diferentes), menos a que está sendo editada
  const quantidadeNoCarrinho = useCallback(
    (varianteId: string | null) => {
      if (!produtoSelecionado) return 0
      return carrinho.itens
        .filter(i => i.produtoId === produtoSelecionado.id && (i.varianteId ?? null) === varianteId && !i.pizza && !i.combo
          && chaveItem(i) !== editandoItem?.chave)
        .reduce((s, i) => s + i.quantidade, 0)
    },
    [carrinho.itens, produtoSelecionado, editandoItem]
  )

  // Busca por nome (sem acento/caixa) + ordenação; a ordem vale também dentro de cada categoria
  const termoNormalizado = normalizarBusca(termoBusca)
  const produtosBuscados = useMemo(() => {
    const encontrados = termoNormalizado
      ? produtos.filter(p => normalizarBusca(p.nome).includes(termoNormalizado))
      : produtos
    return ordenarProdutos(encontrados, ordenacao, modo, vendasPorProduto)
  }, [produtos, termoNormalizado, ordenacao, modo, vendasPorProduto])

  const handleMudarOrdenacao = (nova: Ordenacao) => {
    capturarPosicoes() // guarda onde cada card está para animar até a nova posição
    setOrdenacao(nova)
  }

  // Filtrar produtos por categoria
  const produtosFiltrados = categoriaAtiva === 'todos'
    ? produtosBuscados
    : produtosBuscados.filter(p => {
        // Buscar nome da categoria pelo ID
        const categoria = categorias.find(c => c.id === categoriaAtiva)
        return categoria ? p.categoria.toLowerCase() === categoria.nome.toLowerCase() : false
      })

  // Agrupar produtos por categoria
  const produtosAgrupados = categorias.reduce((acc, cat) => {
    const produtosCategoria = produtosBuscados.filter(p =>
      p.categoria.toLowerCase() === cat.nome.toLowerCase()
    )
    if (produtosCategoria.length > 0) {
      acc.push({
        categoria: cat,
        produtos: produtosCategoria
      })
    }
    return acc
  }, [] as { categoria: CategoriaSupabase; produtos: ProdutoCatalogo[] }[])

  const obterNomeCategoria = (categoriaId: string): string => {
    if (categoriaId === 'todos') return 'Todos os Produtos'
    const cat = categorias.find(c => c.id === categoriaId)
    return cat?.nome || 'Categoria'
  }

  // Até saber o tipo da loja: só o fundo (evita mostrar um desenho e trocar pelo outro)
  if (!modalidadeConhecida && !error) {
    return <div className="min-h-screen bg-muted/50" aria-busy="true" />
  }

  return (
    <div className={food ? "min-h-screen flex flex-col bg-background" : "min-h-screen flex flex-col bg-muted/50"}>
      {food ? (
        <CardapioFood
          nome={configuracao.nomeEstabelecimento || estabelecimento?.nome || ''}
          logoUrl={configuracao.logoUrl}
          bannerUrl={configuracao.bannerUrl}
          horarioJson={configuracao.horarioFuncionamento}
          delivery={delivery}
          categorias={categorias}
          produtos={produtos}
          vendasPorProduto={vendasPorProduto}
          modoVenda={pedidosAtivos ? modo : undefined}
          loading={loading}
          erro={error}
          linkMeusPedidos={pedidosAtivos && estabelecimento ? `/${estabelecimento.slug}/meus-pedidos` : null}
          sacola={pedidosAtivos ? { quantidade: carrinho.quantidadeTotal, total: totalCarrinho } : null}
          onAbrirSacola={() => setCarrinhoAberto(true)}
          onAbrirDetalhes={handleAbrirDetalhes}
          onAbrirInfo={() => setModalInfoAberto(true)}
        />
      ) : (<>
      {/* Banner com controles sobrepostos */}
      {configuracao.bannerUrl && (
        <div className="w-full h-48 md:h-64 bg-primary relative overflow-hidden">
          <img
            src={configuracao.bannerUrl}
            alt="Banner"
            className="w-full h-full object-cover"
            onError={(e) => {
              const target = e.target as HTMLImageElement
              target.style.display = 'none'
            }}
          />

          {/* Controles sobrepostos */}
          <div className="absolute top-4 right-4 flex items-center gap-3">
            <LojaStatusBadge className="bg-card bg-opacity-95 shadow-md" />
            <button
              onClick={() => setModalInfoAberto(true)}
              className="flex items-center gap-2 bg-card bg-opacity-95 px-4 py-2 rounded-full shadow-md text-primary hover:text-primary-hover font-medium transition-colors cursor-pointer text-sm"
            >
              <Info className="h-4 w-4" />
              <span>Mais informações</span>
            </button>
          </div>
        </div>
      )}

      {/* Conteúdo Principal */}
      <main className="flex-1 container mx-auto px-4 py-6 max-w-7xl">
        {error && (
          <div className="bg-destructive/5 border border-destructive/30 rounded-lg p-4 mb-6">
            <p className="text-destructive text-center">{error}</p>
          </div>
        )}

        {/* Acompanhar pedidos feitos pelo catálogo */}
        {pedidosAtivos && estabelecimento && (
          <div className="flex justify-end mb-4">
            <a
              href={`/${estabelecimento.slug}/meus-pedidos`}
              className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-medium text-primary hover:border-primary/40 hover:text-primary-hover transition-colors"
            >
              <Package className="h-4 w-4" />
              Meus pedidos
            </a>
          </div>
        )}

        {/* Varejo / Atacado */}
        {pedidosAtivos && lojaConfig.atacado_ativo && (
          <SeletorModoVenda
            modo={modo}
            onMudar={carrinho.setModo}
            pedidoMinimoAtacado={lojaConfig.atacado_pedido_minimo}
          />
        )}

        {/* Busca por nome */}
        <BuscaCatalogo termo={termoBusca} onTermoChange={setTermoBusca} />

        {/* Filtro de Categorias */}
        <FiltroCategorias
          categorias={categorias}
          categoriaAtiva={categoriaAtiva}
          onCategoriaChange={setCategoriaAtiva}
        />

        {/* Ordenação */}
        <div className="mt-4">
          <OrdenacaoCatalogo valor={ordenacao} onMudar={handleMudarOrdenacao} />
        </div>

        {/* Loading */}
        {loading && <ProdutoCardSkeletonGrid count={6} />}

        <div ref={gradeRef}>

        {/* Grid de Produtos - Visualização por Categoria Ativa */}
        {!loading && categoriaAtiva === 'todos' && (
          <div className="space-y-8 mt-6">
            {produtosAgrupados.map(({ categoria, produtos: produtosCategoria }) => (
              <section key={categoria.id} id={`categoria-${categoria.id}`}>
                <h2 className="text-2xl font-bold text-foreground mb-4 flex items-center gap-2">
                  {categoria.nome}
                  <span className="text-sm font-normal text-muted-foreground">
                    ({produtosCategoria.length} {produtosCategoria.length === 1 ? 'produto' : 'produtos'})
                  </span>
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {produtosCategoria.map(produto => (
                    <div key={produto.id} data-flip-id={produto.id} className="grid">
                      <CatalogoProdutoCard
                        produto={produto}
                        onAbrirDetalhes={handleAbrirDetalhes}
                        modoVenda={pedidosAtivos ? modo : undefined}
                      />
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* Grid de Produtos - Categoria Específica */}
        {!loading && categoriaAtiva !== 'todos' && (
          <div className="mt-6">
            <h2 className="text-2xl font-bold text-foreground mb-4">
              {obterNomeCategoria(categoriaAtiva)}
              <span className="text-sm font-normal text-muted-foreground ml-2">
                ({produtosFiltrados.length} {produtosFiltrados.length === 1 ? 'produto' : 'produtos'})
              </span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {produtosFiltrados.map(produto => (
                <div key={produto.id} data-flip-id={produto.id} className="grid">
                  <CatalogoProdutoCard
                    produto={produto}
                    onAbrirDetalhes={handleAbrirDetalhes}
                    modoVenda={pedidosAtivos ? modo : undefined}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Mensagem vazia */}
        {!loading && produtosFiltrados.length === 0 && (
          <div className="text-center py-12">
            <p className="text-muted-foreground text-lg">
              {termoNormalizado
                ? `Nenhum produto encontrado para "${termoBusca.trim()}".`
                : 'Nenhum produto encontrado nesta categoria.'}
            </p>
          </div>
        )}
        </div>
      </main>
      </>)}

      {/* Footer */}
      <Footer nomeEstabelecimento={configuracao.nomeEstabelecimento} />

      {/* Botão Voltar ao Topo (no Food a sacola fica no rodapé) */}
      {!food && <BotaoVoltarTopo />}

      {/* Modal de Detalhes */}
      <CatalogoProdutoModal
        isOpen={modalDetalhesAberto}
        onClose={handleFecharModal}
        produto={produtoSelecionado}
        whatsapp={configuracao.telefone}
        food={food}
        compra={pedidosAtivos ? {
          modo,
          quantidadeNoCarrinho,
          onAdicionar: handleAdicionarAoCarrinho,
          complementos: complementosPorProduto && produtoSelecionado ? (complementosPorProduto[produtoSelecionado.id] ?? []) : undefined,
          edicao: editandoItem?.edicao,
        } : undefined}
      />

      {/* Montagem de pizza (módulo Pizzaria) */}
      {montando && cardapioPizza && (
        <MontarPizzaModal
          food={food}
          cardapio={cardapioPizza}
          linha={{ id: montando.produto.id, nome: montando.produto.nome, descricao: montando.produto.descricao, imagem: montando.produto.urlImagem !== '/placeholder-food.svg' ? montando.produto.urlImagem : null }}
          inicial={montando.inicial}
          rotuloConfirmar={!pedidosAtivos ? 'Fechar' : montando.chave ? 'Salvar alterações' : food ? 'Adicionar' : 'Adicionar ao carrinho'}
          onFechar={() => setMontando(null)}
          onConfirmar={(pizza, quantidade) => {
            const nome = montando.produto.nome
            const chaveAntiga = montando.chave
            setMontando(null)
            if (!pedidosAtivos) {
              toast('Esta loja não está recebendo pedidos pelo site no momento.')
              return
            }
            const item: ItemCarrinhoCatalogo = { produtoId: montando.produto.id, varianteId: null, varianteNome: null, quantidade, pizza }
            if (chaveAntiga) {
              carrinho.substituir(chaveAntiga, item)
              toast.success('Pizza atualizada')
            } else {
              carrinho.adicionar(item)
              toast.success(`${quantidade}x ${nome} adicionada ${noCarrinho}`)
            }
          }}
        />
      )}

      {/* Montagem de combo fechado (módulo Pizzaria) */}
      {montandoCombo && (
        <MontarComboModal
          food={food}
          combo={montandoCombo.combo}
          cardapio={cardapioPizza}
          inicial={montandoCombo.inicial}
          rotuloConfirmar={!pedidosAtivos ? 'Fechar' : montandoCombo.chave ? 'Salvar alterações' : food ? 'Adicionar' : 'Adicionar ao carrinho'}
          onFechar={() => setMontandoCombo(null)}
          onConfirmar={(entrada) => {
            const { combo, chave, quantidade } = montandoCombo
            setMontandoCombo(null)
            if (!pedidosAtivos) {
              toast('Esta loja não está recebendo pedidos pelo site no momento.')
              return
            }
            const item: ItemCarrinhoCatalogo = { produtoId: combo.id, varianteId: null, varianteNome: null, quantidade: quantidade ?? 1, combo: entrada }
            if (chave) {
              carrinho.substituir(chave, item)
              toast.success('Combo atualizado')
            } else {
              carrinho.adicionar(item)
              toast.success(`${combo.nome} adicionado ${noCarrinho}`)
            }
          }}
        />
      )}

      {/* Carrinho (loja recebendo pedidos pelo catálogo) */}
      {pedidosAtivos && estabelecimento && (
        <>
          {!food && carrinho.quantidadeTotal > 0 && (
            <button
              type="button"
              onClick={() => setCarrinhoAberto(true)}
              className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 bg-primary hover:bg-primary-hover text-white pl-4 pr-5 py-3 rounded-full shadow-xl cursor-pointer max-w-[calc(100%-2rem)]"
              aria-label={`Abrir carrinho com ${carrinho.quantidadeTotal} itens`}
            >
              <span className="relative">
                <ShoppingCart className="h-5 w-5" />
                <span className="absolute -top-2 -right-2.5 bg-card text-primary text-[10px] font-bold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center">
                  {carrinho.quantidadeTotal}
                </span>
              </span>
              <span className="font-semibold whitespace-nowrap">Ver carrinho</span>
              <span className="font-bold tabular-nums whitespace-nowrap">{formatarReais(totalCarrinho)}</span>
            </button>
          )}
          <CarrinhoCatalogoSheet
            aberto={carrinhoAberto}
            onMudarAberto={setCarrinhoAberto}
            estabelecimentoId={estabelecimento.id}
            slug={estabelecimento.slug}
            itens={carrinho.itens}
            produtos={produtosPorId}
            cardapioPizza={cardapioPizza}
            delivery={delivery}
            combos={combos}
            complementos={complementosPorProduto}
            onEditarComplementos={(chave, item) => {
              const produto = produtosPorId.get(item.produtoId)
              if (!produto) return
              setCarrinhoAberto(false)
              setEditandoItem({ chave, edicao: { varianteId: item.varianteId, quantidade: item.quantidade, complementos: item.complementos ?? null } })
              setProdutoSelecionado(produto)
              setModalDetalhesAberto(true)
            }}
            onEditarCombo={(chave, item) => {
              const combo = combos.find(c => c.id === item.produtoId)
              if (!combo || !item.combo) return
              setCarrinhoAberto(false)
              setMontandoCombo({ combo, chave, inicial: item.combo, quantidade: item.quantidade })
            }}
            onEditarPizza={(chave, item) => {
              const produto = produtosPorId.get(item.produtoId)
              if (!produto || !item.pizza) return
              setCarrinhoAberto(false)
              setMontando({ produto, chave, inicial: { montagem: item.pizza, quantidade: item.quantidade } })
            }}
            modo={modo}
            config={lojaConfig}
            formasNaEntrega={formasEntrega}
            whatsappLoja={configuracao.telefone}
            onAlterarQuantidade={carrinho.alterarQuantidade}
            onRemover={carrinho.remover}
            onPedidoCriado={carrinho.limpar}
            food={food}
          />
        </>
      )}

      {/* Modal de Informações */}
      <ModalInformacoesEstabelecimento
        isOpen={modalInfoAberto}
        onClose={() => setModalInfoAberto(false)}
        nomeEstabelecimento={configuracao.nomeEstabelecimento}
        telefone={configuracao.telefone}
        email={configuracao.email}
        horarioFuncionamento={configuracao.horarioFuncionamento}
      />

      {/* Cookie Consent */}
    </div>
  )
}
