// @ts-nocheck
import { useState, useEffect } from "react"
import { Calculator } from "lucide-react"
import { Keyboard, Lightbulb, ScanBarcode } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { useDebounce } from "@/hooks/useDebounce"
import { DEBOUNCE_DELAYS } from "@/constants/timers"
import { produtoService, categoriaService, stockService, type CategoriaSupabase } from "@/services"
import FiltrosProdutos from "@/components/pdv/FiltrosProdutos"
import GridProdutos from "@/components/pdv/GridProdutos"
import CarrinhoPDV from "@/components/pdv/CarrinhoPDV"
import ModalFinalizarPedido from "@/components/pdv/ModalFinalizarPedido"
import BuscaUnificadaPDV from "@/components/pdv/BuscaUnificadaPDV"
import SelecionarVarianteModal from "@/components/pdv/SelecionarVarianteModal"
import ModalDescontoItem from "@/components/pdv/ModalDescontoItem"
import { type ProdutoPDV, type DadosClientePDV, type TipoDescontoItem } from "@/components/pdv/types"
import { useCarrinhoPDV } from "@/hooks/useCarrinhoPDV"
import { useFinalizarVendaPDV } from "@/hooks/useFinalizarVendaPDV"
import { AvisoCaixaObrigatorio, BarraCaixa, useCaixaAtual } from "@/features/caixa/CaixaPDV"
import toast from "react-hot-toast"
import { Kbd } from '@/components/ui/kbd'
import { useAtalhos } from '@/hooks/useAtalhos'
import type { PagamentoDivididoResolvido } from '@/utils/pagamentoDividido'
import { CabecalhoPagina } from '@/components/ui/feedback'
import MontarPizzaModal from '@/features/pizzaria/MontarPizzaModal'
import { precificarCombo, precificarPizza, useCardapioPizzaVenda } from '@/features/pizzaria/vendaPizza'
import MontarComboModal from '@/features/pizzaria/MontarComboModal'
import type { EntradaCombo } from '@/features/pizzaria/combos'
import type { MontagemPizza } from '@/features/pizzaria/montagem'
import EscolherComplementosModal from '@/features/complementos/EscolherComplementosModal'
import { precificarComplementos, useComplementosVenda } from '@/features/complementos/complementosService'
import type { EntradaComplementos } from '@/features/complementos/complementos'
import { emitirNfceDaVenda } from '@/features/fiscal/emissaoNfce'
import { useStatusFiscal } from '@/features/fiscal/useStatusFiscal'

/**
 * Página PDV (Ponto de Venda)
 *
 * Permite registrar pedidos diretamente pelo sistema, com suporte a:
 * - Busca e filtro de produtos por categoria
 * - Adição de produtos (com variantes de estoque, quando houver)
 * - Gerenciamento de carrinho
 * - Dados do cliente e finalização de pedido
 */
