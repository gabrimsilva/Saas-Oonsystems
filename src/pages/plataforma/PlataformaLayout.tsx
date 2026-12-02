/**
 * Administração da plataforma OonSystems: menu lateral, verificação de acesso
 * (só usuários em plataforma_admins) e dados compartilhados entre as telas.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  Bell,
  Building2,
  DollarSign,
  FileClock,
  Lightbulb,
  LogOut,
  Menu,
  Package,
  Receipt,
  WalletCards,
} from 'lucide-react'
import { authService, supabase } from '@/services'
import {
  calcularAlertas,
  calcularAlertasContas,
  plataformaService,
  situacaoMensalidade,
  temMensalidade,
  type AlertaCliente,
  type AlertaConta,
  type ClientePlataforma,
  type ContaPagar,
  type Plano,
} from '@/services/plataformaService'
import { sugestaoService } from '@/services/sugestaoService'
import { Carregando } from './comum'
import VerificacaoDuasEtapas from './VerificacaoDuasEtapas'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'

export interface DadosPlataforma {
  clientes: ClientePlataforma[]
  planos: Plano[]
  alertas: AlertaCliente[]
  /** Contas a pagar vencidas ou vencendo em até 7 dias */
  alertasContas: AlertaConta[]
  carregando: boolean
  recarregar: () => Promise<void>
  /** Atualiza os alertas de contas (chamar depois de pagar/editar contas) */
  recarregarContas: () => Promise<void>
  /** Atualiza o número de sugestões novas no menu */
  recarregarSugestoes: () => Promise<void>
}

export const useDadosPlataforma = () => useOutletContext<DadosPlataforma>()

const MENU = [
  { para: '/plataforma', rotulo: 'Clientes', icone: Building2, fim: true },
  { para: '/plataforma/mensalidades', rotulo: 'Mensalidades', icone: Receipt },
  { para: '/plataforma/financeiro', rotulo: 'Financeiro', icone: DollarSign },
  { para: '/plataforma/contas-a-pagar', rotulo: 'Contas a pagar', icone: WalletCards },
  { para: '/plataforma/alertas', rotulo: 'Alertas', icone: Bell },
  { para: '/plataforma/sugestoes', rotulo: 'Sugestões', icone: Lightbulb },
  { para: '/plataforma/planos', rotulo: 'Planos', icone: Package },
  { para: '/plataforma/auditoria', rotulo: 'Auditoria', icone: FileClock },
]

