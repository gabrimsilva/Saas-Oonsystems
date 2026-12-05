import { useState, useEffect, useRef, Suspense } from "react"
import { lazyComRecarga } from "@/lib/lazyComRecarga"
import ErroInesperado from "@/components/ErroInesperado"
import { BrowserRouter as Router, Routes, Route, Navigate, useParams, useLocation, useNavigate } from "react-router-dom"
import AppLayout from "@/components/layout/AppLayout"
import { authService } from "@/services"
import { plataformaService } from "@/services/plataformaService"
import { ConfigProvider } from "@/contexts/ConfigContext"
import { ErrorProvider } from "@/contexts/ErrorContext"
import { EstabelecimentoProvider, useEstabelecimento } from "@/contexts/EstabelecimentoContext"
import { TemaClienteProvider } from "@/contexts/TemaClienteContext"
import { EstabelecimentoPublicoProvider } from "@/contexts/EstabelecimentoPublicoContext"
import { preCarregarConfiguracoes } from "@/lib/configService"
import { useImpressaoAutomaticaGlobal } from "@/hooks/useImpressaoAutomaticaGlobal"
import { usePermissoes } from "@/hooks/usePermissoes"
import SEOHead from "@/components/SEOHead"
import { Toaster } from "react-hot-toast"
import { ConfirmacaoGlobal } from "@/components/ui/confirmar"
import { AlertCircle } from "lucide-react"

// Lazy loading das páginas principais
const Login = lazyComRecarga(() => import("@/pages/Login"))
const UsuarioBloqueado = lazyComRecarga(() => import("@/pages/UsuarioBloqueado"))
const Dashboard = lazyComRecarga(() => import("@/pages/Dashboard"))
const Funcionarios = lazyComRecarga(() => import("@/pages/Funcionarios"))
const NovoFuncionario = lazyComRecarga(() => import("@/pages/NovoFuncionario"))
const EditarFuncionario = lazyComRecarga(() => import("@/pages/EditarFuncionario"))
const Produtos = lazyComRecarga(() => import("@/pages/Produtos"))
const NovoProduto = lazyComRecarga(() => import("@/pages/NovoProduto"))
const EditarProduto = lazyComRecarga(() => import("@/pages/EditarProduto"))
const Pedidos = lazyComRecarga(() => import("@/pages/Pedidos"))
const Historico = lazyComRecarga(() => import("@/pages/Historico"))
const AguardandoPagamento = lazyComRecarga(() => import("@/pages/AguardandoPagamento"))
const Estoque = lazyComRecarga(() => import("@/pages/Estoque"))
const EstoqueProdutos = lazyComRecarga(() => import("@/pages/EstoqueProdutos"))
const HistoricoMovimentacoes = lazyComRecarga(() => import("@/pages/HistoricoMovimentacoes"))
const NovoItemEstoque = lazyComRecarga(() => import("@/pages/NovoItemEstoque"))
const EditarItemEstoque = lazyComRecarga(() => import("@/pages/EditarItemEstoque"))
const Categorias = lazyComRecarga(() => import("@/pages/Categorias"))
const NovaCategoria = lazyComRecarga(() => import("@/pages/NovaCategoria"))
const EditarCategoria = lazyComRecarga(() => import("@/pages/EditarCategoria"))
const Configuracoes = lazyComRecarga(() => import("@/pages/ConfiguracoesIndex"))
const PDV = lazyComRecarga(() => import("@/pages/PDV"))

