import { useState, useEffect } from "react"
import { supabase, getEstabelecimentoAtivo, estabelecimentoService } from "@/services"
import { usePermissoes } from "@/hooks/usePermissoes"
import type { Estabelecimento } from "@/types/estabelecimento"
import RelatorioMetricas from "@/components/RelatorioMetricas"
import CardConsumoInterno from "@/components/metrics/CardConsumoInterno"
import LineChartConsumoInterno from "@/components/metrics/LineChartConsumoInterno"
import ListaConsumoInterno from "@/components/metrics/ListaConsumoInterno"
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from "recharts"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig
} from "@/components/ui/chart"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Button } from "@/components/ui/button"
import { BarChart3, CalendarIcon, TrendingUp, DollarSign, ShoppingCart, Package, Receipt, Store, Truck, ClipboardList } from "lucide-react"
import { CartaoIndicador, TituloSecao } from '@/components/ui/indicador'
import { format, subDays, startOfDay, endOfDay } from "date-fns"
import { ptBR } from "date-fns/locale"
import { CarregandoPagina } from '@/components/ui/feedback'
import { dataParaUrl, lerDataUrl, lerFiltroUrl, useFiltrosNaUrl } from '@/hooks/useFiltrosNaUrl'
import { partesDaVenda } from '@/utils/pagamentoDividido'
import { custoUnitarioPizzaParaLucro } from '@/features/pizzaria/itemPizza'
import { AbasFinanceiro } from '@/features/financeiro/componentes'
import { financeiroService, hojeIso } from '@/features/financeiro/financeiroService'
import { useNavigate } from 'react-router-dom'
import { Landmark, WalletCards } from 'lucide-react'

interface MetricasResumo {
  // Métricas principais
  faturamentoTotal: number
  lucroTotal: number
  quantidadeVendas: number
  ticketMedio: number
  quantidadeProdutosVendidos: number

  // Métricas por tipo de venda
  faturamentoPDV: number
  quantidadeVendasPDV: number
  faturamentoDelivery: number
  quantidadeVendasDelivery: number
  ticketMedioDelivery: number

  // Métricas de comandas
  faturamentoComandas: number
  quantidadeVendasComandas: number
  ticketMedioComandas: number

  // Análises
  produtosMaisVendidos: { nome: string; quantidade: number; total: number }[]
  vendasPorDia: { data: string; total: number; quantidade: number }[]
  vendasPorCategoria: { categoria: string; total: number; quantidade: number }[]
  faturamentoPorFormaPagamento: { forma: string; total: number; quantidade: number }[]
}

// Paleta categórica validada (daltonismo e contraste) — ordem fixa por série
const COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300']

/** Eixo de valores: "R$ 950", "R$ 12 mil", "R$ 1,2 mi" */
const moedaCurta = (valor: number) =>
  `R$ ${new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(valor)}`

/** Corta rótulos longos do eixo; o nome completo aparece no tooltip */
const encurtar = (texto: string, max: number) =>
  texto && texto.length > max ? `${texto.slice(0, max - 1)}…` : texto

/** Nome curto da forma de pagamento para o eixo ("Cartão de Débito" → "Débito") */
const formaCurta = (forma: string) => forma.replace(/^Cart[ãa]o de /i, '')

/** Tooltip do Recharts com as cores do tema (claro/escuro) */
const ESTILO_TOOLTIP = {
  contentStyle: {
    background: 'var(--card)',
    border: '1px solid var(--border)',
    borderRadius: 8,
    color: 'var(--card-foreground)',
    fontSize: 12,
  },
  labelStyle: { color: 'var(--card-foreground)', fontWeight: 600 },
  itemStyle: { color: 'var(--card-foreground)' },
}

/** Legenda da pizza: "Nome · 42%" (sem rótulos fora do círculo, que cortam no celular) */
const legendaComPercentual = (dados: { total: number }[]) => {
  const soma = dados.reduce((acc, d) => acc + d.total, 0)
  return (nome: string, entrada: any) => {
    const valor = Number(entrada?.payload?.total ?? entrada?.payload?.value ?? 0)
    const pct = soma > 0 ? Math.round((valor / soma) * 100) : 0
    return <span className="text-xs text-foreground">{nome} · {pct}%</span>
  }
}

/** Altura do gráfico de barras horizontais conforme a quantidade de itens */
const alturaBarras = (itens: number) => Math.max(160, itens * 34 + 24)

/** Intervalo de datas de um período pré-definido ("7" = últimos 7 dias); null para "custom" */
function intervaloDoPeriodo(valor: string): [Date, Date] | null {
  const hoje = new Date()
  if (valor === "all") return [new Date(2020, 0, 1), hoje]
  const dias = Number(valor)
  return Number.isFinite(dias) && valor !== "" ? [subDays(hoje, dias), hoje] : null
}

/** Estado inicial do período a partir da URL (?periodo=30 ou ?periodo=custom&de=...&ate=...) */
function periodoInicial(): { periodo: string; inicio: Date; fim: Date } {
  const periodo = lerFiltroUrl("periodo") ?? "7"
  const de = lerDataUrl("de")
  const ate = lerDataUrl("ate")
  if (periodo === "custom" && de && ate) return { periodo, inicio: de, fim: ate }
  const intervalo = intervaloDoPeriodo(periodo)
  if (!intervalo) return { periodo: "7", inicio: subDays(new Date(), 7), fim: new Date() }
  return { periodo, inicio: intervalo[0], fim: intervalo[1] }
}