export default function PlataformaLayout() {
  const [autorizado, setAutorizado] = useState<boolean | null>(null)
  const [email, setEmail] = useState('')
  const [clientes, setClientes] = useState<ClientePlataforma[]>([])
  const [planos, setPlanos] = useState<Plano[]>([])
  const [carregando, setCarregando] = useState(true)
  const [menuAberto, setMenuAberto] = useState(false)
  const [contasAbertas, setContasAbertas] = useState<ContaPagar[]>([])
  const [sugestoesNovas, setSugestoesNovas] = useState(0)

  const recarregarSugestoes = useCallback(async () => {
    try {
      setSugestoesNovas(await sugestaoService.contarAbertas())
    } catch (e) {
      console.error('Erro ao contar as sugestões novas', e)
    }
  }, [])

  // Só as contas em aberto importam para os alertas (pagas desde hoje = nenhuma antiga)
  const recarregarContas = useCallback(async () => {
    try {
      const hoje = new Date()
      const desde = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`
      setContasAbertas((await plataformaService.listarContas(desde)).filter((c) => !c.pago_em))
    } catch (e) {
      console.error('Erro ao carregar contas a pagar para os alertas', e)
    }
  }, [])

  const recarregar = useCallback(async () => {
    setCarregando(true)
    try {
      const [listaClientes, listaPlanos] = await Promise.all([
        plataformaService.listarClientes(),
        plataformaService.listarPlanos(),
      ])
      setClientes(listaClientes)
      setPlanos(listaPlanos)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar os dados da plataforma', {
        id: 'plataforma-carregar',
      })
    } finally {
      setCarregando(false)
    }
  }, [])

  // A plataforma só abre com a segunda etapa concluída (o banco exige aal2)
  const [verificado, setVerificado] = useState<boolean | null>(null)

  useEffect(() => {
    plataformaService.ehAdminPlataforma().then(async (ok) => {
      setAutorizado(ok)
      if (!ok) return
      const { data } = await supabase.auth.getUser()
      setEmail(data.user?.email ?? '')
      const { data: nivel } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      const jaVerificado = nivel?.currentLevel === 'aal2'
      setVerificado(jaVerificado)
      if (jaVerificado) {
        recarregar()
        recarregarContas()
        recarregarSugestoes()
      }
    })
  }, [recarregar, recarregarContas, recarregarSugestoes])

  // Sugestões: atualiza a cada 2 minutos e ao voltar para a aba
  useEffect(() => {
    if (!verificado) return
    const aoVoltar = () => { if (document.visibilityState === 'visible') recarregarSugestoes() }
    document.addEventListener('visibilitychange', aoVoltar)
    const timer = window.setInterval(recarregarSugestoes, 2 * 60 * 1000)
    return () => {
      document.removeEventListener('visibilitychange', aoVoltar)
      window.clearInterval(timer)
    }
  }, [verificado, recarregarSugestoes])
  useAvisoSugestoes(sugestoesNovas)

  const alertas = useMemo(() => calcularAlertas(clientes, planos), [clientes, planos])
  const alertasContas = useMemo(() => calcularAlertasContas(contasAbertas), [contasAbertas])
  const alertasImportantes =
    alertas.filter((a) => a.gravidade !== 'info').length + alertasContas.filter((a) => a.gravidade !== 'info').length
  // Contas vencidas ou vencendo hoje
  const contasPendentes = alertasContas.filter((a) => a.dias <= 0).length
  // Mensalidades vencidas ou vencendo hoje
  const mensalidadesPendentes = clientes.filter((c) => {
    if (!temMensalidade(c)) return false
    const s = situacaoMensalidade(c.vigencia_ate)
    return s === 'vencida' || s === 'hoje'
  }).length

  const sair = async () => {
    await authService.logout()
    window.location.href = '/login'
  }

  if (autorizado === null) return <div className="min-h-screen"><Carregando /></div>
  if (!autorizado) return <Navigate to="/sistema" replace />
  if (verificado === null) return <div className="min-h-screen"><Carregando /></div>
  if (!verificado) {
    return (
      <VerificacaoDuasEtapas
        onSair={sair}
        onConcluido={() => {
          setVerificado(true)
          recarregar()
          recarregarContas()
          recarregarSugestoes()
        }}
      />
    )
  }

  const menu = (
    <nav className="flex flex-col h-full">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-sidebar-border px-4">
        <img src="/logo-oonsystems-simbolo.png" alt="" className="h-7 w-auto shrink-0" aria-hidden="true" />
        <div className="leading-tight">
          <p className="text-sm font-semibold text-foreground">OonSystems</p>
          <p className="text-xs text-muted-foreground">Administração da plataforma</p>
        </div>
      </div>

      <p className="px-6 mt-5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">Administração</p>
      <ul className="px-3 space-y-0.5">
        {MENU.map(({ para, rotulo, icone: Icone, fim }) => (
          <li key={para}>
            <NavLink
              to={para}
              end={fim}
              onClick={() => setMenuAberto(false)}
              className={({ isActive }) =>
                `relative flex h-9 items-center gap-3 rounded-md px-3 text-sm transition-colors ${
                  isActive
                    ? 'bg-primary/10 font-semibold text-primary before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-primary'
                    : 'font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground'
                }`
              }
            >
              <Icone className="size-[18px]" />
              <span className="flex-1">{rotulo}</span>
              {para.endsWith('mensalidades') && mensalidadesPendentes > 0 && (
                <span
                  className="min-w-5 h-5 px-1.5 rounded-full bg-destructive/15 text-[11px] font-semibold text-destructive flex items-center justify-center"
                  aria-label={`${mensalidadesPendentes} mensalidades vencidas ou vencendo hoje`}
                >
                  {mensalidadesPendentes}
                </span>
              )}
              {para.endsWith('contas-a-pagar') && contasPendentes > 0 && (
                <span
                  className="min-w-5 h-5 px-1.5 rounded-full bg-destructive/15 text-[11px] font-semibold text-destructive flex items-center justify-center"
                  aria-label={`${contasPendentes} contas vencidas ou vencendo hoje`}
                >
                  {contasPendentes}
                </span>
              )}
              {para.endsWith('sugestoes') && sugestoesNovas > 0 && (
                <span
                  className="min-w-5 h-5 px-1.5 rounded-full bg-info/15 text-[11px] font-semibold text-info flex items-center justify-center"
                  aria-label={`${sugestoesNovas} sugestões aguardando (novas ou com mensagem do cliente)`}
                >
                  {sugestoesNovas}
                </span>
              )}
              {para.endsWith('alertas') && alertasImportantes > 0 && (
                <span
                  className="min-w-5 h-5 px-1.5 rounded-full bg-warning/20 text-[11px] font-semibold text-warning-foreground flex items-center justify-center"
                  aria-label={`${alertasImportantes} alertas importantes`}
                >
                  {alertasImportantes}
                </span>
              )}
            </NavLink>
          </li>
        ))}
      </ul>

      <div className="mt-auto border-t border-sidebar-border p-3">
        <div className="mb-2 px-1">
          <p className="text-sm font-medium text-foreground">Administrador</p>
          <p className="truncate text-xs text-muted-foreground" title={email}>{email}</p>
        </div>
        <button
          onClick={sair}
          className="flex h-9 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-destructive/5 hover:text-destructive"
        >
          <LogOut className="size-[18px]" /> Sair
        </button>
      </div>
    </nav>
  )

  return (
    <div className="min-h-screen bg-background lg:flex">
      {/* Menu fixo (desktop) */}
      <aside className="hidden lg:block w-64 flex-shrink-0 border-r border-sidebar-border bg-sidebar sticky top-0 h-dvh">{menu}</aside>

      {/* Menu deslizante (celular) */}
      <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
        <SheetContent side="left" className="flex w-72 max-w-[85vw] flex-col gap-0 bg-sidebar p-0 lg:hidden">
          <SheetTitle className="sr-only">Menu da plataforma</SheetTitle>
          <SheetDescription className="sr-only">Navegação da administração da plataforma</SheetDescription>
          {menu}
        </SheetContent>
      </Sheet>

      <div className="flex-1 min-w-0">
        <header className="lg:hidden sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card px-3">
          <button onClick={() => setMenuAberto(true)} className="rounded-md p-2 hover:bg-accent" aria-label="Abrir menu">
            <Menu className="size-5" />
          </button>
          <img src="/logo-oonsystems-simbolo.png" alt="" className="h-6 w-auto" aria-hidden="true" />
          <span className="text-sm font-semibold">OonSystems · Plataforma</span>
        </header>
        <main className="p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto">
          <Outlet context={{ clientes, planos, alertas, alertasContas, carregando, recarregar, recarregarContas, recarregarSugestoes } satisfies DadosPlataforma} />
        </main>
      </div>
    </div>
  )
}

const CHAVE_SUGESTOES_AVISADAS = 'oonsystems_plataforma_sugestoes_avisadas'

/**
 * Aviso na tela quando há sugestão nova ou mensagem/reabertura de cliente:
 * ao entrar e sempre que o número sobe (fora da própria tela de Sugestões).
 */
function useAvisoSugestoes(aguardando: number) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const naTela = pathname.startsWith('/plataforma/sugestoes')

  useEffect(() => {
    let avisadas = 0
    try { avisadas = Number(sessionStorage.getItem(CHAVE_SUGESTOES_AVISADAS)) || 0 } catch { /* sem storage */ }
    const guardar = (n: number) => { try { sessionStorage.setItem(CHAVE_SUGESTOES_AVISADAS, String(n)) } catch { /* sem storage */ } }
    // Na própria tela já está vendo; se o número caiu, o próximo aviso conta dali
    if (naTela || aguardando < avisadas) { guardar(aguardando); return }
    if (aguardando === 0 || aguardando === avisadas) return
    guardar(aguardando)
    toast(
      (t) => (
        <span className="text-sm">
          {aguardando === 1 ? '1 sugestão aguardando você' : `${aguardando} sugestões aguardando você`}
          {' '}(novas ou com mensagem do cliente).{' '}
          <button
            type="button"
            className="font-semibold text-primary underline-offset-2 hover:underline"
            onClick={() => {
              toast.dismiss(t.id)
              navigate('/plataforma/sugestoes')
            }}
          >
            Ver sugestões
          </button>
        </span>
      ),
      { id: 'plataforma-sugestoes', duration: 10000 },
    )
  }, [aguardando, naTela, navigate])
}