export default function PDV() {
    const [produtos, setProdutos] = useState<ProdutoPDV[]>([])
    const [categorias, setCategorias] = useState<CategoriaSupabase[]>([])
    const [categoriaAtiva, setCategoriaAtiva] = useState('todos')
    const [searchTerm, setSearchTerm] = useState('')
    const debouncedSearchTerm = useDebounce(searchTerm, DEBOUNCE_DELAYS.SEARCH)
    const [loading, setLoading] = useState(true)

    // Estados do pedido (simplificado - sem dados de cliente)
    const [, setTaxaEntrega] = useState(5.00)

    // Estados dos modals (sem modal de cliente)
    const [modalFinalizarAberto, setModalFinalizarAberto] = useState(false)
    const [modalVarianteAberto, setModalVarianteAberto] = useState(false)
    const [modalDescontoAberto, setModalDescontoAberto] = useState(false)
    const [itemDescontoIndex, setItemDescontoIndex] = useState<number>(0)
    const [produtoSelecionado, setProdutoSelecionado] = useState<ProdutoPDV | null>(null)
    // Pizzaria (módulo opcional): cards de pizza na grade e a pizza sendo montada/editada
    const { cardapio: cardapioPizza, linhas: linhasPizza, combos, produtosCombo } = useCardapioPizzaVenda()
    const [montandoCombo, setMontandoCombo] = useState<{ produto: ProdutoPDV; index?: number; inicial?: EntradaCombo } | null>(null)
    const [montandoPizza, setMontandoPizza] = useState<{ produto: ProdutoPDV; index?: number; inicial?: { montagem: MontagemPizza; quantidade: number } } | null>(null)
    const [precificandoPizza, setPrecificandoPizza] = useState(false)
    // Complementos (módulo opcional): produtos com grupos abrem a escolha
    const { mapa: complementosPorProduto } = useComplementosVenda()
    const [escolhendo, setEscolhendo] = useState<{ produto: ProdutoPDV; index?: number; inicial?: EntradaComplementos; quantidade?: number; variante?: { id: string; label: string } } | null>(null)

    // Estado para mensagens
    const [mensagemDialog, setMensagemDialog] = useState<{ titulo: string; descricao: string } | null>(null)

    // Hooks customizados
    const {
        carrinho,
        adicionarAoCarrinho,
        removerDoCarrinho,
        adicionarComPersonalizacao,
        adicionarPizza,
        adicionarCombo,
        adicionarComComplementos,
        limparCarrinho,
        calcularSubtotal,
        aplicarDescontoItem,
        alterarQuantidadeItem
    } = useCarrinhoPDV(categorias)

    const { processando, finalizarVenda } = useFinalizarVendaPDV()
    // Caixa do dia (abertura, sangria, fechamento); pode ser obrigatório por loja
    const caixa = useCaixaAtual()
    const caixaBloqueia = caixa.disponivel && !caixa.carregando && caixa.exigir && !caixa.sessao
    const statusFiscal = useStatusFiscal()

    // 🐛 DEBUG: Log para verificar remontagem do componente
    useEffect(() => {
        console.log('🔄 [PDV] Componente montado/atualizado')
        return () => {
            console.log('❌ [PDV] Componente desmontado')
        }
    }, [])

    // 🐛 DEBUG: Log para verificar mudanças no estado do modal
    useEffect(() => {
        console.log('🔔 [PDV] Estado do modal mudou:', modalFinalizarAberto)
    }, [modalFinalizarAberto])

    useEffect(() => {
        carregarDados()
        carregarTaxaEntrega()
    }, [])

    const carregarDados = async () => {
        try {
            setLoading(true)

            const [produtosData, categoriasData] = await Promise.all([
                produtoService.buscarTodos(),
                categoriaService.buscarAtivas()
            ])

            // Mapear produtos para incluir aliases
            const produtosComAlias = produtosData
                .filter(produto => produto.ativo)
                .map(produto => ({
                    ...produto,
                    categoria: produto.categoria_nome || 'outros',
                    urlImagem: produto.imagem_path || '/placeholder-food.svg',
                    precoPromocional: produto.preco_promocional
                }))

            setProdutos(produtosComAlias)

            // Filtrar e ordenar categorias ativas
            const categoriasAtivas = categoriasData
                .filter(cat => cat.ativa)
                .sort((a, b) => a.ordem - b.ordem)
            setCategorias(categoriasAtivas)

        } catch (error) {
            console.error('Erro ao carregar dados:', error)
        } finally {
            setLoading(false)
        }
    }

    const carregarTaxaEntrega = async () => {
        try {
            const { supabase } = await import('@/lib/supabase')
            const { data } = await supabase
                .from('configuracoes')
                .select('valor')
                .eq('chave', 'taxa_entrega')
                .single()

            if (data?.valor) {
                setTaxaEntrega(parseFloat(data.valor))
            }
        } catch (error) {
            console.error('Erro ao carregar taxa de entrega:', error)
        }
    }

    // Cards de pizza entram na grade como produtos (abrem a montagem)
    const produtosComPizza: ProdutoPDV[] = [
        ...produtos,
        ...linhasPizza.map(l => ({ ...l, categoria: l.categoria_nome || 'Pizzas', urlImagem: l.imagem_path || '/placeholder-food.svg', saboresDisponiveis: false, quantidadeSabores: 0 }) as ProdutoPDV),
        ...produtosCombo.map(c => ({ ...c, categoria: 'Combos', urlImagem: c.imagem_path || '/placeholder-food.svg', saboresDisponiveis: false, quantidadeSabores: 0 }) as unknown as ProdutoPDV),
    ]

    // Filtrar produtos
    const produtosFiltrados = produtosComPizza.filter(produto => {
        const matchCategoria = categoriaAtiva === 'todos' || produto.categoria_id === categoriaAtiva
        const matchSearch = produto.nome.toLowerCase().includes(debouncedSearchTerm.toLowerCase())
        return matchCategoria && matchSearch
    })

    // Helper: Encontrar índice de um item simples (sem personalizações) no carrinho
    const encontrarItemSimples = (produtoId: string): number => {
        return carrinho.findIndex(item =>
            item.produto.id === produtoId &&
            (!item.saboresSelecionados || item.saboresSelecionados.length === 0) &&
            !item.bordaSelecionada &&
            !item.tamanhoSelecionado &&
            (!item.adicionaisSelecionados || item.adicionaisSelecionados.length === 0) &&
            !item.observacoes &&
            !item.variantId &&
            !item.pizza &&
            !item.combo &&
            !item.complementos
        )
    }

    // Handler para adicionar produto ao carrinho
    const handleAdicionarProduto = async (produto: ProdutoPDV, index?: number, fromBarcode: boolean = false) => {
        // Pizza (módulo Pizzaria): abre a montagem
        if (produto.tipo === 'pizza' && index === undefined) {
            setMontandoPizza({ produto })
            return
        }
        // Combo fechado (módulo Pizzaria): abre a montagem do combo
        if ((produto as { ehCombo?: boolean }).ehCombo && index === undefined) {
            setMontandoCombo({ produto })
            return
        }
        // Complementos (módulo opcional): produto com grupos abre a escolha (inclusive pelo leitor);
        // com variantes, escolhe a variante antes (handleConfirmarVariante segue para os complementos)
        if (index === undefined && complementosPorProduto?.[produto.id]?.length) {
            try {
                const stockItem = await stockService.buscarPorProduto(produto.id)
                const variantes = stockItem ? await stockService.buscarVariantes(stockItem.id) : []
                if (variantes.length > 0) {
                    setProdutoSelecionado(produto)
                    setModalVarianteAberto(true)
                    return
                }
            } catch (error) {
                console.error('Erro ao verificar variantes:', error)
            }
            setEscolhendo({ produto })
            return
        }
        // Se foi passado um índice, apenas incrementar (não precisa verificar personalizações)
        if (index !== undefined) {
            adicionarAoCarrinho(produto, index)
            return
        }

        // Se veio de código de barras, verificar se já existe item simples
        if (fromBarcode) {
            const indexExistente = encontrarItemSimples(produto.id)
            if (indexExistente !== -1) {
                // Produto já existe no carrinho como item simples - incrementar
                adicionarAoCarrinho(produto, indexExistente)
                return
            }
            // Adicionar diretamente ao carrinho sem verificar variantes
            adicionarComPersonalizacao(
                produto,
                [], // sem sabores
                null, // sem borda
                undefined, // sem tamanho
                1, // quantidade
                [], // sem adicionais
                undefined // sem observações
            )
            return
        }

        // FLUXO MANUAL (clique no produto) - verificar variantes e abrir modal

        // Verificar se produto tem variantes de estoque
        try {
            const stockItem = await stockService.buscarPorProduto(produto.id)
            if (stockItem) {
                const variantes = await stockService.buscarVariantes(stockItem.id)
                if (variantes && variantes.length > 0) {
                    // Produto tem variantes - abrir modal de seleção
                    setProdutoSelecionado(produto)
                    setModalVarianteAberto(true)
                    return
                }
            }
        } catch (error) {
            console.error('Erro ao verificar variantes:', error)
        }

        // Produto sem variantes: soma no item que já está no carrinho ou cria um novo
        const indexExistente = encontrarItemSimples(produto.id)
        if (indexExistente !== -1) {
            adicionarAoCarrinho(produto, indexExistente)
        } else {
            adicionarComPersonalizacao(produto, [], null, undefined, 1, [], undefined)
        }
    }

    // Handler para confirmar seleção de variante
    const handleConfirmarVariante = (variantId: string, variantLabel: string) => {
        console.log('🔍 [PDV.handleConfirmarVariante] Recebido:', { variantId, variantLabel })
        if (!produtoSelecionado) return
        // Produto com complementos: depois da variante, abre a escolha dos complementos
        if (complementosPorProduto?.[produtoSelecionado.id]?.length) {
            setModalVarianteAberto(false)
            setEscolhendo({ produto: produtoSelecionado, variante: { id: variantId, label: variantLabel } })
            return
        }

        // Adicionar produto com variante ao carrinho
        adicionarComPersonalizacao(
            produtoSelecionado,
            [], // sem sabores
            null, // sem borda
            undefined, // sem tamanho
            1, // quantidade
            [], // sem adicionais
            undefined, // sem observações
            variantId,
            variantLabel
        )
        console.log('✅ [PDV.handleConfirmarVariante] Produto adicionado ao carrinho com variante:', variantLabel)
    }

    // Handler para abrir modal de desconto
    const handleAbrirModalDesconto = (index: number) => {
        setItemDescontoIndex(index)
        setModalDescontoAberto(true)
    }

    // Handler para aplicar desconto no item
    const handleAplicarDesconto = (itemIndex: number, desconto: number, tipoDesconto: TipoDescontoItem) => {
        aplicarDescontoItem(itemIndex, desconto, tipoDesconto)
    }

    // Handler para buscar produto por código de barras
    const handleBuscarPorCodigoBarras = async (barcode: string) => {
        try {
            toast.loading('Buscando produto...', { id: 'barcode-search' })

            const resultado = await stockService.buscarPorCodigoBarras(barcode)

            if (!resultado) {
                toast.error('Produto não encontrado', { id: 'barcode-search' })
                return
            }

            // Converter para ProdutoPDV
            const produtoPDV: ProdutoPDV = {
                id: resultado.produto.id,
                nome: resultado.produto.nome,
                descricao: resultado.produto.descricao || '',
                preco: resultado.produto.preco,
                preco_promocional: resultado.produto.preco_promocional,
                categoria_id: resultado.produto.categoria_id,
                categoria_nome: resultado.produto.categoria_nome,
                categoria: resultado.produto.categoria_nome,
                imagem_path: resultado.produto.imagem_path || '',
                urlImagem: resultado.produto.imagem_path || '',
                ativo: resultado.produto.ativo,
                criado_em: resultado.produto.criado_em,
                atualizado_em: resultado.produto.atualizado_em
            }

            // Se for VARIANTE específica, adicionar com a variante
            if (resultado.tipo === 'variante' && resultado.variante) {
                toast.success(`${resultado.produto.nome} - ${resultado.variante.label}`, { id: 'barcode-search' })

                // Adicionar diretamente ao carrinho com a variante selecionada
                adicionarComPersonalizacao(
                    produtoPDV,
                    [], // sem sabores
                    null, // sem borda
                    undefined, // sem tamanho
                    1, // quantidade
                    [], // sem adicionais
                    undefined, // sem observações
                    resultado.variante.id, // variantId
                    resultado.variante.label // variantLabel
                )
                return
            }

            // Se for produto (código genérico), adicionar direto também
            // DIFERENÇA: fromBarcode = true para pular modal de variantes
            toast.success(`${resultado.produto.nome}`, { id: 'barcode-search' })

            // Adicionar produto ao carrinho DIRETO (sem modal, mesmo com variantes)
            await handleAdicionarProduto(produtoPDV, undefined, true)
        } catch (error) {
            console.error('Erro ao buscar por código de barras:', error)
            toast.error('Erro ao buscar produto', { id: 'barcode-search' })
        }
    }

    // Cálculos simplificados (sem entrega domicilio)
    const subtotal = calcularSubtotal()
    const total = subtotal // Sem taxa de entrega e sem desconto manual

    // Handler para iniciar finalização do pedido (simplificado)
    const handleFinalizarPedido = () => {
        if (caixaBloqueia) {
            setMensagemDialog({
                titulo: 'Caixa fechado',
                descricao: 'Abra o caixa para finalizar vendas no PDV.'
            })
            return
        }
        if (carrinho.length === 0) {
            setMensagemDialog({
                titulo: 'Atenção',
                descricao: 'Adicione itens ao carrinho antes de finalizar o pedido.'
            })
            return
        }

        setModalFinalizarAberto(true)
    }

    useAtalhos({
        F2: () => document.getElementById('busca-pdv')?.focus(),
        F4: handleFinalizarPedido,
    })

    // Handler para confirmar venda (simplificado - sem dados de cliente)
    const handleConfirmarPedido = async (dadosPagamento: {
        formaPagamento: string
        precisaTroco: boolean
        valorTroco?: number
        consumoInterno?: boolean
        nomeCliente?: string
        cpfNota?: string
        pagamentoDividido?: PagamentoDivididoResolvido
    }) => {
        const resultado = await finalizarVenda({
            carrinho,
            subtotal,
            dadosPagamento,
            // Sem desconto e sem entrega (simplificado)
            desconto: 0,
            tipoDesconto: 'valor',
            pagamentoDividido: dadosPagamento.pagamentoDividido,
            consumoInterno: dadosPagamento.consumoInterno || false
        })

        if (resultado.sucesso) {
            // NFC-e (Módulo Fiscal): a venda já está salva; a emissão segue em segundo plano
            if (!dadosPagamento.consumoInterno && resultado.vendaId) {
                emitirNfceDaVenda(statusFiscal, { tipo: 'venda', id: resultado.vendaId, rotulo: `Venda #${resultado.numeroVenda}`, cpf: dadosPagamento.cpfNota })
            }
            limparCarrinho()
            setModalFinalizarAberto(false)
            setMensagemDialog({
                titulo: 'Venda Finalizada!',
                descricao: `${dadosPagamento.consumoInterno ? 'Consumo Interno registrado' : 'Venda #' + resultado.numeroVenda} com sucesso!`
            })
        } else {
            setMensagemDialog({
                titulo: 'Erro',
                descricao: resultado.erro || 'Erro ao finalizar venda. Tente novamente.'
            })
        }
    }

    if (loading) {
        return (
            <div className="p-6 flex items-center justify-center">
                <div className="text-center">
                    <div className="w-8 h-8 border-2 border-border border-t-primary rounded-full animate-spin mx-auto mb-4" />
                    <p className="text-muted-foreground">Carregando produtos...</p>
                </div>
            </div>
        )
    }

    return (
        <div className="container mx-auto p-4 sm:p-6 space-y-6 pb-20 md:pb-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <CabecalhoPagina titulo="Ponto de venda (PDV)" descricao="Registre pedidos diretamente pelo sistema" icone={Calculator} />
            </div>

            <BarraCaixa caixa={caixa} />

            {caixaBloqueia ? <AvisoCaixaObrigatorio caixa={caixa} /> : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
                {/* Coluna de Produtos */}
                <div className="lg:col-span-2 space-y-4 lg:space-y-6">
                    {/* Busca Unificada - Nome ou Código de Barras */}
                    <div className="bg-card rounded-lg border shadow-sm p-4 space-y-3">
                        <BuscaUnificadaPDV
                            onBuscarPorNome={setSearchTerm}
                            onBuscarPorBarcode={handleBuscarPorCodigoBarras}
                            placeholder="Buscar por nome ou código de barras..."
                        />
                        <div className="text-xs text-muted-foreground space-y-1 pt-2 border-t">
                            <p className="flex items-start gap-2">
                                <Lightbulb className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span>Digite o nome do produto para filtrar</span>
                            </p>
                            <p className="flex items-start gap-2">
                                <ScanBarcode className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span>Use o leitor de código de barras (BIP) para adicionar direto ao carrinho</span>
                            </p>
                            <p className="flex items-start gap-2">
                                <Keyboard className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span>Ou digite o código e pressione Enter</span>
                            </p>
                            <p className="hidden items-center gap-1.5 md:flex">
                                Atalhos: <Kbd>F2</Kbd> buscar · <Kbd>F4</Kbd> finalizar · <Kbd>Esc</Kbd> fechar janela
                            </p>
                        </div>
                    </div>

                    {/* Filtros de Categoria */}
                    <div className="bg-card rounded-lg border shadow-sm p-4">
                        <h3 className="text-sm font-semibold mb-3 text-foreground/80">Categorias</h3>
                        <div className="flex flex-wrap gap-1 md:gap-2">
                            <Button
                                variant={categoriaAtiva === 'todos' ? "default" : "outline"}
                                size="sm"
                                onClick={() => setCategoriaAtiva('todos')}
                                className="text-xs md:text-sm px-2 md:px-3"
                            >
                                Todos
                            </Button>
                            {categorias.map((categoria) => (
                                <Button
                                    key={categoria.id}
                                    variant={categoriaAtiva === categoria.id ? "default" : "outline"}
                                    size="sm"
                                    onClick={() => setCategoriaAtiva(categoria.id)}
                                    className="text-xs md:text-sm px-2 md:px-3"
                                >
                                    {categoria.nome}
                                </Button>
                            ))}
                        </div>
                    </div>

                    <GridProdutos
                        produtos={produtosFiltrados}
                        onAdicionarAoCarrinho={handleAdicionarProduto}
                    />
                </div>

                {/* Coluna do Carrinho (simplificado) */}
                <CarrinhoPDV
                    carrinho={carrinho}
                    onAdicionarItem={(produtoId, index) => {
                        if (index !== undefined) {
                            handleAdicionarProduto(carrinho[index].produto, index)
                        } else {
                            const produto = produtos.find(p => p.id === produtoId)
                            if (produto) handleAdicionarProduto(produto)
                        }
                    }}
                    onRemoverItem={removerDoCarrinho}
                    onLimparCarrinho={limparCarrinho}
                    entregaDomicilio={false} // Sempre false (simplificado)
                    setEntregaDomicilio={() => {}} // Função vazia (simplificado)
                    taxaEntrega={0} // Sempre 0 (simplificado)
                    taxaExtraKm={0} // Sempre 0 (simplificado)
                    dadosCliente={{} as DadosClientePDV} // Objeto vazio (simplificado)
                    onAbrirModalCliente={() => {}} // Função vazia (simplificado)
                    onFinalizarPedido={handleFinalizarPedido}
                    simplified={true}
                    onAbrirModalDesconto={handleAbrirModalDesconto}
                    onAlterarQuantidade={alterarQuantidadeItem}
                    onEditarCombo={(index) => {
                        const item = carrinho[index]
                        const produto = produtosComPizza.find(p => p.id === item?.produto.id)
                        if (!item?.combo || !produto) return toast.error('Este combo não está mais à venda')
                        setMontandoCombo({ produto, index, inicial: item.combo.entrada })
                    }}
                    onEditarComplementos={(index) => {
                        const item = carrinho[index]
                        if (!item?.complementos) return
                        if (!complementosPorProduto?.[item.produto.id]?.length) return toast.error('Este produto não tem mais complementos')
                        const { produto_id: _p, ...inicial } = item.complementos.entrada
                        setEscolhendo({ produto: item.produto, index, inicial, quantidade: item.quantidade,
                            variante: item.variantId ? { id: item.variantId, label: item.variantLabel ?? '' } : undefined })
                    }}
                    onEditarPizza={(index) => {
                        const item = carrinho[index]
                        const linha = linhasPizza.find(l => l.id === item?.produto.id)
                        if (!item?.pizza || !linha) return toast.error('Esta pizza não está mais no cardápio')
                        const { produto_id: _produto, ...montagem } = item.pizza.entrada
                        setMontandoPizza({
                            produto: { ...item.produto, ...linha, categoria: linha.categoria_nome || 'Pizzas', urlImagem: linha.imagem_path || '/placeholder-food.svg', saboresDisponiveis: false, quantidadeSabores: 0 } as ProdutoPDV,
                            index,
                            inicial: { montagem, quantidade: item.quantidade },
                        })
                    }}
                />
            </div>
            )}

            {/* Modals (sem modal de cliente) */}
            <ModalFinalizarPedido
                isOpen={modalFinalizarAberto}
                onClose={() => setModalFinalizarAberto(false)}
                onConfirmar={handleConfirmarPedido}
                subtotal={subtotal}
                taxaEntrega={0} // Sempre 0 (simplificado)
                taxaExtraKm={0} // Sempre 0 (simplificado)
                total={total}
                entregaDomicilio={false} // Sempre false (simplificado)
                processando={processando}
                simplified={true}
                carrinhoVazio={carrinho.length === 0}
            />

            {/* Escolha de complementos (módulo Complementos) */}
            {escolhendo && (
                <EscolherComplementosModal
                    produto={{ id: escolhendo.produto.id, nome: escolhendo.variante ? `${escolhendo.produto.nome} - ${escolhendo.variante.label}` : escolhendo.produto.nome, preco: escolhendo.produto.precoPromocional || escolhendo.produto.preco, imagem: escolhendo.produto.imagem_path || null }}
                    grupos={complementosPorProduto?.[escolhendo.produto.id] ?? []}
                    inicial={escolhendo.inicial}
                    quantidadeInicial={escolhendo.quantidade}
                    rotuloConfirmar={escolhendo.index !== undefined ? 'Salvar alterações' : 'Adicionar'}
                    onFechar={() => setEscolhendo(null)}
                    onConfirmar={async (entrada, quantidade) => {
                        const { produto, index, variante } = escolhendo
                        try {
                            const anterior = index !== undefined ? carrinho[index]?.complementos : undefined
                            const bloco = await precificarComplementos(produto.id, entrada, quantidade, anterior?.uid)
                            adicionarComComplementos(produto, bloco, quantidade, index, variante)
                            setEscolhendo(null)
                        } catch (e) {
                            toast.error(e instanceof Error ? e.message : 'Não foi possível conferir os complementos')
                        }
                    }}
                />
            )}

            {/* Montagem de pizza (módulo Pizzaria) */}
            {montandoPizza && cardapioPizza && (
                <MontarPizzaModal
                    cardapio={cardapioPizza}
                    linha={{ id: montandoPizza.produto.id, nome: montandoPizza.produto.nome, descricao: montandoPizza.produto.descricao, imagem: montandoPizza.produto.imagem_path }}
                    inicial={montandoPizza.inicial}
                    rotuloConfirmar={precificandoPizza ? 'Calculando…' : montandoPizza.index !== undefined ? 'Salvar alterações' : 'Adicionar'}
                    onFechar={() => setMontandoPizza(null)}
                    onConfirmar={async (montagem, quantidade) => {
                        if (precificandoPizza) return
                        setPrecificandoPizza(true)
                        try {
                            const { produto, index } = montandoPizza
                            const anterior = index !== undefined ? carrinho[index]?.pizza : undefined
                            const pizza = await precificarPizza(produto.id, montagem, quantidade, anterior?.uid)
                            const linha = linhasPizza.find(l => l.id === produto.id)
                            adicionarPizza({ ...produto, nome: linha?.nome ?? produto.nome }, pizza, quantidade, index)
                            setMontandoPizza(null)
                        } catch (e) {
                            toast.error(e instanceof Error ? e.message : 'Não foi possível calcular a pizza')
                        } finally {
                            setPrecificandoPizza(false)
                        }
                    }}
                />
            )}

            {/* Montagem de combo fechado (módulo Pizzaria) */}
            {montandoCombo && combos.find(c => c.id === montandoCombo.produto.id) && (
                <MontarComboModal
                    combo={combos.find(c => c.id === montandoCombo.produto.id)!}
                    cardapio={cardapioPizza}
                    inicial={montandoCombo.inicial}
                    rotuloConfirmar={precificandoPizza ? 'Calculando…' : montandoCombo.index !== undefined ? 'Salvar alterações' : 'Adicionar'}
                    onFechar={() => setMontandoCombo(null)}
                    onConfirmar={async (entrada) => {
                        if (precificandoPizza) return
                        setPrecificandoPizza(true)
                        try {
                            const { produto, index } = montandoCombo
                            const anterior = index !== undefined ? carrinho[index] : undefined
                            const combo = await precificarCombo(entrada, anterior?.quantidade ?? 1, anterior?.combo?.uid)
                            adicionarCombo(produto, combo, anterior?.quantidade ?? 1, index)
                            setMontandoCombo(null)
                        } catch (e) {
                            toast.error(e instanceof Error ? e.message : 'Não foi possível calcular o combo')
                        } finally {
                            setPrecificandoPizza(false)
                        }
                    }}
                />
            )}

            {/* Modal de Seleção de Variante */}
            <SelecionarVarianteModal
                isOpen={modalVarianteAberto}
                onClose={() => {
                    setModalVarianteAberto(false)
                    setProdutoSelecionado(null)
                }}
                produto={produtoSelecionado}
                onConfirmar={handleConfirmarVariante}
            />

            {/* Modal de Desconto do Item */}
            <ModalDescontoItem
                isOpen={modalDescontoAberto}
                onClose={() => setModalDescontoAberto(false)}
                item={carrinho[itemDescontoIndex]}
                itemIndex={itemDescontoIndex}
                onAplicarDesconto={handleAplicarDesconto}
            />

            {/* Menu Flutuante Mobile (simplificado - apenas total e finalizar) */}
            {carrinho.length > 0 && (
                <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 shadow-lg" style={{ background: 'var(--primary)' }}>
                    <div className="flex items-center justify-between px-6 py-3">
                        {/* Valor Total */}
                        <div className="flex items-center justify-center">
                            <span className="text-white text-xl font-bold tracking-tight">
                                R$ {total.toFixed(2).replace('.', ',')}
                            </span>
                        </div>

                        {/* Botão Finalizar */}
                        <button
                            onClick={handleFinalizarPedido}
                            className="flex items-center justify-center text-white bg-white/20 hover:bg-white/30 rounded-lg px-6 py-2 transition-all"
                        >
                            <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span className="font-medium">Finalizar</span>
                        </button>
                    </div>
                </div>
            )}

            {/* AlertDialog para mensagens */}
            <AlertDialog open={!!mensagemDialog} onOpenChange={() => setMensagemDialog(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{mensagemDialog?.titulo}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {mensagemDialog?.descricao}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogAction onClick={() => setMensagemDialog(null)}>
                            OK
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}