const Comandas = lazyComRecarga(() => import("@/pages/Comandas"))
const HistoricoVendas = lazyComRecarga(() => import("@/pages/HistoricoVendas"))
const HistoricoComandas = lazyComRecarga(() => import("@/pages/HistoricoComandas"))
const CatalogoPage = lazyComRecarga(() => import("@/pages/CatalogoPage"))
const PedidoCatalogoStatus = lazyComRecarga(() => import("@/pages/PedidoCatalogoStatus"))
const MeusPedidosCatalogo = lazyComRecarga(() => import("@/pages/MeusPedidosCatalogo"))
const AvaliarEstabelecimento = lazyComRecarga(() => import("@/pages/AvaliarEstabelecimento"))
const Metricas = lazyComRecarga(() => import("@/pages/Metricas"))
const ContasPagar = lazyComRecarga(() => import("@/features/financeiro/telas/ContasPagarPage"))
const ContasReceber = lazyComRecarga(() => import("@/features/financeiro/telas/ContasReceberPage"))
const Fornecedores = lazyComRecarga(() => import("@/features/financeiro/telas/FornecedoresPage"))
const HistoricoCaixas = lazyComRecarga(() => import("@/features/caixa/HistoricoCaixasPage"))
const TermosUso = lazyComRecarga(() => import("@/pages/TermosUso"))
const PoliticasPrivacidade = lazyComRecarga(() => import("@/pages/PoliticasPrivacidade"))
const Estabelecimentos = lazyComRecarga(() => import("@/pages/Estabelecimentos"))
const Usuarios = lazyComRecarga(() => import("@/pages/Usuarios"))
const Auditoria = lazyComRecarga(() => import("@/pages/Auditoria"))
const MeuPlano = lazyComRecarga(() => import("@/pages/MeuPlano"))
const Sugestoes = lazyComRecarga(() => import("@/pages/Sugestoes"))
const Entregadores = lazyComRecarga(() => import("@/features/entregadores/EntregadoresPage"))
const ConfiguracoesDelivery = lazyComRecarga(() => import("@/features/delivery/ConfiguracoesDeliveryPage"))
const Complementos = lazyComRecarga(() => import("@/features/complementos/ComplementosPage"))
const PizzariaCombos = lazyComRecarga(() => import("@/features/pizzaria/telas/CombosPage"))
const PizzariaLinhas = lazyComRecarga(() => import("@/features/pizzaria/telas/LinhasPage"))
const FiscalVisaoGeral = lazyComRecarga(() => import("@/features/fiscal/telas/VisaoGeralFiscalPage"))
const FiscalNotas = lazyComRecarga(() => import("@/features/fiscal/telas/NotasFiscaisPage"))
const FiscalPendencias = lazyComRecarga(() => import("@/features/fiscal/telas/PendenciasFiscaisPage"))
const FiscalConfiguracoes = lazyComRecarga(() => import("@/features/fiscal/telas/ConfiguracoesFiscaisPage"))
const PizzariaTamanhos = lazyComRecarga(() => import("@/features/pizzaria/telas/TamanhosPage"))
const PizzariaSabores = lazyComRecarga(() => import("@/features/pizzaria/telas/SaboresPage"))
const PizzariaComplementos = lazyComRecarga(() => import("@/features/pizzaria/telas/ComplementosPage"))
const PizzariaConfiguracoes = lazyComRecarga(() => import("@/features/pizzaria/telas/ConfiguracoesPizzariaPage"))
const PlataformaLayout = lazyComRecarga(() => import("@/pages/plataforma/PlataformaLayout"))
// Vitrine do design system: só existe em desenvolvimento
const VitrineUI = import.meta.env.DEV ? lazyComRecarga(() => import("@/pages/dev/VitrineUI")) : null
const PlataformaClientes = lazyComRecarga(() => import("@/pages/plataforma/ClientesPage"))
const PlataformaMensalidades = lazyComRecarga(() => import("@/pages/plataforma/MensalidadesPage"))
const PlataformaFinanceiro = lazyComRecarga(() => import("@/pages/plataforma/FinanceiroPage"))
const PlataformaContasPagar = lazyComRecarga(() => import("@/pages/plataforma/ContasPagarPage"))
const PlataformaAlertas = lazyComRecarga(() => import("@/pages/plataforma/AlertasPage"))
const PlataformaSugestoes = lazyComRecarga(() => import("@/pages/plataforma/SugestoesPage"))
const PlataformaPlanos = lazyComRecarga(() => import("@/pages/plataforma/PlanosPage"))
const PlataformaAuditoria = lazyComRecarga(() => import("@/pages/plataforma/AuditoriaPage"))
const Cadastro = lazyComRecarga(() => import("@/pages/Cadastro"))
const RecuperarSenha = lazyComRecarga(() => import("@/pages/RecuperarSenha"))
const RedefinirSenha = lazyComRecarga(() => import("@/pages/RedefinirSenha"))