export default function Metricas() {
  const { perfil, permissoes } = usePermissoes()
  const ehAdminGeral = perfil === 'administrador_geral'

  const [inicial] = useState(periodoInicial)
  const [periodo, setPeriodo] = useState<string>(inicial.periodo)
  const [dataInicio, setDataInicio] = useState<Date>(inicial.inicio)
  const [dataFim, setDataFim] = useState<Date>(inicial.fim)
  const [metricas, setMetricas] = useState<MetricasResumo | null>(null)
  const [loading, setLoading] = useState(true)
  const [activeChartPagamento, setActiveChartPagamento] = useState<"total" | "quantidade">("total")

  // Filtros opcionais
  const [filtroFormaPagamento, setFiltroFormaPagamento] = useState<string>(() => lerFiltroUrl("pagamento") ?? "TODAS")
  const [filtroTipoVenda, setFiltroTipoVenda] = useState<string>(() => lerFiltroUrl("tipo") ?? "TODOS")

  useFiltrosNaUrl(
    {
      periodo,
      de: periodo === "custom" ? dataParaUrl(dataInicio) : "",
      ate: periodo === "custom" ? dataParaUrl(dataFim) : "",
      pagamento: filtroFormaPagamento,
      tipo: filtroTipoVenda,
    },
    { periodo: "7", pagamento: "TODAS", tipo: "TODOS" },
  )

  // Contas a pagar do período (só administradores com o Financeiro)
  const navigate = useNavigate()
  const [contasPeriodo, setContasPeriodo] = useState<{ pago: number; qtd: number; emAberto: number; vencidas: number } | null>(null)

  // Filtro de estabelecimento (somente Admin Geral)
  const [filtroEstab, setFiltroEstab] = useState<string>(() => getEstabelecimentoAtivo() ?? "TODOS")
  const [estabs, setEstabs] = useState<Estabelecimento[]>([])

  // Carregar lista de estabelecimentos (apenas Admin Geral)
  useEffect(() => {
    if (!ehAdminGeral) return
    estabelecimentoService
      .buscarTodos()
      .then(setEstabs)
      .catch((err) => console.error("Erro ao carregar estabelecimentos:", err))
  }, [ehAdminGeral])

  // Estabelecimento usado para filtrar as métricas:
  // - Admin Geral: respeita o seletor ("TODOS" => null => combina tudo)
  // - Demais perfis: sempre o estabelecimento ativo
  const estabParaFiltrar = ehAdminGeral
    ? (filtroEstab === "TODOS" ? null : filtroEstab)
    : getEstabelecimentoAtivo()

  useEffect(() => {
    carregarMetricas()
  }, [dataInicio, dataFim, filtroFormaPagamento, filtroTipoVenda, filtroEstab, ehAdminGeral])

  // Contas pagas no período (pela data do pagamento) para o lucro real
  useEffect(() => {
    if (!permissoes.podeAcessarFinanceiro) {
      setContasPeriodo(null)
      return
    }
    let vivo = true
    financeiroService
      .totalPagoNoPeriodo(hojeIso(dataInicio), hojeIso(dataFim), estabParaFiltrar)
      .then((r) => vivo && setContasPeriodo(r))
      .catch(() => vivo && setContasPeriodo(null))
    return () => { vivo = false }
  }, [dataInicio, dataFim, estabParaFiltrar, permissoes.podeAcessarFinanceiro])

  const handlePeriodoChange = (value: string) => {
    setPeriodo(value)
    const hoje = new Date()

    switch (value) {
      case "0":
        setDataInicio(hoje)
        setDataFim(hoje)
        break
      case "7":
        setDataInicio(subDays(hoje, 7))
        setDataFim(hoje)
        break
      case "15":
        setDataInicio(subDays(hoje, 15))
        setDataFim(hoje)
        break
      case "30":
        setDataInicio(subDays(hoje, 30))
        setDataFim(hoje)
        break
      case "90":
        setDataInicio(subDays(hoje, 90))
        setDataFim(hoje)
        break
      case "all":
        // Todo o período - usar uma data muito antiga
        setDataInicio(new Date(2020, 0, 1))
        setDataFim(hoje)
        break
    }
  }

  const carregarMetricas = async () => {
    try {
      setLoading(true)

      const inicio = startOfDay(dataInicio).toISOString()
      const fim = endOfDay(dataFim).toISOString()

      // Buscar vendas do período com filtros
      // IMPORTANTE: vendas "A Prazo" (payment_method = A_PRAZO) NÃO entram aqui.
      // Elas só contam nas métricas quando suas parcelas são marcadas como pagas
      // (ver bloco "parcelasPagasData" abaixo, que reconhece a receita na data
      // em que a parcela foi paga, não na data de criação da venda).
      let query = supabase
        .from("sales")
        .select("*")
        .gte("created_at", inicio)
        .lte("created_at", fim)
        .neq("payment_method", "A_PRAZO")
        .order("created_at", { ascending: true })

      // Aplicar filtro de forma de pagamento se selecionado
      // Vendas com pagamento dividido entram quando uma das partes é da forma filtrada
      if (filtroFormaPagamento !== "TODAS" && filtroFormaPagamento !== "A_PRAZO") {
        const f = filtroFormaPagamento
        query = query.or(`payment_method.eq.${f},pagamento_1_tipo.eq.${f},pagamento_2_tipo.eq.${f}`)
      }

      // Aplicar filtro de tipo de venda se selecionado
      if (filtroTipoVenda !== "TODOS") {
        query = query.eq("sale_type", filtroTipoVenda)
      }

      // Escopo por estabelecimento (Req 8.2)
      // Admin Geral pode ver visão combinada (estabParaFiltrar = null).
      const estabId = estabParaFiltrar
      if (estabId) {
        query = query.eq("estabelecimento_id", estabId)
      }

      const { data: vendas, error } = await query

      if (error) throw error

      // Com filtro de forma de pagamento, uma venda dividida conta só pela parte
      // daquela forma (ex.: filtro PIX numa venda PIX 60 + Dinheiro 40 => 60)
      const vendasData = (vendas || []).map((venda) =>
        filtroFormaPagamento !== "TODAS" && venda.forma_pagamento_dividido
          ? {
              ...venda,
              total_amount: partesDaVenda(venda)
                .filter((p) => p.metodo === filtroFormaPagamento)
                .reduce((soma, p) => soma + p.valor, 0),
            }
          : venda
      )


      // ============================================================
      // VENDAS "A PRAZO": só contam nas métricas quando a PARCELA é
      // marcada como paga. Buscamos as parcelas pagas cuja data de
      // pagamento (pago_em) cai dentro do período filtrado — a receita é
      // reconhecida no dia em que o pagamento ocorreu, não no dia em que
      // a venda foi criada.
      // ============================================================
      let parcelasValidas: { sale_id: string; valor: number; pago_em: string }[] = []
      const vendaAPrazoMap = new Map<string, any>()
      // proporção (0 a 1) do valor total da venda que foi paga dentro do período,
      // usada para ratear itens/custo proporcionalmente ao valor reconhecido
      const proporcaoPagaPorVenda = new Map<string, number>()

      if (filtroFormaPagamento === "TODAS" || filtroFormaPagamento === "A_PRAZO") {
        let parcelasQuery = supabase
          .from('sale_installments')
          .select('*')
          .eq('pago', true)
          .gte('pago_em', inicio)
          .lte('pago_em', fim)
        if (estabId) parcelasQuery = parcelasQuery.eq('estabelecimento_id', estabId)
        const { data: parcelasData } = await parcelasQuery
        const parcelasPagas = parcelasData || []

        if (parcelasPagas.length > 0) {
          const saleIdsAPrazo = [...new Set(parcelasPagas.map((p: any) => p.sale_id))]
          let vendasAPrazoQuery = supabase
            .from('sales')
            .select('*')
            .in('id', saleIdsAPrazo)
          if (filtroTipoVenda !== "TODOS" && filtroTipoVenda !== "COMANDA") {
            vendasAPrazoQuery = vendasAPrazoQuery.eq('sale_type', filtroTipoVenda)
          }
          if (estabId) vendasAPrazoQuery = vendasAPrazoQuery.eq('estabelecimento_id', estabId)
          const { data: vendasAPrazoData } = await vendasAPrazoQuery
          ;(vendasAPrazoData || []).forEach((v: any) => vendaAPrazoMap.set(v.id, v))

          // Descarta parcelas cuja venda não passou pelos filtros de tipo/estabelecimento
          parcelasValidas = parcelasPagas.filter((p: any) => vendaAPrazoMap.has(p.sale_id))

          parcelasValidas.forEach((parcela: any) => {
            const venda = vendaAPrazoMap.get(parcela.sale_id)
            const totalVenda = parseFloat(venda.total_amount) || 0
            const valorParcela = parseFloat(parcela.valor) || 0
            const fracao = totalVenda > 0 ? valorParcela / totalVenda : 0
            proporcaoPagaPorVenda.set(
              parcela.sale_id,
              (proporcaoPagaPorVenda.get(parcela.sale_id) || 0) + fracao
            )
          })
        }
      }

      const faturamentoAPrazoPago = parcelasValidas.reduce((sum, p: any) => sum + (parseFloat(p.valor) || 0), 0)
      const faturamentoAPrazoPagoPDV = parcelasValidas
        .filter((p: any) => vendaAPrazoMap.get(p.sale_id)?.sale_type === 'PDV')
        .reduce((sum, p: any) => sum + (parseFloat(p.valor) || 0), 0)
      const faturamentoAPrazoPagoDelivery = parcelasValidas
        .filter((p: any) => vendaAPrazoMap.get(p.sale_id)?.sale_type === 'DELIVERY')
        .reduce((sum, p: any) => sum + (parseFloat(p.valor) || 0), 0)
      // Cada venda a prazo conta como 1 venda no período em que recebeu pagamento
      // (mesmo que tenha mais de uma parcela paga dentro do mesmo período)
      const quantidadeVendasAPrazoPagas = new Set(parcelasValidas.map((p: any) => p.sale_id)).size

      // Vendas registradas em 'sales' (PDV + Delivery) + parcelas de vendas A Prazo pagas no período
      const faturamentoSales = vendasData.reduce((sum, v) => sum + (parseFloat(v.total_amount) || 0), 0) + faturamentoAPrazoPago
      const quantidadeSales = vendasData.length + quantidadeVendasAPrazoPagas
      const unidadesSales = vendasData.reduce((sum, venda) => {
        const itens = Array.isArray(venda.items) ? venda.items : []
        return sum + itens.reduce((itemSum: number, item: any) => itemSum + (item.quantidade || 0), 0)
      }, 0) + Array.from(proporcaoPagaPorVenda.keys()).reduce((sum, saleId) => {
        // Para vendas A Prazo: contabilizar produtos INTEIROS se houve QUALQUER pagamento
        const venda = vendaAPrazoMap.get(saleId)
        const itens = Array.isArray(venda?.items) ? venda.items : []
        return sum + itens.reduce((itemSum: number, item: any) => itemSum + (item.quantidade || 0), 0)
      }, 0)

      // Separar métricas por tipo de venda (PDV vs DELIVERY)
      const vendasPDV = vendasData.filter(v => v.sale_type === 'PDV')
      const vendasDelivery = vendasData.filter(v => v.sale_type === 'DELIVERY')

      const faturamentoPDV = vendasPDV.reduce((sum, v) => sum + (parseFloat(v.total_amount) || 0), 0) + faturamentoAPrazoPagoPDV
      const quantidadeVendasPDV = vendasPDV.length + parcelasValidas.filter((p: any) => vendaAPrazoMap.get(p.sale_id)?.sale_type === 'PDV').length

      const faturamentoDelivery = vendasDelivery.reduce((sum, v) => sum + (parseFloat(v.total_amount) || 0), 0) + faturamentoAPrazoPagoDelivery
      const quantidadeVendasDelivery = vendasDelivery.length + parcelasValidas.filter((p: any) => vendaAPrazoMap.get(p.sale_id)?.sale_type === 'DELIVERY').length
      const ticketMedioDelivery = quantidadeVendasDelivery > 0 ? faturamentoDelivery / quantidadeVendasDelivery : 0

      // Métricas de comandas (finalizadas vão para historico_comandas, não para sales)
      let faturamentoComandas = 0
      let quantidadeVendasComandas = 0
      let unidadesComandas = 0
      // Partes pagas de cada comanda (respeita o filtro de forma de pagamento)
      let comandasPagas: { itens: unknown; partes: { metodo: string; valor: number }[] }[] = []
      if (filtroTipoVenda === 'TODOS' || filtroTipoVenda === 'COMANDA') {
        let comandasQuery = supabase
          .from('historico_comandas')
          .select('total, itens, finalizado_em, forma_pagamento, forma_pagamento_dividido, pagamento_1_tipo, pagamento_1_valor, pagamento_2_tipo, pagamento_2_valor')
          .gte('finalizado_em', inicio)
          .lte('finalizado_em', fim)
        if (estabId) comandasQuery = comandasQuery.eq('estabelecimento_id', estabId)
        const { data: comandasData } = await comandasQuery

        comandasPagas = (comandasData || [])
          .map((c: any) => {
            const partes = partesDaVenda({ ...c, payment_method: c.forma_pagamento, total_amount: c.total })
            return {
              itens: c.itens,
              partes: filtroFormaPagamento === 'TODAS' ? partes : partes.filter((p) => p.metodo === filtroFormaPagamento),
            }
          })
          .filter((c) => c.partes.length > 0)
        const comandas = comandasPagas
        faturamentoComandas = comandas.reduce((sum, c) => sum + c.partes.reduce((s, p) => s + p.valor, 0), 0)
        quantidadeVendasComandas = comandas.length
        unidadesComandas = comandas.reduce((sum, c) => {
          const itens = Array.isArray(c.itens) ? c.itens : []
          return sum + itens.reduce((itemSum: number, item: any) => itemSum + (item.quantidade || 0), 0)
        }, 0)
      }
      const ticketMedioComandas = quantidadeVendasComandas > 0 ? faturamentoComandas / quantidadeVendasComandas : 0

      // Indicadores principais = sales (PDV + Delivery) + Comandas
      const faturamentoTotal = faturamentoSales + faturamentoComandas
      const quantidadeVendas = quantidadeSales + quantidadeVendasComandas
      const ticketMedio = quantidadeVendas > 0 ? faturamentoTotal / quantidadeVendas : 0
      const quantidadeProdutosVendidos = unidadesSales + unidadesComandas

      // Produtos mais vendidos (excluindo consumo interno)
      const produtosMap = new Map<string, { quantidade: number; total: number }>()
      vendasData.forEach(venda => {
        // ✅ Excluir vendas de consumo interno pela sale_type
        if (venda.sale_type === 'INTERNAL_CONSUMPTION') {
          return
        }

        const itens = Array.isArray(venda.items) ? venda.items : []
        itens.forEach((item: any) => {
          const nome = item.produto?.nome || "Produto sem nome"
          const quantidade = item.quantidade || 1
          // Calcular precoTotal = quantidade * preco (se precoTotal não existir)
          const precoUnitario = item.produto?.preco || item.precoUnitario || 0
          const precoTotal = item.precoTotal || (quantidade * precoUnitario)

          const atual = produtosMap.get(nome) || { quantidade: 0, total: 0 }
          produtosMap.set(nome, {
            quantidade: atual.quantidade + quantidade,
            total: atual.total + precoTotal
          })
        })
      })

      // Itens das vendas "A Prazo" entram proporcionalmente ao VALOR pago
      // mas QUANTIDADE é considerada INTEIRA (produtos não são fracionados)
      // (ex.: se 1 de 3 parcelas foi paga, R$ 10 de receita + 3 unidades vendidas)
      proporcaoPagaPorVenda.forEach((fracao, saleId) => {
        const venda = vendaAPrazoMap.get(saleId)
        if (!venda || venda.sale_type === 'INTERNAL_CONSUMPTION') return
        const fracaoCapada = Math.min(fracao, 1)
        const itens = Array.isArray(venda.items) ? venda.items : []
        itens.forEach((item: any) => {
          const nome = item.produto?.nome || "Produto sem nome"
          // ✅ QUANTIDADE: usar valor INTEIRO (produtos não são fracionados)
          const quantidade = item.quantidade || 1
          const precoUnitario = item.produto?.preco || item.precoUnitario || 0
          // ✅ VALOR: usar proporção da receita reconhecida
          const precoTotal = (item.precoTotal || ((item.quantidade || 1) * precoUnitario)) * fracaoCapada

          const atual = produtosMap.get(nome) || { quantidade: 0, total: 0 }
          produtosMap.set(nome, {
            quantidade: atual.quantidade + quantidade,
            total: atual.total + precoTotal
          })
        })
      })

      const produtosMaisVendidos = Array.from(produtosMap.entries())
        .map(([nome, dados]) => ({ nome, ...dados }))
        .sort((a, b) => b.quantidade - a.quantidade)

      // Faturamento por dia
      const vendasPorDiaMap = new Map<string, { total: number; quantidade: number }>()

      vendasData.forEach(venda => {
        const data = format(new Date(venda.created_at), "dd/MM", { locale: ptBR })
        const atual = vendasPorDiaMap.get(data) || { total: 0, quantidade: 0 }
        vendasPorDiaMap.set(data, {
          total: atual.total + (parseFloat(venda.total_amount) || 0),
          quantidade: atual.quantidade + 1
        })
      })

      // Parcelas de vendas "A Prazo" pagas contam no dia em que foram pagas
      parcelasValidas.forEach((parcela: any) => {
        const data = format(new Date(parcela.pago_em), "dd/MM", { locale: ptBR })
        const atual = vendasPorDiaMap.get(data) || { total: 0, quantidade: 0 }
        vendasPorDiaMap.set(data, {
          total: atual.total + (parseFloat(parcela.valor) || 0),
          quantidade: atual.quantidade + 1
        })
      })

      const vendasPorDia = Array.from(vendasPorDiaMap.entries())
        .map(([data, dados]) => ({ data, ...dados }))
        .sort((a, b) => {
          // Ordenar por data (dd/MM)
          const [diaA, mesA] = a.data.split('/').map(Number)
          const [diaB, mesB] = b.data.split('/').map(Number)
          if (mesA !== mesB) return mesA - mesB
          return diaA - diaB
        })

      // Faturamento por categoria
      const categoriasMap = new Map<string, { total: number; quantidade: number }>()
      vendasData.forEach(venda => {
        const itens = Array.isArray(venda.items) ? venda.items : []
        itens.forEach((item: any) => {
          const categoria = item.produto?.categoria || "Sem categoria"
          const quantidade = item.quantidade || 1
          // Calcular precoTotal = quantidade * preco (se precoTotal não existir)
          const precoUnitario = item.produto?.preco || item.precoUnitario || 0
          const precoTotal = item.precoTotal || (quantidade * precoUnitario)

          const atual = categoriasMap.get(categoria) || { total: 0, quantidade: 0 }
          categoriasMap.set(categoria, {
            total: atual.total + precoTotal,
            quantidade: atual.quantidade + quantidade
          })
        })
      })

      // Vendas A Prazo: quantidade INTEIRA, valor PROPORCIONAL
      proporcaoPagaPorVenda.forEach((fracao, saleId) => {
        const venda = vendaAPrazoMap.get(saleId)
        if (!venda) return
        const fracaoCapada = Math.min(fracao, 1)
        const itens = Array.isArray(venda.items) ? venda.items : []
        itens.forEach((item: any) => {
          const categoria = item.produto?.categoria || "Sem categoria"
          // ✅ QUANTIDADE: usar valor INTEIRO (produtos não são fracionados)
          const quantidade = item.quantidade || 1
          const precoUnitario = item.produto?.preco || item.precoUnitario || 0
          // ✅ VALOR: usar proporção da receita reconhecida
          const precoTotal = (item.precoTotal || ((item.quantidade || 1) * precoUnitario)) * fracaoCapada

          const atual = categoriasMap.get(categoria) || { total: 0, quantidade: 0 }
          categoriasMap.set(categoria, {
            total: atual.total + precoTotal,
            quantidade: atual.quantidade + quantidade
          })
        })
      })

      const vendasPorCategoria = Array.from(categoriasMap.entries())
        .map(([categoria, dados]) => ({ categoria, ...dados }))
        .sort((a, b) => b.total - a.total)

      // Faturamento por forma de pagamento (incluindo pedidos em aberto)
      const traduzirFormaPagamento = (forma: string) => {
        const traducoes: Record<string, string> = {
          'CASH': 'Dinheiro',
          'DEBIT': 'Débito',
          'CREDIT': 'Crédito',
          'PIX': 'PIX',
          'dinheiro': 'Dinheiro',
          'cartaoDebito': 'Débito',
          'cartaoCredito': 'Crédito',
          'pix': 'PIX',
          'pixEntrega': 'PIX na Entrega',
          'cartaoVR': 'Cartão VR',
          'cartaoVA': 'Cartão VA',
          'ticketPromo': 'Ticket Promocional'
        }
        return traducoes[forma] || forma
      }

      const formasPagamentoMap = new Map<string, { total: number; quantidade: number }>()

      // Adicionar dados de sales
      // Venda dividida soma cada parte na sua forma de pagamento
      vendasData.forEach(venda => {
        const partes = filtroFormaPagamento !== "TODAS"
          ? [{ metodo: filtroFormaPagamento, valor: parseFloat(venda.total_amount) || 0 }]
          : partesDaVenda(venda)
        partes.forEach(({ metodo, valor }) => {
          const forma = traduzirFormaPagamento(metodo || "Não informado")
          const atual = formasPagamentoMap.get(forma) || { total: 0, quantidade: 0 }
          formasPagamentoMap.set(forma, {
            total: atual.total + valor,
            quantidade: atual.quantidade + 1
          })
        })
      })

      // "A Prazo": soma apenas o valor das parcelas efetivamente pagas dentro do período
      if (parcelasValidas.length > 0) {
        const atual = formasPagamentoMap.get('A Prazo') || { total: 0, quantidade: 0 }
        formasPagamentoMap.set('A Prazo', {
          total: atual.total + faturamentoAPrazoPago,
          quantidade: atual.quantidade + quantidadeVendasAPrazoPagas
        })
      }

      // Comandas finalizadas (mesmos códigos de pagamento das vendas)
      comandasPagas.forEach(({ partes }) => {
        partes.forEach(({ metodo, valor }) => {
          const forma = traduzirFormaPagamento(metodo || "Não informado")
          const atual = formasPagamentoMap.get(forma) || { total: 0, quantidade: 0 }
          formasPagamentoMap.set(forma, { total: atual.total + valor, quantidade: atual.quantidade + 1 })
        })
      })

      const faturamentoPorFormaPagamento = Array.from(formasPagamentoMap.entries())
        .map(([forma, dados]) => ({ forma, ...dados }))
        .sort((a, b) => b.total - a.total)

      // ✅ CÁLCULO DO LUCRO: Faturamento - Σ(custo × quantidade)
      // Buscar custos atuais dos produtos na tabela produtos (funciona para vendas antigas e novas)

      // Coletar todos os IDs de produtos das vendas (excluindo consumo interno)
      const produtoIdsVendas = new Set<string>()
      vendasData.forEach(venda => {
        if (venda.sale_type === 'INTERNAL_CONSUMPTION') return
        const itens = Array.isArray(venda.items) ? venda.items : []
        itens.forEach((item: any) => {
          if (item.produto?.id) produtoIdsVendas.add(item.produto.id)
        })
      })
      // Incluir produtos das vendas "A Prazo" com parcelas pagas no período
      proporcaoPagaPorVenda.forEach((_fracao, saleId) => {
        const venda = vendaAPrazoMap.get(saleId)
        if (!venda || venda.sale_type === 'INTERNAL_CONSUMPTION') return
        const itens = Array.isArray(venda.items) ? venda.items : []
        itens.forEach((item: any) => {
          if (item.produto?.id) produtoIdsVendas.add(item.produto.id)
        })
      })

      // Buscar custos na tabela produtos
      let custosMapProdutos = new Map<string, number>()
      if (produtoIdsVendas.size > 0) {
        let custosQuery = supabase
          .from('produtos')
          .select('id, custo')
          .in('id', Array.from(produtoIdsVendas))

        const { data: custosData } = await custosQuery
        custosData?.forEach((p: any) => {
          custosMapProdutos.set(p.id, parseFloat(p.custo) || 0)
        })
      }

      let custoTotalVendas = 0

      // Custo das vendas em 'sales' (PDV + Delivery, excluindo consumo interno)
      vendasData.forEach(venda => {
        if (venda.sale_type === 'INTERNAL_CONSUMPTION') return

        const itens = Array.isArray(venda.items) ? venda.items : []
        itens.forEach((item: any) => {
          const quantidade = item.quantidade || 1
          const custoPizza = custoUnitarioPizzaParaLucro(item)
          if (custoPizza !== undefined) { custoTotalVendas += custoPizza * quantidade; return }
          const produtoId = item.produto?.id
          // Prioriza custo salvo no JSON; fallback para custo atual da tabela produtos
          const custoNoJson = item.produto?.custo
          const custo = (custoNoJson !== undefined && custoNoJson !== null)
            ? parseFloat(custoNoJson) || 0
            : (produtoId ? custosMapProdutos.get(produtoId) || 0 : 0)
          custoTotalVendas += custo * quantidade
        })
      })

      // Custo proporcional das vendas "A Prazo" com parcelas pagas no período
      // ⚠️ CUSTO: mantém proporcional à receita reconhecida (se recebeu 1/3, custo é 1/3)
      proporcaoPagaPorVenda.forEach((fracao, saleId) => {
        const venda = vendaAPrazoMap.get(saleId)
        if (!venda || venda.sale_type === 'INTERNAL_CONSUMPTION') return
        const fracaoCapada = Math.min(fracao, 1)
        const itens = Array.isArray(venda.items) ? venda.items : []
        itens.forEach((item: any) => {
          const quantidade = (item.quantidade || 1) * fracaoCapada
          const custoPizza = custoUnitarioPizzaParaLucro(item)
          if (custoPizza !== undefined) { custoTotalVendas += custoPizza * quantidade; return }
          const produtoId = item.produto?.id
          const custoNoJson = item.produto?.custo
          const custo = (custoNoJson !== undefined && custoNoJson !== null)
            ? parseFloat(custoNoJson) || 0
            : (produtoId ? custosMapProdutos.get(produtoId) || 0 : 0)
          custoTotalVendas += custo * quantidade
        })
      })

      // Custo das comandas finalizadas
      if (filtroTipoVenda === 'TODOS' || filtroTipoVenda === 'COMANDA') {
        let comandasQuery = supabase
          .from('historico_comandas')
          .select('itens')
          .gte('finalizado_em', inicio)
          .lte('finalizado_em', fim)
        if (estabId) comandasQuery = comandasQuery.eq('estabelecimento_id', estabId)
        const { data: comandasData } = await comandasQuery

        // Coletar IDs de produtos das comandas que ainda não estão no mapa
        const comandas = comandasData || []
        const produtoIdsComandas = new Set<string>()
        comandas.forEach((comanda: any) => {
          const itens = Array.isArray(comanda.itens) ? comanda.itens : []
          itens.forEach((item: any) => {
            const id = item.produto?.id
            if (id && !custosMapProdutos.has(id)) produtoIdsComandas.add(id)
          })
        })

        // Buscar custos dos produtos de comandas que ainda não foram buscados
        if (produtoIdsComandas.size > 0) {
          const { data: custosComandasData } = await supabase
            .from('produtos')
            .select('id, custo')
            .in('id', Array.from(produtoIdsComandas))
          custosComandasData?.forEach((p: any) => {
            custosMapProdutos.set(p.id, parseFloat(p.custo) || 0)
          })
        }

        comandas.forEach((comanda: any) => {
          const itens = Array.isArray(comanda.itens) ? comanda.itens : []
          itens.forEach((item: any) => {
            const quantidade = item.quantidade || 1
            const custoPizza = custoUnitarioPizzaParaLucro(item)
            if (custoPizza !== undefined) { custoTotalVendas += custoPizza * quantidade; return }
            const produtoId = item.produto?.id
            const custoNoJson = item.produto?.custo
            const custo = (custoNoJson !== undefined && custoNoJson !== null)
              ? parseFloat(custoNoJson) || 0
              : (produtoId ? custosMapProdutos.get(produtoId) || 0 : 0)
            custoTotalVendas += custo * quantidade
          })
        })
      }

      const lucroTotal = faturamentoTotal - custoTotalVendas

      console.log('💰 [LUCRO] Cálculo:', {
        faturamentoTotal,
        custoTotalVendas,
        lucroTotal,
        margemLucro: faturamentoTotal > 0 ? ((lucroTotal / faturamentoTotal) * 100).toFixed(2) + '%' : '0%'
      })

      setMetricas({
        faturamentoTotal,
        lucroTotal,
        quantidadeVendas,
        ticketMedio,
        quantidadeProdutosVendidos,
        faturamentoPDV,
        quantidadeVendasPDV,
        faturamentoDelivery,
        quantidadeVendasDelivery,
        ticketMedioDelivery,
        faturamentoComandas,
        quantidadeVendasComandas,
        ticketMedioComandas,
        produtosMaisVendidos,
        vendasPorDia,
        vendasPorCategoria,
        faturamentoPorFormaPagamento
      })
    } catch (error) {
      console.error("Erro ao carregar métricas:", error)
    } finally {
      setLoading(false)
    }
  }

  const formatarMoeda = (valor: number) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL"
    }).format(valor)
  }

  if (loading) {
    return <CarregandoPagina variante="painel" />
  }

  return (
    <div className="container mx-auto p-4 sm:p-6 space-y-6">
      <AbasFinanceiro atual="metricas" />
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Métricas de vendas</h1>
          <p className="text-muted-foreground">Acompanhe o desempenho das vendas da sua loja</p>
        </div>

        {/* Seção de filtros e controles */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Filtros e período</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* Linha 1: Período, datas e botão de relatório */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <Select value={periodo} onValueChange={handlePeriodoChange}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Selecione o período" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Hoje</SelectItem>
                  <SelectItem value="7">Últimos 7 dias</SelectItem>
                  <SelectItem value="15">Últimos 15 dias</SelectItem>
                  <SelectItem value="30">Últimos 30 dias</SelectItem>
                  <SelectItem value="90">Últimos 90 dias</SelectItem>
                  <SelectItem value="all">Todo o período</SelectItem>
                </SelectContent>
              </Select>

              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="w-full justify-start text-left font-normal">
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {dataInicio ? format(dataInicio, "dd/MM/yyyy", { locale: ptBR }) : "Início"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={dataInicio}
                    onSelect={(date) => {
                      if (date) {
                        setDataInicio(date)
                        setPeriodo("custom")
                      }
                    }}
                    locale={ptBR}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>

              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="w-full justify-start text-left font-normal">
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {dataFim ? format(dataFim, "dd/MM/yyyy", { locale: ptBR }) : "Fim"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={dataFim}
                    onSelect={(date) => {
                      if (date) {
                        setDataFim(date)
                        setPeriodo("custom")
                      }
                    }}
                    locale={ptBR}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>

              {ehAdminGeral && (
                <Select value={filtroEstab} onValueChange={setFiltroEstab}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Estabelecimento" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TODOS">Todos os estabelecimentos</SelectItem>
                    {estabs.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <div className="flex items-center justify-end">
                <RelatorioMetricas
                  metricas={metricas}
                  dataInicio={dataInicio}
                  dataFim={dataFim}
                  periodo={periodo}
                />
              </div>
            </div>

            {/* Linha 2: Filtros de pagamento e tipo */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select value={filtroFormaPagamento} onValueChange={setFiltroFormaPagamento}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Forma de pagamento" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TODAS">Todas as formas</SelectItem>
                  <SelectItem value="CASH">Dinheiro</SelectItem>
                  <SelectItem value="DEBIT">Débito</SelectItem>
                  <SelectItem value="CREDIT">Crédito</SelectItem>
                  <SelectItem value="PIX">PIX</SelectItem>
                  <SelectItem value="A_PRAZO">A Prazo (pago)</SelectItem>
                </SelectContent>
              </Select>

              <Select value={filtroTipoVenda} onValueChange={setFiltroTipoVenda}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Tipo de venda" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TODOS">Todos os tipos</SelectItem>
                  <SelectItem value="PDV">PDV</SelectItem>
                  <SelectItem value="DELIVERY">Delivery</SelectItem>
                  <SelectItem value="COMANDA">Comandas</SelectItem>
                </SelectContent>
              </Select>

              {(filtroFormaPagamento !== "TODAS" || filtroTipoVenda !== "TODOS") && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setFiltroFormaPagamento("TODAS")
                    setFiltroTipoVenda("TODOS")
                  }}
                  className="w-full"
                >
                  Limpar filtros
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Indicadores principais */}
      <div className="space-y-3">
        <TituloSecao
          icone={BarChart3}
          acao={(filtroFormaPagamento !== "TODAS" || filtroTipoVenda !== "TODOS") && (
            <span className="rounded-full border border-primary/20 bg-primary/5 px-2.5 py-0.5 text-xs font-medium text-primary">
              Filtros ativos
            </span>
          )}
        >
          Indicadores principais
        </TituloSecao>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <CartaoIndicador
            titulo="Faturamento total"
            valor={formatarMoeda(metricas?.faturamentoTotal || 0)}
            descricao="Total de vendas no período"
            icone={DollarSign}
            tom="primario"
          />
          <CartaoIndicador
            titulo="Lucro"
            valor={formatarMoeda(metricas?.lucroTotal || 0)}
            descricao={
              metricas && metricas.faturamentoTotal > 0
                ? <><span className="font-semibold text-success">{((metricas.lucroTotal / metricas.faturamentoTotal) * 100).toFixed(1)}%</span> de margem</>
                : 'Faturamento menos custos'
            }
            icone={TrendingUp}
            tom={(metricas?.lucroTotal || 0) < 0 ? 'perigo' : 'sucesso'}
            colorirValor
          />
          <CartaoIndicador
            titulo="Quantidade de vendas"
            valor={metricas?.quantidadeVendas || 0}
            descricao="Vendas realizadas"
            icone={ShoppingCart}
            tom="info"
          />
          <CartaoIndicador
            titulo="Ticket médio"
            valor={formatarMoeda(metricas?.ticketMedio || 0)}
            descricao="Valor médio por venda"
            icone={Receipt}
          />
          <CartaoIndicador
            titulo="Produtos vendidos"
            valor={metricas?.quantidadeProdutosVendidos || 0}
            descricao="Unidades vendidas"
            icone={Package}
          />
        </div>
      </div>

      {/* Financeiro: contas a pagar do período e lucro real (lucro das vendas - contas pagas) */}
      {contasPeriodo && (() => {
        const lucroReal = (metricas?.lucroTotal || 0) - contasPeriodo.pago
        const faturamento = metricas?.faturamentoTotal || 0
        return (
          <div className="space-y-3">
            <TituloSecao icone={Landmark}>Resultado do período</TituloSecao>
            <div className="grid gap-4 sm:grid-cols-2">
              <CartaoIndicador
                titulo="Contas pagas no período"
                valor={formatarMoeda(contasPeriodo.pago)}
                descricao={
                  <>
                    {contasPeriodo.qtd} conta(s) paga(s) · {formatarMoeda(contasPeriodo.emAberto)} em aberto
                    {contasPeriodo.vencidas > 0 && <> · <span className="font-semibold text-destructive">{formatarMoeda(contasPeriodo.vencidas)} vencido</span></>}
                  </>
                }
                icone={WalletCards}
                tom="atencao"
                onClick={() => navigate('/sistema/contas-pagar')}
              />
              <CartaoIndicador
                titulo="Lucro real"
                valor={formatarMoeda(lucroReal)}
                descricao={
                  faturamento > 0
                    ? <><span className={lucroReal < 0 ? 'font-semibold text-destructive' : 'font-semibold text-success'}>{((lucroReal / faturamento) * 100).toFixed(1)}%</span> do faturamento · {formatarMoeda(metricas?.lucroTotal || 0)} de lucro − {formatarMoeda(contasPeriodo.pago)} em contas</>
                    : 'Lucro das vendas menos as contas pagas no período'
                }
                icone={Landmark}
                tom={lucroReal < 0 ? 'perigo' : 'sucesso'}
                colorirValor
              />
            </div>
          </div>
        )
      })()}

      {/* Faturamento por canal: um bloco para cada módulo do plano */}
      {(() => {
        const canais = [
          {
            chave: 'PDV',
            ativo: permissoes.podeAcessarPDV,
            titulo: 'Loja física (PDV)',
            icone: Store,
            faturamento: metricas?.faturamentoPDV || 0,
            quantidade: metricas?.quantidadeVendasPDV || 0,
          },
          {
            chave: 'DELIVERY',
            ativo: permissoes.podeAcessarPedidos,
            titulo: 'Pedidos online (Delivery)',
            icone: Truck,
            faturamento: metricas?.faturamentoDelivery || 0,
            quantidade: metricas?.quantidadeVendasDelivery || 0,
          },
          {
            chave: 'COMANDA',
            ativo: permissoes.podeAcessarComandas,
            titulo: 'Comandas',
            icone: ClipboardList,
            faturamento: metricas?.faturamentoComandas || 0,
            quantidade: metricas?.quantidadeVendasComandas || 0,
          },
        ].filter(c => c.ativo && (filtroTipoVenda === 'TODOS' || filtroTipoVenda === c.chave))

        if (canais.length === 0) return null
        return (
          <div className="space-y-3">
            <TituloSecao icone={Store}>Faturamento por canal</TituloSecao>
            <div className={`grid gap-4 sm:grid-cols-2 ${canais.length >= 3 ? 'xl:grid-cols-3' : ''}`}>
              {canais.map(canal => (
                <CartaoIndicador
                  key={canal.chave}
                  titulo={canal.titulo}
                  valor={formatarMoeda(canal.faturamento)}
                  descricao={`${canal.quantidade} ${canal.quantidade === 1 ? 'venda' : 'vendas'} · Ticket médio: ${formatarMoeda(canal.quantidade ? canal.faturamento / canal.quantidade : 0)}`}
                  icone={canal.icone}
                  tom="primario"
                />
              ))}
            </div>
          </div>
        )
      })()}

      {/* Gráficos */}
      <Tabs defaultValue="vendas" className="space-y-4">
        <div className="overflow-x-auto -mx-6 px-6 md:mx-0 md:px-0">
          <TabsList className="inline-flex w-auto min-w-full md:w-full">
            <TabsTrigger value="vendas" className="whitespace-nowrap">Vendas</TabsTrigger>
            <TabsTrigger value="produtos" className="whitespace-nowrap">Produtos</TabsTrigger>
            <TabsTrigger value="categorias" className="whitespace-nowrap">Categorias</TabsTrigger>
            <TabsTrigger value="pagamento" className="whitespace-nowrap">Formas de pagamento</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="vendas" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Faturamento diário</CardTitle>
              <CardDescription>Evolução do faturamento ao longo do período</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartContainer
                config={{
                  total: {
                    label: "Faturamento",
                    color: "#2a78d6",
                  },
                  quantidade: {
                    label: "Quantidade",
                    color: "#eb6834",
                  },
                } satisfies ChartConfig}
                className="aspect-auto h-[350px] w-full"
              >
                <LineChart
                  accessibilityLayer
                  data={metricas?.vendasPorDia || []}
                  margin={{
                    left: 12,
                    right: 12,
                  }}
                >
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="data"
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={64}
                    tick={{ fontSize: 11 }}
                    tickFormatter={(value) => moedaCurta(Number(value))}
                  />
                  <ChartTooltip
                    content={<ChartTooltipContent />}
                  />
                  <Legend />
                  <Line
                    dataKey="total"
                    name="Faturamento (R$)"
                    type="monotone"
                    stroke="var(--color-total)"
                    strokeWidth={3}
                    dot={{
                      fill: "var(--color-total)",
                      r: 4,
                    }}
                    activeDot={{
                      r: 6,
                    }}
                  />
                </LineChart>
              </ChartContainer>
            </CardContent>
            <CardFooter className="flex-col items-start gap-2 text-sm">
              <div className="text-muted-foreground leading-none">
                Faturamento total: {formatarMoeda(metricas?.faturamentoTotal || 0)} | Ticket médio: {formatarMoeda(metricas?.ticketMedio || 0)}
              </div>
            </CardFooter>
          </Card>
        </TabsContent>

        <TabsContent value="produtos" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Produtos mais vendidos</CardTitle>
              <CardDescription>Top 10 produtos com maior saída</CardDescription>
            </CardHeader>
            <CardContent className="px-2 md:px-6">
              <ChartContainer
                config={{
                  quantidade: {
                    label: "Quantidade",
                    color: "var(--chart-1)",
                  },
                } satisfies ChartConfig}
                className="aspect-auto w-full"
                style={{ height: alturaBarras(Math.min(metricas?.produtosMaisVendidos.length || 0, 10)) }}
              >
                <BarChart
                  accessibilityLayer
                  data={metricas?.produtosMaisVendidos.slice(0, 10) || []}
                  layout="vertical"
                  margin={{
                    left: 0,
                    right: 8,
                  }}
                >
                  <XAxis type="number" dataKey="quantidade" hide />
                  <YAxis
                    dataKey="nome"
                    type="category"
                    tickLine={false}
                    tickMargin={4}
                    axisLine={false}
                    width={112}
                    interval={0}
                    tick={{ fontSize: 11 }}
                    tickFormatter={(value) => encurtar(String(value), 16)}
                  />
                  <ChartTooltip
                    cursor={false}
                    content={<ChartTooltipContent />}
                  />
                  <Bar dataKey="quantidade" fill="var(--color-quantidade)" radius={5} />
                </BarChart>
              </ChartContainer>
            </CardContent>
            <CardFooter className="flex-col items-start gap-2 text-sm">
              <div className="text-muted-foreground leading-none">
                Mostrando os {metricas?.produtosMaisVendidos?.length || 0} produtos mais vendidos
              </div>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Faturamento por produto</CardTitle>
              <CardDescription>Receita gerada por cada produto</CardDescription>
            </CardHeader>
            <CardContent className="px-2 md:px-6">
              <ChartContainer
                config={{
                  total: {
                    label: "Total (R$)",
                    color: "var(--chart-1)",
                  },
                } satisfies ChartConfig}
                className="aspect-auto w-full"
                style={{ height: alturaBarras(metricas?.produtosMaisVendidos.length || 0) }}
              >
                <BarChart
                  accessibilityLayer
                  data={metricas?.produtosMaisVendidos || []}
                  layout="vertical"
                  margin={{
                    left: 0,
                    right: 8,
                  }}
                >
                  <XAxis type="number" dataKey="total" hide />
                  <YAxis
                    dataKey="nome"
                    type="category"
                    tickLine={false}
                    tickMargin={4}
                    axisLine={false}
                    width={112}
                    interval={0}
                    tick={{ fontSize: 11 }}
                    tickFormatter={(value) => encurtar(String(value), 16)}
                  />
                  <ChartTooltip
                    cursor={false}
                    content={<ChartTooltipContent />}
                  />
                  <Bar dataKey="total" fill="var(--color-total)" radius={5} />
                </BarChart>
              </ChartContainer>
            </CardContent>
            <CardFooter className="flex-col items-start gap-2 text-sm">
              <div className="flex gap-2 leading-none font-medium">
                <TrendingUp className="h-4 w-4" />
                Receita total dos produtos listados
              </div>
            </CardFooter>
          </Card>
          </div>
        </TabsContent>

        <TabsContent value="categorias" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Faturamento por categoria</CardTitle>
                <CardDescription>Distribuição do faturamento por categoria de produtos</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={metricas?.vendasPorCategoria || []}
                      cx="50%"
                      cy="45%"
                      innerRadius="45%"
                      outerRadius="75%"
                      paddingAngle={1}
                      fill="var(--chart-1)"
                      dataKey="total"
                      nameKey="categoria"
                    >
                      {metricas?.vendasPorCategoria.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: number) => formatarMoeda(value)}
                      {...ESTILO_TOOLTIP}
                    />
                    <Legend
                      iconType="circle"
                      iconSize={8}
                      wrapperStyle={{ fontSize: 12, lineHeight: '20px' }}
                      formatter={legendaComPercentual(metricas?.vendasPorCategoria || [])}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Volume de vendas por categoria</CardTitle>
                <CardDescription>Quantidade de produtos vendidos por categoria</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart
                    data={metricas?.vendasPorCategoria || []}
                    margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis
                      dataKey="categoria"
                      interval={0}
                      tick={{ fontSize: 11 }}
                      tickLine={false}
                      angle={(metricas?.vendasPorCategoria.length || 0) > 3 ? -35 : 0}
                      textAnchor={(metricas?.vendasPorCategoria.length || 0) > 3 ? 'end' : 'middle'}
                      height={(metricas?.vendasPorCategoria.length || 0) > 3 ? 64 : 30}
                      tickFormatter={(value) => encurtar(String(value), 12)}
                    />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                    <Tooltip cursor={{ fill: 'var(--muted)' }} {...ESTILO_TOOLTIP} />
                    <Bar dataKey="quantidade" fill="var(--chart-1)" name="Quantidade" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="pagamento" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="py-0">
              <CardHeader className="flex flex-col items-stretch border-b !p-0 sm:flex-row">
                <div className="flex flex-1 flex-col justify-center gap-1 px-6 pt-4 pb-3 sm:!py-6">
                  <CardTitle>Vendas por forma de pagamento</CardTitle>
                  <CardDescription>Análise de vendas por método de pagamento</CardDescription>
                </div>
                <div className="flex">
                  {["total", "quantidade"].map((key) => {
                    const totalValue = metricas?.faturamentoPorFormaPagamento?.reduce((acc, curr) =>
                      acc + (key === "total" ? curr.total : curr.quantidade), 0) || 0
                    return (
                      <button
                        key={key}
                        data-active={activeChartPagamento === key}
                        className="data-[active=true]:bg-muted/50 relative z-30 flex flex-1 flex-col justify-center gap-1 border-t px-6 py-4 text-left even:border-l sm:border-t-0 sm:border-l sm:px-8 sm:py-6"
                        onClick={() => setActiveChartPagamento(key as "total" | "quantidade")}
                      >
                        <span className="text-muted-foreground text-xs">
                          {key === "total" ? "Valor Total" : "Quantidade"}
                        </span>
                        <span className="text-lg leading-none font-bold sm:text-3xl">
                          {key === "total" ? formatarMoeda(totalValue) : totalValue}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </CardHeader>
              <CardContent className="px-2 sm:p-6">
                <ChartContainer
                  config={{
                    total: {
                      label: "Total (R$)",
                      color: "#2a78d6",
                    },
                    quantidade: {
                      label: "Quantidade",
                      color: "#eb6834",
                    },
                  } satisfies ChartConfig}
                  className="aspect-auto h-[250px] w-full"
                >
                  <BarChart
                    accessibilityLayer
                    data={metricas?.faturamentoPorFormaPagamento || []}
                    margin={{
                      left: 12,
                      right: 12,
                    }}
                  >
                    <CartesianGrid vertical={false} />
                    <XAxis
                      dataKey="forma"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                      interval={0}
                      tick={{ fontSize: 11 }}
                      tickFormatter={(value) => encurtar(formaCurta(String(value)), 12)}
                    />
                    <ChartTooltip
                      content={
                        <ChartTooltipContent className="w-[160px]" />
                      }
                    />
                    <Bar
                      dataKey={activeChartPagamento}
                      fill={`var(--color-${activeChartPagamento})`}
                      radius={8}
                    />
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Distribuição de pagamentos</CardTitle>
                <CardDescription>Percentual de faturamento por forma de pagamento</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={metricas?.faturamentoPorFormaPagamento || []}
                      cx="50%"
                      cy="45%"
                      innerRadius="45%"
                      outerRadius="75%"
                      paddingAngle={1}
                      fill="var(--chart-1)"
                      dataKey="total"
                      nameKey="forma"
                    >
                      {metricas?.faturamentoPorFormaPagamento.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: number) => formatarMoeda(value)}
                      {...ESTILO_TOOLTIP}
                    />
                    <Legend
                      iconType="circle"
                      iconSize={8}
                      wrapperStyle={{ fontSize: 12, lineHeight: '20px' }}
                      formatter={legendaComPercentual(metricas?.faturamentoPorFormaPagamento || [])}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Seção de Consumo Interno */}
      <div className="space-y-4">
        <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          Consumo interno
        </h3>

        {/* Card resumo + Gráfico de evolução */}
        <div className="grid gap-4 md:grid-cols-3">
          <div className="md:col-span-1">
            <CardConsumoInterno
              dataInicio={dataInicio}
              dataFim={dataFim}
            />
          </div>
          <div className="md:col-span-2">
            <LineChartConsumoInterno
              dataInicio={dataInicio}
              dataFim={dataFim}
            />
          </div>
        </div>

        {/* Tabela de produtos consumidos */}
        <ListaConsumoInterno
          dataInicio={dataInicio}
          dataFim={dataFim}
        />
      </div>
    </div>
  )
}