// Componente de loading
const LoadingSpinner = () => (
  <div className="min-h-screen bg-muted/50 flex items-center justify-center">
    <div className="text-center">
      <div className="w-8 h-8 border-2 border-destructive border-t-transparent rounded-full animate-spin mx-auto mb-4" />
      <p className="text-muted-foreground">Carregando...</p>
    </div>
  </div>
)

// Componente para proteger rotas administrativas
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const currentUserIdRef = useRef<string | null>(null)

  // 🐛 DEBUG: Log para verificar remontagem do ProtectedRoute
  useEffect(() => {
    console.log('🔐 [PROTECTED] ProtectedRoute montado/atualizado')
    return () => {
      console.log('❌ [PROTECTED] ProtectedRoute desmontado')
    }
  }, [])

  useEffect(() => {
    const checkAuth = async () => {
      try {
        const session = await authService.getSession()
        setIsAuthenticated(!!session)
        currentUserIdRef.current = session?.user?.id || null

        // Verificar se o usuário está bloqueado
        if (session?.user) {
          const bloqueado = await authService.isBloqueado()
          if (bloqueado) {
            await authService.logout()
            window.location.href = '/usuario-bloqueado'
            return
          }
        }
      } catch (error) {
        console.error('Erro ao verificar autenticação:', error)
      } finally {
        setIsLoading(false)
      }
    }

    checkAuth()

    const { data: { subscription } } = authService.onAuthStateChange((event, session) => {
      // Sempre atualizar em SIGNED_OUT
      if (event === 'SIGNED_OUT') {
        setIsAuthenticated(false)
        currentUserIdRef.current = null
        setIsLoading(false)
        return
      }

      // Para SIGNED_IN, verificar se o usuário mudou
      if (event === 'SIGNED_IN') {
        const newUserId = session?.user?.id

        if (newUserId && newUserId !== currentUserIdRef.current) {
          // Verificar se está bloqueado
          authService.isBloqueado().then(bloqueado => {
            if (bloqueado) {
              authService.logout().then(() => {
                window.location.href = '/usuario-bloqueado'
              })
            } else {
              setIsAuthenticated(!!session)
              currentUserIdRef.current = newUserId
              setIsLoading(false)
            }
          })
        }
        return
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-white text-center">
          <div className="w-8 h-8 border-2 border-white border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p>Carregando...</p>
        </div>
      </div>
    )
  }

  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />
}

// Componente para o sistema administrativo com rotas
function AdminSystem() {
  const location = useLocation()
  const navigate = useNavigate()
  const { permissoes, podeAcessarPagina, isLoading: loadingPermissoes, statusFiscal } = usePermissoes()
  const {
    estabelecimentoAtual,
    loading: loadingEstab,
    erro: erroEstab,
  } = useEstabelecimento()

  // 🐛 DEBUG: Log para verificar remontagem do AdminSystem
  useEffect(() => {
    console.log('🏢 [ADMIN] AdminSystem montado/atualizado')
    return () => {
      console.log('❌ [ADMIN] AdminSystem desmontado')
    }
  }, [])

  // 🔄 PERSISTÊNCIA DA ÚLTIMA ROTA ACESSADA
  // Salva a rota atual no localStorage sempre que o usuário navega
  useEffect(() => {
    if (location.pathname.startsWith('/sistema/') && location.pathname !== '/sistema/') {
      localStorage.setItem('oonsystems_last_admin_route', location.pathname)
    }
  }, [location.pathname])

  // Restaura a última rota quando o componente monta (usuário volta ao sistema)
  useEffect(() => {
    const lastRoute = localStorage.getItem('oonsystems_last_admin_route')
    // Se está na rota raiz /sistema/ e existe uma última rota salva, redirecionar
    if (location.pathname === '/sistema/' && lastRoute && lastRoute !== '/sistema/') {
      navigate(lastRoute, { replace: true })
    }
  }, []) // Executa apenas uma vez no mount

  // Determinar a página atual baseada na URL (sem parâmetros)
  const currentPage = location.pathname.replace('/sistema/', '').split('/')[0] || 'dashboard'

  const handleLogout = async () => {
    try {
      await authService.logout()
      navigate('/', { replace: true })
    } catch (error) {
      console.error('Erro ao fazer logout:', error)
    }
  }

  const handleBackToCustomer = () => {
    navigate('/', { replace: true })
  }

  // Mostrar loading enquanto carrega permissões
  // Páginas fiscais dependem da situação do recurso no estabelecimento
  if (loadingPermissoes || (currentPage.startsWith('fiscal-') && !statusFiscal.carregado && !!estabelecimentoAtual)) {
    return <LoadingSpinner />
  }

  // Verificar se o usuário tem permissão para acessar a página
  if (!podeAcessarPagina(currentPage)) {
    return (
      <AppLayout
        onLogout={handleLogout}
        onToggleView={handleBackToCustomer}
        currentPage={currentPage}
      >
        <div className="min-h-screen bg-muted/50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-card rounded-lg shadow-lg p-8 text-center">
            <AlertCircle className="h-16 w-16 text-destructive mx-auto mb-4" />
            <h2 className="text-2xl font-bold text-foreground mb-2">Acesso negado</h2>
            <p className="text-muted-foreground mb-6">
              Você não tem permissão para acessar esta página.
            </p>
            <div className="text-sm text-muted-foreground mb-4">
              <p>Seu nível de acesso: <strong>{permissoes.funcao || 'Administrador'}</strong></p>
              <p className="mt-2">Página solicitada: <strong>{currentPage}</strong></p>
            </div>
            {permissoes.funcao === 'entregador' && (
              <p className="text-sm text-muted-foreground mb-4">
                Entregadores não têm acesso à área administrativa.
              </p>
            )}
            {permissoes.funcao === 'garcom' && (
              <p className="text-sm text-muted-foreground mb-4">
                Garçons têm acesso apenas à área de Comandas.
              </p>
            )}
            {permissoes.funcao === 'atendente' && (
              <p className="text-sm text-muted-foreground mb-4">
                Atendentes têm acesso a Comandas, Pedidos e PDV.
              </p>
            )}
          </div>
        </div>
      </AppLayout>
    )
  }

  return (
    <AppLayout
      onLogout={handleLogout}
      onToggleView={handleBackToCustomer}
      currentPage={currentPage}
    >
      {loadingEstab ? (
        <LoadingSpinner />
      ) : !estabelecimentoAtual ? (
        // Sem estabelecimento selecionado/vinculado: solicitar seleção (Req 9.2, 11.4, 11.5)
        <div className="min-h-[60vh] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-card rounded-lg shadow-lg p-8 text-center">
            <AlertCircle className="h-16 w-16 text-warning-foreground mx-auto mb-4" />
            <h2 className="text-2xl font-bold text-foreground mb-2">Selecione um estabelecimento</h2>
            <p className="text-muted-foreground">
              {erroEstab || 'Escolha um estabelecimento no seletor do topo para visualizar os dados.'}
            </p>
          </div>
        </div>
      ) : (
        <ErroInesperado key={location.pathname}>
        <Suspense fallback={<LoadingSpinner />}>
          <Routes>
          <Route path="/" element={<Navigate to="/sistema/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/pdv" element={<PDV />} />
          <Route path="/historico-vendas" element={<HistoricoVendas />} />
          <Route path="/comandas" element={<Comandas />} />
          <Route path="/historico-comandas" element={<HistoricoComandas />} />

          <Route path="/metricas" element={<Metricas />} />
          {/* Financeiro (abas ao lado das Métricas) */}
          <Route path="/contas-pagar" element={<ContasPagar />} />
          <Route path="/contas-receber" element={<ContasReceber />} />
          <Route path="/fornecedores" element={<Fornecedores />} />
          <Route path="/historico-caixas" element={<HistoricoCaixas />} />

          {/* Funcionários */}
          <Route path="/funcionarios" element={<Funcionarios />} />
          <Route path="/novo-funcionario" element={<NovoFuncionario />} />
          <Route path="/editar-funcionario/:id" element={<EditarFuncionario />} />

          {/* Produtos */}
          <Route path="/produtos" element={<Produtos />} />
          <Route path="/novo-produto" element={<NovoProduto />} />
          <Route path="/editar-produto/:id" element={<EditarProduto />} />

          {/* Pedidos */}
          <Route path="/pedidos" element={<Pedidos />} />
          <Route path="/historico" element={<Historico />} />
          <Route path="/aguardando-pagamento" element={<AguardandoPagamento />} />

          {/* Estoque */}
          <Route path="/estoque" element={<Estoque />} />
          <Route path="/estoque-produtos" element={<EstoqueProdutos />} />
          <Route path="/historico-movimentacoes" element={<HistoricoMovimentacoes />} />
          <Route path="/novo-item-estoque" element={<NovoItemEstoque />} />
          <Route path="/editar-item-estoque/:id" element={<EditarItemEstoque />} />

          {/* Categorias */}
          <Route path="/categorias" element={<Categorias />} />
          <Route path="/nova-categoria" element={<NovaCategoria />} />
          <Route path="/editar-categoria/:id" element={<EditarCategoria />} />

          {/* Configurações */}
          <Route path="/configuracoes" element={<Configuracoes initialPage="index" />} />
          <Route path="/configuracoes-gerais" element={<Configuracoes initialPage="gerais" />} />
          <Route path="/configuracoes-horario" element={<Configuracoes initialPage="horario" />} />
          <Route path="/configuracoes-delivery" element={<ConfiguracoesDelivery />} />
          <Route path="/entregadores" element={<Entregadores />} />
          <Route path="/complementos" element={<Complementos />} />
          <Route path="/configuracoes-pagamento" element={<Configuracoes initialPage="pagamento" />} />
          <Route path="/configuracoes-visuais" element={<Configuracoes initialPage="visuais" />} />
          <Route path="/configuracoes-impressao" element={<Configuracoes initialPage="impressao" />} />
          <Route path="/configuracoes-notificacao" element={<Configuracoes initialPage="notificacao" />} />
          <Route path="/configuracoes-tema" element={<Configuracoes initialPage="tema" />} />

          {/* Multi-estabelecimento */}
          <Route path="/estabelecimentos" element={<Estabelecimentos />} />
          <Route path="/usuarios" element={<Usuarios />} />
          <Route path="/auditoria" element={<Auditoria />} />
          <Route path="/meu-plano" element={<MeuPlano />} />
          <Route path="/sugestoes" element={<Sugestoes />} />

          {/* Pizzaria (módulo opcional) */}
          <Route path="/pizzaria-linhas" element={<PizzariaLinhas />} />
          <Route path="/pizzaria-combos" element={<PizzariaCombos />} />
          <Route path="/pizzaria-tamanhos" element={<PizzariaTamanhos />} />
          <Route path="/pizzaria-sabores" element={<PizzariaSabores />} />
          <Route path="/pizzaria-bordas" element={<PizzariaComplementos tipo="borda" />} />
          <Route path="/pizzaria-adicionais" element={<PizzariaComplementos tipo="adicional" />} />
          <Route path="/pizzaria-configuracoes" element={<PizzariaConfiguracoes />} />

          {/* Fiscal (recurso adicional por estabelecimento) */}
          <Route path="/fiscal-visao-geral" element={<FiscalVisaoGeral />} />
          <Route path="/fiscal-notas" element={<FiscalNotas />} />
          <Route path="/fiscal-pendencias" element={<FiscalPendencias />} />
          <Route path="/fiscal-configuracoes" element={<FiscalConfiguracoes />} />

          {/* Rota padrão */}
          <Route path="*" element={<Navigate to="/sistema/dashboard" replace />} />
        </Routes>
      </Suspense>
        </ErroInesperado>
      )}
    </AppLayout>
  )
}

// Componente de Login
function LoginPage() {
  const handleLogin = async (_credentials: { login: string; senha: string }) => {
    // Após login bem-sucedido: administração da plataforma ou sistema do cliente
    const adminPlataforma = await plataformaService.ehAdminPlataforma()
    window.location.href = adminPlataforma ? '/plataforma' : '/sistema'
  }

  return (
    <Suspense fallback={<LoadingSpinner />}>
      <Login onLogin={handleLogin} />
    </Suspense>
  )
}

// Link do delivery antigo, sem a loja no endereço
function LinkAntigoPage() {
  return (
    <div className="min-h-dvh bg-muted/50 flex items-center justify-center p-4">
      <div className="max-w-sm text-center bg-card border border-border rounded-xl p-6">
        <h1 className="text-lg font-semibold text-foreground">Este link mudou</h1>
        <p className="text-sm text-muted-foreground mt-2">
          Os pedidos agora são feitos e acompanhados pelo link da loja. Peça à loja o endereço do catálogo
          e use a opção "Meus pedidos" para acompanhar seus pedidos.
        </p>
      </div>
    </div>
  )
}

// ============================================================================
// Fluxos públicos por slug (multi-estabelecimento) — /:slug, /:slug/pedido/:id, /:slug/avaliar
// ============================================================================
function SlugCatalogoPage() {
  const { slug } = useParams<{ slug: string }>()
  return (
    <EstabelecimentoPublicoProvider slug={slug}>
      <Suspense fallback={<LoadingSpinner />}>
        <CatalogoPage />
      </Suspense>
    </EstabelecimentoPublicoProvider>
  )
}

// O pedido é feito no carrinho do próprio catálogo (Edge Function catalogo-pedidos)
function SlugCheckoutPage() {
  const { slug } = useParams<{ slug: string }>()
  return <Navigate to={`/${slug}`} replace />
}

function SlugPedidoStatusPage() {
  const { slug } = useParams<{ slug: string }>()
  return (
    <EstabelecimentoPublicoProvider slug={slug}>
      <Suspense fallback={<LoadingSpinner />}>
        <PedidoCatalogoStatus />
      </Suspense>
    </EstabelecimentoPublicoProvider>
  )
}

function SlugMeusPedidosPage() {
  const { slug } = useParams<{ slug: string }>()
  return (
    <EstabelecimentoPublicoProvider slug={slug}>
      <Suspense fallback={<LoadingSpinner />}>
        <MeusPedidosCatalogo />
      </Suspense>
    </EstabelecimentoPublicoProvider>
  )
}

function SlugAvaliarPage() {
  const { slug } = useParams<{ slug: string }>()
  return (
    <EstabelecimentoPublicoProvider slug={slug}>
      <Suspense fallback={<LoadingSpinner />}>
        <AvaliarEstabelecimento onVoltar={() => { window.location.href = `/${slug}` }} />
      </Suspense>
    </EstabelecimentoPublicoProvider>
  )
}

function App() {
  // Ativar impressão automática global
  useImpressaoAutomaticaGlobal()

  // Pré-carregar configurações essenciais na inicialização
  useEffect(() => {
    preCarregarConfiguracoes().catch(() => {
      // Erro ao pré-carregar configurações
    })
  }, [])

  return (
    <ErrorProvider>
      <ConfigProvider>
        <SEOHead />
        <Toaster
          position="top-right"
          gutter={8}
          containerStyle={{ zIndex: 9999 }}
          toastOptions={{
            duration: 4000,
            className: 'text-sm',
            style: {
              background: 'var(--card)',
              color: 'var(--foreground)',
              border: '1px solid var(--border)',
              boxShadow: 'var(--shadow-lg)',
              borderRadius: '10px',
              padding: '10px 14px',
              maxWidth: '420px',
              fontWeight: 500,
            },
            success: {
              iconTheme: { primary: 'var(--success)', secondary: '#fff' },
            },
            error: {
              duration: 5000,
              iconTheme: { primary: 'var(--destructive)', secondary: '#fff' },
            },
          }}
        />
        <ConfirmacaoGlobal />
        <Router>
          <ErroInesperado>
          <Routes>
            {/* Página principal - Catálogo */}
            {/* Raiz do SaaS: não há "loja padrão"; catálogos ficam em /:slug */}
            <Route path="/" element={<Navigate to="/login" replace />} />

            {/* Endereços do delivery antigo (sem loja no link): o cliente usa /:slug */}
            {['/checkout', '/pagamento-pix', '/meu-pedido/:pedidoId', '/meus-pedidos', '/avaliar'].map((caminho) => (
              <Route key={caminho} path={caminho} element={<LinkAntigoPage />} />
            ))}

            {/* Páginas públicas de termos e políticas */}
            <Route path="/termos-uso" element={
              <Suspense fallback={<LoadingSpinner />}>
                <TermosUso />
              </Suspense>
            } />
            <Route path="/politicas-privacidade" element={
              <Suspense fallback={<LoadingSpinner />}>
                <PoliticasPrivacidade />
              </Suspense>
            } />

            {/* Página de login */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/cadastro" element={
              <Suspense fallback={<LoadingSpinner />}>
                <Cadastro />
              </Suspense>
            } />

            {/* Recuperação de senha (link do e-mail leva a /reset-password) */}
            <Route path="/recuperar-senha" element={
              <Suspense fallback={<LoadingSpinner />}>
                <RecuperarSenha />
              </Suspense>
            } />
            <Route path="/reset-password" element={
              <Suspense fallback={<LoadingSpinner />}>
                <RedefinirSenha />
              </Suspense>
            } />

            {/* Página de usuário bloqueado */}
            <Route path="/usuario-bloqueado" element={
              <Suspense fallback={<LoadingSpinner />}>
                <UsuarioBloqueado />
              </Suspense>
            } />

            {/* Sistema administrativo protegido */}
            <Route
              path="/plataforma"
              element={
                <ProtectedRoute>
                  <Suspense fallback={<LoadingSpinner />}>
                    <PlataformaLayout />
                  </Suspense>
                </ProtectedRoute>
              }
            >
              <Route index element={<Suspense fallback={<LoadingSpinner />}><PlataformaClientes /></Suspense>} />
              <Route path="mensalidades" element={<Suspense fallback={<LoadingSpinner />}><PlataformaMensalidades /></Suspense>} />
              <Route path="financeiro" element={<Suspense fallback={<LoadingSpinner />}><PlataformaFinanceiro /></Suspense>} />
              <Route path="contas-a-pagar" element={<Suspense fallback={<LoadingSpinner />}><PlataformaContasPagar /></Suspense>} />
              <Route path="alertas" element={<Suspense fallback={<LoadingSpinner />}><PlataformaAlertas /></Suspense>} />
              <Route path="sugestoes" element={<Suspense fallback={<LoadingSpinner />}><PlataformaSugestoes /></Suspense>} />
              <Route path="planos" element={<Suspense fallback={<LoadingSpinner />}><PlataformaPlanos /></Suspense>} />
              <Route path="auditoria" element={<Suspense fallback={<LoadingSpinner />}><PlataformaAuditoria /></Suspense>} />
              <Route path="*" element={<Navigate to="/plataforma" replace />} />
            </Route>
            <Route
              path="/sistema/*"
              element={
                <ProtectedRoute>
                  <EstabelecimentoProvider>
                    <TemaClienteProvider>
                      <AdminSystem />
                    </TemaClienteProvider>
                  </EstabelecimentoProvider>
                </ProtectedRoute>
              }
            />

            {VitrineUI && (
              <Route path="/dev/ui" element={<Suspense fallback={<LoadingSpinner />}><VitrineUI /></Suspense>} />
            )}

            {/* Fluxos públicos por slug (multi-estabelecimento) */}
            <Route path="/:slug/checkout" element={<SlugCheckoutPage />} />
            <Route path="/:slug/pedido/:pedidoId" element={<SlugPedidoStatusPage />} />
            <Route path="/:slug/avaliar" element={<SlugAvaliarPage />} />
            <Route path="/:slug/meus-pedidos" element={<SlugMeusPedidosPage />} />
            <Route path="/:slug" element={<SlugCatalogoPage />} />

            {/* Redirecionar rotas não encontradas para a página principal */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </ErroInesperado>
        </Router>
      </ConfigProvider>
    </ErrorProvider>
  )
}

export default App
