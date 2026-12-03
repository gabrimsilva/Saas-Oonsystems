/**
 * Serviço da administração da plataforma (OonSystems).
 *
 * Opera sobre os clientes (tenants), planos, usuários dos clientes e o
 * histórico (auditoria). O admin da plataforma não tem acesso aos dados
 * internos dos clientes: a listagem traz só totais agregados.
 *
 * @module services/plataformaService
 */

import { supabase } from '@/lib/supabase'
import { mensagemErroEdgeFunction } from './edgeFunction'
import { normalizarModalidade, type Modalidade } from '@/features/modalidade/modalidade'

export type StatusCliente = 'trial' | 'ativo' | 'suspenso' | 'cancelado'
export type CicloCobranca = 'mensal' | 'anual'

export interface ClientePlataforma {
  id: string
  documento: string
  tipo_pessoa: 'PF' | 'PJ'
  razao_social: string
  nome_fantasia: string | null
  slug: string
  email: string | null
  telefone: string | null
  cidade: string | null
  uf: string | null
  status: StatusCliente
  motivo_bloqueio: string | null
  origem: 'plataforma' | 'site'
  trial_ate: string | null
  plano_id: string | null
  plano_nome: string | null
  ciclo: CicloCobranca
  /** Data de adesão ao plano (yyyy-mm-dd); vazia enquanto o cliente não tem plano */
  plano_inicio: string | null
  vigencia_ate: string | null
  observacoes: string | null
  criado_em: string
  qtd_estabelecimentos: number
  qtd_usuarios: number
  qtd_produtos: number
  ultimo_acesso: string | null
  /** Modalidade comercial (herdada do plano quando houver) */
  modalidade: Modalidade
}

export interface Plano {
  id: string
  nome: string
  descricao: string | null
  preco_mensal: number
  preco_anual: number
  max_estabelecimentos: number | null
  max_usuarios: number | null
  ativo: boolean
  ordem: number
  modulos: string[]
  /** Modalidade comercial (Food ou convencional); define os módulos possíveis */
  modalidade: Modalidade
}

export type DadosPlano = Omit<Plano, 'id'>

export interface UsuarioCliente {
  user_id: string
  nome: string
  email: string
  perfil: 'administrador_geral' | 'administrador_estabelecimento' | 'operador'
  ativo: boolean
  estabelecimento_nome: string
  criado_em: string
  ultimo_acesso: string | null
  email_confirmado: boolean
}

export interface RegistroAuditoria {
  id: number
  criado_em: string
  autor_id: string | null
  autor_email: string | null
  tenant_id: string | null
  tenant_nome: string | null
  acao: string
  detalhes: Record<string, unknown>
}

export interface FiltroAuditoria {
  tenantId?: string
  acao?: string
  de?: string
  ate?: string
  limite?: number
}

export interface NovoCliente {
  documento: string
  razao_social: string
  nome_fantasia?: string
  slug?: string
  estabelecimento_nome?: string
  admin_nome: string
  admin_email: string
  admin_senha: string
  status?: 'trial' | 'ativo'
  /** Padrão: convencional. Com plano, vale a modalidade do plano. */
  modalidade?: Modalidade
}

export type FormaPagamento = 'pix' | 'boleto' | 'cartao' | 'transferencia' | 'dinheiro' | 'outro'

export interface PagamentoMensalidade {
  id: string
  tenant_id: string
  valor: number
  pago_em: string
  forma: FormaPagamento
  periodos: number
  ciclo: CicloCobranca
  plano_id: string | null
  vencimento_anterior: string | null
  vencimento_novo: string
  observacao: string | null
  criado_em: string
  estornado_em: string | null
  motivo_estorno: string | null
}

// ---------------------------------------------------------- contas a pagar
export type CategoriaConta =
  | 'infraestrutura' | 'ferramentas' | 'marketing' | 'impostos' | 'pessoal' | 'servicos' | 'taxas' | 'outros'
export type RecorrenciaConta = 'unica' | 'mensal' | 'anual'

/** Custo da plataforma. Paga quando `pago_em` está preenchido. */
export interface ContaPagar {
  id: string
  descricao: string
  categoria: CategoriaConta
  fornecedor: string | null
  valor: number
  /** yyyy-mm-dd */
  vencimento: string
  recorrencia: RecorrenciaConta
  pago_em: string | null
  valor_pago: number | null
  forma: FormaPagamento | null
  observacao: string | null
  conta_anterior_id: string | null
  criado_em: string
}

export interface DadosConta {
  descricao: string
  categoria: CategoriaConta
  fornecedor?: string | null
  valor: number
  vencimento: string
  recorrencia: RecorrenciaConta
  observacao?: string | null
}

export const ROTULO_CATEGORIA_CONTA: Record<CategoriaConta, string> = {
  infraestrutura: 'Infraestrutura (hospedagem, banco, domínio)',
  ferramentas: 'Ferramentas e assinaturas',
  marketing: 'Marketing',
  impostos: 'Impostos',
  pessoal: 'Pessoal',
  servicos: 'Serviços de terceiros',
  taxas: 'Taxas e tarifas',
  outros: 'Outros',
}

export const ROTULO_RECORRENCIA: Record<RecorrenciaConta, string> = {
  unica: 'Única',
  mensal: 'Mensal',
  anual: 'Anual',
}

export type SituacaoConta = 'paga' | 'vencida' | 'hoje' | 'a_vencer'

const dataLocal = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(a, m - 1, d)
}

/** Dias até o vencimento pela data local (negativo = vencida). */
export function diasParaVencer(vencimento: string, hoje = new Date()): number {
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())
  return Math.round((dataLocal(vencimento).getTime() - base.getTime()) / DIA_MS)
}

export function situacaoConta(c: Pick<ContaPagar, 'pago_em' | 'vencimento'>, hoje = new Date()): SituacaoConta {
  if (c.pago_em) return 'paga'
  const dias = diasParaVencer(c.vencimento, hoje)
  return dias < 0 ? 'vencida' : dias === 0 ? 'hoje' : 'a_vencer'
}

/**
 * Totais das contas: pago no mês (pela data do pagamento), vencidas, a pagar
 * em 30 dias e o custo fixo mensal. Cada recorrência tem sempre uma conta em
 * aberto (a próxima é criada ao pagar), então o custo fixo soma as recorrentes
 * em aberto; as anuais entram como 1/12.
 */
export function resumoContas(contas: ContaPagar[], mes: string, hoje = new Date()) {
  const pagasNoMes = contas.filter((c) => c.pago_em?.startsWith(mes))
  const abertas = contas.filter((c) => !c.pago_em)
  const vencidas = abertas.filter((c) => diasParaVencer(c.vencimento, hoje) < 0)
  const proximas = abertas.filter((c) => {
    const dias = diasParaVencer(c.vencimento, hoje)
    return dias >= 0 && dias <= 30
  })
  const soma = (lista: ContaPagar[], campo: 'valor' | 'valor_pago' = 'valor') =>
    lista.reduce((t, c) => t + (Number(c[campo]) || 0), 0)
  return {
    pagoNoMes: soma(pagasNoMes, 'valor_pago'),
    qtdPagoNoMes: pagasNoMes.length,
    vencidas: { qtd: vencidas.length, valor: soma(vencidas) },
    aPagar30: { qtd: proximas.length, valor: soma(proximas) },
    custoFixoMensal: abertas
      .filter((c) => c.recorrencia !== 'unica')
      .reduce((t, c) => t + (c.recorrencia === 'anual' ? c.valor / 12 : c.valor), 0),
  }
}

export interface AlertaConta {
  tipo: 'conta_vencida' | 'conta_vence_hoje' | 'conta_vence_logo' | 'conta_vence_semana'
  gravidade: GravidadeAlerta
  conta: ContaPagar
  dias: number
  mensagem: string
}

/**
 * Alertas das contas em aberto: vencida (crítico), vence hoje ou em até 3
 * dias (atenção) e em até 7 dias (info). Mais urgentes primeiro.
 */
export function calcularAlertasContas(contas: ContaPagar[], hoje = new Date()): AlertaConta[] {
  const alertas: AlertaConta[] = []
  for (const conta of contas) {
    if (conta.pago_em) continue
    const dias = diasParaVencer(conta.vencimento, hoje)
    const valor = conta.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    if (dias < 0) {
      alertas.push({ tipo: 'conta_vencida', gravidade: 'critico', conta, dias, mensagem: `${valor} venceu há ${-dias} dia(s).` })
    } else if (dias === 0) {
      alertas.push({ tipo: 'conta_vence_hoje', gravidade: 'atencao', conta, dias, mensagem: `${valor} vence hoje.` })
    } else if (dias <= 3) {
      alertas.push({ tipo: 'conta_vence_logo', gravidade: 'atencao', conta, dias, mensagem: `${valor} vence em ${dias} dia(s).` })
    } else if (dias <= 7) {
      alertas.push({ tipo: 'conta_vence_semana', gravidade: 'info', conta, dias, mensagem: `${valor} vence em ${dias} dias.` })
    }
  }
  return alertas.sort((a, b) => a.dias - b.dias)
}

/** Pago por mês ("yyyy-mm"), na ordem dos meses informados. */
export function pagoPorMes(contas: ContaPagar[], meses: string[]): number[] {
  return meses.map((mes) =>
    contas.filter((c) => c.pago_em?.startsWith(mes)).reduce((t, c) => t + (Number(c.valor_pago) || 0), 0))
}

export interface NovoPagamento {
  tenantId: string
  valor: number
  /** yyyy-mm-dd */
  pagoEm: string
  forma: FormaPagamento
  periodos: number
  vencimentoNovo: string
  observacao?: string
  liberarAcesso?: boolean
}

export interface FiltroPagamentos {
  tenantId?: string
  /** yyyy-mm-dd (inclusive) */
  de?: string
  ate?: string
  incluirEstornados?: boolean
}

export type DadosCadastraisCliente = Pick<
  ClientePlataforma,
  'razao_social' | 'nome_fantasia' | 'email' | 'telefone' | 'cidade' | 'uf' | 'observacoes'
>

const DIA_MS = 24 * 60 * 60 * 1000

// ---------------------------------------------------------------------------
// Regras de exibição (puras, testadas em plataformaService.test.ts)
// ---------------------------------------------------------------------------

/** Teste vencido: status trial com prazo já passado (o cliente perdeu o acesso). */
export function testeExpirado(c: Pick<ClientePlataforma, 'status' | 'trial_ate'>, agora = Date.now()): boolean {
  return c.status === 'trial' && !!c.trial_ate && new Date(c.trial_ate).getTime() <= agora
}

/** Dias de acesso após o vencimento da mensalidade (igual a fn_dias_tolerancia_atraso no banco). */
export const DIAS_TOLERANCIA_ATRASO = 5

/** Data em que o cliente ativo perde o acesso por atraso (vencimento + tolerância). */
export function dataBloqueioPorAtraso(vigenciaAte: string | null): Date | null {
  if (!vigenciaAte) return null
  return new Date(new Date(vigenciaAte).getTime() + DIAS_TOLERANCIA_ATRASO * DIA_MS)
}

/** Cliente ativo sem acesso porque a mensalidade passou da tolerância. */
export function bloqueadoPorAtraso(c: Pick<ClientePlataforma, 'status' | 'vigencia_ate'>, agora = Date.now()): boolean {
  const bloqueio = dataBloqueioPorAtraso(c.vigencia_ate)
  return c.status === 'ativo' && !!bloqueio && bloqueio.getTime() <= agora
}

/** Dias inteiros até uma data (negativo = já passou). */
export function diasAte(data: string | null, agora = Date.now()): number | null {
  if (!data) return null
  return Math.ceil((new Date(data).getTime() - agora) / DIA_MS)
}

/** Data que vale para o cliente: fim do teste (em teste) ou fim da vigência do plano. */
export function vencimentoDoCliente(c: Pick<ClientePlataforma, 'status' | 'trial_ate' | 'vigencia_ate'>) {
  if (c.status === 'trial') return { tipo: 'teste' as const, data: c.trial_ate }
  return { tipo: 'vigencia' as const, data: c.vigencia_ate }
}

/** Valor mensal equivalente do plano do cliente (anual dividido por 12). */
export function valorMensalDoCliente(c: Pick<ClientePlataforma, 'ciclo' | 'plano_id'>, planos: Plano[]): number {
  const plano = planos.find((p) => p.id === c.plano_id)
  if (!plano) return 0
  return c.ciclo === 'anual' ? Number(plano.preco_anual) / 12 : Number(plano.preco_mensal)
}

/** Status pagante: ativo com plano. */
export const ehPagante = (c: Pick<ClientePlataforma, 'status' | 'plano_id'>) => c.status === 'ativo' && !!c.plano_id

export type GravidadeAlerta = 'critico' | 'atencao' | 'info'

export interface AlertaCliente {
  tipo: string
  gravidade: GravidadeAlerta
  cliente: ClientePlataforma
  mensagem: string
}

/** Alertas da carteira: prazos, limites do plano, falta de uso. */
export function calcularAlertas(clientes: ClientePlataforma[], planos: Plano[], agora = Date.now()): AlertaCliente[] {
  const alertas: AlertaCliente[] = []
  const add = (tipo: string, gravidade: GravidadeAlerta, cliente: ClientePlataforma, mensagem: string) =>
    alertas.push({ tipo, gravidade, cliente, mensagem })

  for (const c of clientes) {
    if (c.status === 'cancelado') continue

    if (c.status === 'trial') {
      const dias = diasAte(c.trial_ate, agora)
      if (dias !== null && dias <= 0) add('teste_expirado', 'critico', c, 'Período de teste expirado: o cliente está sem acesso.')
      else if (dias !== null && dias <= 3) add('teste_expirando', 'atencao', c, `Teste termina em ${dias} dia(s).`)
    }

    if (c.status === 'ativo') {
      const dias = diasAte(c.vigencia_ate, agora)
      if (!c.plano_id) add('sem_plano', 'info', c, 'Cliente ativo sem plano definido.')
      if (bloqueadoPorAtraso(c, agora)) {
        add('vigencia_vencida', 'critico', c, `Mensalidade venceu há ${-(dias ?? 0)} dia(s): acesso suspenso por atraso.`)
      } else if (dias !== null && dias < 0) {
        const restam = diasAte(dataBloqueioPorAtraso(c.vigencia_ate)?.toISOString() ?? null, agora) ?? 0
        add('vigencia_vencida', 'critico', c, `Mensalidade venceu há ${-dias} dia(s); o acesso será suspenso em ${restam} dia(s).`)
      }
      else if (dias !== null && dias >= 0 && dias <= 7) add('vigencia_vencendo', 'atencao', c, `Vigência vence em ${dias} dia(s).`)
    }

    if (c.status === 'suspenso') {
      add('bloqueado', 'info', c, c.motivo_bloqueio ? `Bloqueado: ${c.motivo_bloqueio}` : 'Cliente bloqueado.')
    }

    const plano = planos.find((p) => p.id === c.plano_id)
    if (plano?.max_usuarios && c.qtd_usuarios > plano.max_usuarios) {
      add('limite_usuarios', 'atencao', c, `${c.qtd_usuarios} usuários para limite de ${plano.max_usuarios} do plano ${plano.nome}.`)
    }
    if (plano?.max_estabelecimentos && c.qtd_estabelecimentos > plano.max_estabelecimentos) {
      add('limite_estabelecimentos', 'atencao', c,
        `${c.qtd_estabelecimentos} estabelecimentos para limite de ${plano.max_estabelecimentos} do plano ${plano.nome}.`)
    }

    if (c.status === 'ativo' || (c.status === 'trial' && !testeExpirado(c, agora))) {
      const semUso = c.ultimo_acesso ? -(diasAte(c.ultimo_acesso, agora) ?? 0) : null
      if (semUso === null) add('nunca_acessou', 'info', c, 'Nenhum usuário acessou o sistema ainda.')
      else if (semUso >= 15) add('sem_acesso', 'info', c, `Sem acesso há ${semUso} dias.`)
    }
  }

  const peso: Record<GravidadeAlerta, number> = { critico: 0, atencao: 1, info: 2 }
  return alertas.sort((a, b) => peso[a.gravidade] - peso[b.gravidade])
}

/** Nova data de vigência ao renovar: soma um ciclo a partir do fim atual (ou de hoje, se já venceu). */
export function proximaVigencia(vigenciaAtual: string | null, ciclo: CicloCobranca, agora = new Date()): Date {
  const base = vigenciaAtual && new Date(vigenciaAtual) > agora ? new Date(vigenciaAtual) : new Date(agora)
  const nova = new Date(base)
  if (ciclo === 'anual') nova.setFullYear(nova.getFullYear() + 1)
  else nova.setMonth(nova.getMonth() + 1)
  return nova
}

// ---------------------------------------------------------------------------
// Mensalidades
// ---------------------------------------------------------------------------

/** Cliente com mensalidade: tem plano e não está inativo (em teste, a 1ª vence no fim do teste). */
export const temMensalidade = (c: Pick<ClientePlataforma, 'status' | 'plano_id'>) =>
  !!c.plano_id && c.status !== 'cancelado'

/** Valor de um ciclo do plano do cliente (mensalidade ou anuidade). */
export function valorDoCiclo(c: Pick<ClientePlataforma, 'ciclo' | 'plano_id'>, planos: Plano[]): number {
  const plano = planos.find((p) => p.id === c.plano_id)
  if (!plano) return 0
  return Number(c.ciclo === 'anual' ? plano.preco_anual : plano.preco_mensal)
}

export type SituacaoMensalidade = 'sem_data' | 'vencida' | 'hoje' | 'semana' | 'mes' | 'em_dia'

/** Faixa do vencimento: vencida, vence hoje, em até 7 dias, em até 30 dias ou em dia. */
export function situacaoMensalidade(vencimento: string | null, agora = Date.now()): SituacaoMensalidade {
  const dias = diasAte(vencimento, agora)
  if (dias === null) return 'sem_data'
  if (dias < 0) return 'vencida'
  if (dias === 0) return 'hoje'
  if (dias <= 7) return 'semana'
  if (dias <= 30) return 'mes'
  return 'em_dia'
}

/** Soma meses mantendo o dia do vencimento (31/01 + 1 mês = 28/02, não 03/03). */
function somarMeses(data: Date, meses: number): Date {
  const nova = new Date(data)
  const dia = nova.getDate()
  nova.setDate(1)
  nova.setMonth(nova.getMonth() + meses)
  const ultimoDia = new Date(nova.getFullYear(), nova.getMonth() + 1, 0).getDate()
  nova.setDate(Math.min(dia, ultimoDia))
  return nova
}

/** Primeiro vencimento (yyyy-mm-dd): a data de adesão (yyyy-mm-dd) mais um ciclo. */
export function vencimentoDaAdesao(adesao: string, ciclo: CicloCobranca): string {
  const [a, m, d] = adesao.split('-').map(Number)
  const v = somarMeses(new Date(a, m - 1, d), ciclo === 'anual' ? 12 : 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`
}

/**
 * Próximo vencimento depois de pagar `periodos` ciclos. Parte do vencimento
 * atual (o dia de vencimento não muda com atraso) ou, sem vencimento, da data
 * do pagamento.
 */
export function vencimentoAposPagamento(
  vencimentoAtual: string | null,
  ciclo: CicloCobranca,
  periodos: number,
  pagoEm: Date,
): Date {
  const base = vencimentoAtual ? new Date(vencimentoAtual) : new Date(pagoEm)
  if (!vencimentoAtual) base.setHours(23, 59, 59, 0)
  return somarMeses(base, (ciclo === 'anual' ? 12 : 1) * Math.max(1, periodos))
}

/** Mensagem de cobrança para o WhatsApp do cliente. */
export function mensagemCobranca(
  c: Pick<ClientePlataforma, 'nome_fantasia' | 'razao_social' | 'plano_nome' | 'ciclo'>,
  valor: number,
  vencimento: string | null,
  agora = Date.now(),
): string {
  const nome = nomeDoCliente(c)
  const valorTexto = valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const tipo = c.ciclo === 'anual' ? 'anuidade' : 'mensalidade'
  const plano = c.plano_nome ? ` do plano ${c.plano_nome}` : ''
  if (!vencimento) return `Olá, ${nome}! Segue a ${tipo}${plano} do OonSystems no valor de ${valorTexto}.`
  const data = new Date(vencimento).toLocaleDateString('pt-BR')
  const dias = diasAte(vencimento, agora) ?? 0
  const quando = dias < 0 ? `venceu em ${data}` : dias === 0 ? 'vence hoje' : `vence em ${data}`
  return `Olá, ${nome}! A ${tipo}${plano} do OonSystems (${valorTexto}) ${quando}. Qualquer dúvida, estamos à disposição.`
}

/** Formata CPF (000.000.000-00) ou CNPJ, inclusive alfanumérico (XX.XXX.XXX/XXXX-00). */
export function formatarDocumento(documento: string): string {
  if (documento.length === 11) {
    return documento.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  }
  if (documento.length === 14) {
    return documento.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5')
  }
  return documento
}

export const nomeDoCliente = (c: Pick<ClientePlataforma, 'nome_fantasia' | 'razao_social'>) =>
  c.nome_fantasia || c.razao_social

// ---------------------------------------------------------------------------
// Autocadastro
// ---------------------------------------------------------------------------

export interface AutoCadastro {
  documento: string
  razao_social: string
  nome_fantasia?: string
  admin_nome: string
  admin_email: string
  admin_senha: string
  /** Campo-isca contra robôs: deve ficar vazio */
  site?: string
  /** "Tipo de negócio": Alimentação = modalidade Food */
  modalidade?: Modalidade
}

/** Autocadastro pelo site: cria o cliente em teste com a primeira loja. */
export async function cadastrarClientePeloSite(dados: AutoCadastro): Promise<void> {
  const { error } = await supabase.functions.invoke('cadastro-cliente', { body: dados })
  if (error) {
    console.error('Erro no autocadastro:', error)
    throw new Error(await mensagemErroEdgeFunction(error, 'Não foi possível concluir o cadastro. Tente novamente.'))
  }
}

async function acaoPlataforma(body: Record<string, unknown>, padrao: string): Promise<void> {
  const { error } = await supabase.functions.invoke('plataforma-clientes', { body })
  if (error) {
    console.error(`Erro na ação ${String(body.action)}:`, error)
    throw new Error(await mensagemErroEdgeFunction(error, padrao))
  }
}

export interface LojaDoCliente {
  id: string
  nome: string
  slug: string
  ativo: boolean
}

/** Link digitado → formato aceito pelo banco (minúsculas, números e hífen) */
export function normalizarLink(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
    .slice(0, 60)
}

function falha(contexto: string, error: { message: string }): never {
  console.error(contexto, error)
  throw new Error(`${contexto}: ${error.message}`)
}

export const plataformaService = {
  /** Indica se o usuário logado administra a plataforma. */
  async ehAdminPlataforma(): Promise<boolean> {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return false
    const { data } = await supabase
      .from('plataforma_admins')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle()
    return !!data
  },

  // ------------------------------------------------------------- clientes
  async listarClientes(): Promise<ClientePlataforma[]> {
    const { data, error } = await supabase.rpc('plataforma_listar_clientes')
    if (error) falha('Falha ao listar clientes', error)
    return ((data ?? []) as ClientePlataforma[]).map((c) => ({
      ...c,
      modalidade: normalizarModalidade(c.modalidade),
      qtd_estabelecimentos: Number(c.qtd_estabelecimentos) || 0,
      qtd_usuarios: Number(c.qtd_usuarios) || 0,
      qtd_produtos: Number(c.qtd_produtos) || 0,
    }))
  },

  /** Cadastra o cliente (com o 1º estabelecimento e o admin) e devolve o id. */
  async criarCliente(dados: NovoCliente): Promise<string> {
    const { data, error } = await supabase.functions.invoke('plataforma-criar-cliente', { body: dados })
    if (error) {
      console.error('Erro ao cadastrar cliente:', error)
      throw new Error(await mensagemErroEdgeFunction(error, 'Falha ao cadastrar o cliente'))
    }
    return String(data?.tenant_id ?? '')
  },

  async atualizarCliente(id: string, dados: Partial<DadosCadastraisCliente>): Promise<void> {
    // undefined = não altera; vazio = limpa o campo
    const limpar = (v: string | null | undefined, ajuste: (s: string) => string = (s) => s) =>
      v === undefined ? undefined : v?.trim() ? ajuste(v.trim()) : null
    const { error } = await supabase
      .from('tenants')
      .update({
        razao_social: dados.razao_social?.trim(),
        nome_fantasia: limpar(dados.nome_fantasia),
        email: limpar(dados.email, (s) => s.toLowerCase()),
        telefone: limpar(dados.telefone),
        cidade: limpar(dados.cidade),
        uf: limpar(dados.uf, (s) => s.toUpperCase()),
        observacoes: limpar(dados.observacoes),
      })
      .eq('id', id)
    if (error) falha('Falha ao salvar o cliente', error)
  },

  /** Lojas do cliente com o link público (oonsystems.com.br/<slug>) */
  async listarLojas(tenantId: string): Promise<LojaDoCliente[]> {
    const { data, error } = await supabase.rpc('plataforma_lojas_cliente', { p_tenant_id: tenantId })
    if (error) falha('Falha ao carregar as lojas do cliente', error)
    return (data ?? []) as LojaDoCliente[]
  },

  /**
   * Troca o link público da loja. O banco valida o formato, os nomes do
   * sistema e links antigos de outra loja; o link antigo passa a mostrar um
   * aviso com o novo.
   */
  async alterarLink(estabelecimentoId: string, slug: string): Promise<string> {
    const { data, error } = await supabase.rpc('plataforma_alterar_link', { p_estabelecimento_id: estabelecimentoId, p_slug: slug })
    if (error) throw new Error(error.message)
    return String(data)
  },

  /** Modalidade de cliente sem plano (com plano, ela vem do plano) */
  async definirModalidade(id: string, modalidade: Modalidade): Promise<void> {
    const { error } = await supabase.rpc('plataforma_definir_modalidade', { p_tenant_id: id, p_modalidade: modalidade })
    if (error) falha('Falha ao alterar a modalidade', error)
  },

  /** Estende o teste em `dias` a partir de hoje (ou do prazo atual, se ainda não venceu). */
  async estenderTeste(cliente: Pick<ClientePlataforma, 'id' | 'trial_ate'>, dias: number): Promise<void> {
    const base = Math.max(Date.now(), cliente.trial_ate ? new Date(cliente.trial_ate).getTime() : 0)
    const novoPrazo = new Date(base + dias * DIA_MS).toISOString()
    const { error } = await supabase
      .from('tenants')
      .update({ status: 'trial', trial_ate: novoPrazo })
      .eq('id', cliente.id)
    if (error) falha('Falha ao estender o teste', error)
  },

  /** Coloca o cliente em teste até a data informada. */
  async definirFimDoTeste(id: string, trialAte: string): Promise<void> {
    const { error } = await supabase.from('tenants').update({ status: 'trial', trial_ate: trialAte }).eq('id', id)
    if (error) falha('Falha ao alterar o teste', error)
  },

  async definirVigencia(id: string, vigenciaAte: string | null): Promise<void> {
    const { error } = await supabase.from('tenants').update({ vigencia_ate: vigenciaAte }).eq('id', id)
    if (error) falha('Falha ao alterar a vigência', error)
  },

  /** `inicio` no formato yyyy-mm-dd */
  async definirInicioPlano(id: string, inicio: string): Promise<void> {
    const { error } = await supabase.from('tenants').update({ plano_inicio: inicio }).eq('id', id)
    if (error) falha('Falha ao alterar o início do plano', error)
  },

  /**
   * Troca plano/ciclo/vigência e a data de adesão (yyyy-mm-dd; null mantém a atual).
   * Com `aplicarModulos` os módulos do cliente passam a ser os do plano.
   */
  async definirPlano(
    id: string,
    planoId: string | null,
    ciclo: CicloCobranca,
    vigenciaAte: string | null,
    aplicarModulos = true,
    adesao: string | null = null,
  ): Promise<void> {
    const { error } = await supabase.rpc('plataforma_definir_plano', {
      p_tenant_id: id,
      p_plano_id: planoId,
      p_ciclo: ciclo,
      p_vigencia_ate: vigenciaAte,
      p_aplicar_modulos: aplicarModulos,
      p_plano_inicio: adesao,
    })
    if (error) falha('Falha ao alterar o plano', error)
  },

  async definirStatus(id: string, status: StatusCliente, motivoBloqueio: string | null = null): Promise<void> {
    const { error } = await supabase
      .from('tenants')
      .update({ status, motivo_bloqueio: status === 'suspenso' ? motivoBloqueio : null })
      .eq('id', id)
    if (error) falha('Falha ao alterar status', error)
  },

  /** Exclui o cliente, todos os dados das lojas e os logins (irreversível). */
  async excluirCliente(id: string, confirmacao: string): Promise<void> {
    await acaoPlataforma({ action: 'excluir_cliente', tenant_id: id, confirmacao }, 'Falha ao excluir o cliente')
  },

  // ------------------------------------------------------------- usuários
  async listarUsuarios(tenantId: string): Promise<UsuarioCliente[]> {
    const { data, error } = await supabase.rpc('plataforma_listar_usuarios', { p_tenant_id: tenantId })
    if (error) falha('Falha ao listar usuários', error)
    return (data ?? []) as UsuarioCliente[]
  },

  async redefinirSenha(userId: string, novaSenha: string): Promise<void> {
    await acaoPlataforma({ action: 'redefinir_senha', user_id: userId, nova_senha: novaSenha }, 'Falha ao redefinir a senha')
  },

  async alterarAcessoUsuario(userId: string, ativo: boolean): Promise<void> {
    await acaoPlataforma({ action: 'alterar_acesso_usuario', user_id: userId, ativo }, 'Falha ao alterar o acesso')
  },

  // ---------------------------------------------------------------- planos
  async listarPlanos(): Promise<Plano[]> {
    const { data, error } = await supabase
      .from('planos')
      .select('*, plano_modulos(modulo)')
      .order('ordem')
      .order('nome')
    if (error) falha('Falha ao carregar planos', error)
    return (data ?? []).map(({ plano_modulos, ...p }: Record<string, unknown>) => ({
      ...(p as unknown as Plano),
      preco_mensal: Number(p.preco_mensal) || 0,
      preco_anual: Number(p.preco_anual) || 0,
      modulos: ((plano_modulos as Array<{ modulo: string }>) ?? []).map((m) => m.modulo),
      modalidade: normalizarModalidade(p.modalidade),
    }))
  },

  async salvarPlano(dados: DadosPlano, id?: string): Promise<void> {
    const { modulos } = dados
    // Campos explícitos: o objeto da tela pode trazer id e relações carregadas
    const registro = {
      nome: dados.nome.trim(),
      descricao: dados.descricao?.trim() || null,
      preco_mensal: dados.preco_mensal,
      preco_anual: dados.preco_anual,
      max_estabelecimentos: dados.max_estabelecimentos,
      max_usuarios: dados.max_usuarios,
      ativo: dados.ativo,
      ordem: dados.ordem,
      modalidade: dados.modalidade,
    }
    let planoId = id
    if (id) {
      const { error } = await supabase.from('planos').update(registro).eq('id', id)
      if (error) falha('Falha ao salvar o plano', error)
      const { error: errDel } = await supabase.from('plano_modulos').delete().eq('plano_id', id)
      if (errDel) falha('Falha ao salvar os módulos do plano', errDel)
    } else {
      const { data, error } = await supabase.from('planos').insert(registro).select('id').single()
      if (error) falha('Falha ao criar o plano', error)
      planoId = data.id
    }
    if (modulos.length > 0) {
      const { error } = await supabase
        .from('plano_modulos')
        .insert(modulos.map((modulo) => ({ plano_id: planoId, modulo })))
      if (error) falha('Falha ao salvar os módulos do plano', error)
    }
  },

  async excluirPlano(id: string): Promise<void> {
    const { error } = await supabase.from('planos').delete().eq('id', id)
    if (error) falha('Falha ao excluir o plano', error)
  },

  // ---------------------------------------------------------- mensalidades
  async listarPagamentos(filtro: FiltroPagamentos = {}): Promise<PagamentoMensalidade[]> {
    let query = supabase
      .from('plataforma_pagamentos')
      .select('*')
      .order('pago_em', { ascending: false })
      .order('criado_em', { ascending: false })
      .limit(1000)
    if (filtro.tenantId) query = query.eq('tenant_id', filtro.tenantId)
    if (filtro.de) query = query.gte('pago_em', filtro.de)
    if (filtro.ate) query = query.lte('pago_em', filtro.ate)
    if (!filtro.incluirEstornados) query = query.is('estornado_em', null)
    const { data, error } = await query
    if (error) falha('Falha ao carregar os pagamentos', error)
    return ((data ?? []) as PagamentoMensalidade[]).map((p) => ({ ...p, valor: Number(p.valor) || 0 }))
  },

  /** Registra o pagamento e avança o vencimento do cliente; devolve o id do pagamento. */
  async registrarPagamento(dados: NovoPagamento): Promise<string> {
    const { data, error } = await supabase.rpc('plataforma_registrar_pagamento', {
      p_tenant_id: dados.tenantId,
      p_valor: dados.valor,
      p_pago_em: dados.pagoEm,
      p_forma: dados.forma,
      p_periodos: dados.periodos,
      p_vencimento_novo: dados.vencimentoNovo,
      p_observacao: dados.observacao ?? null,
      p_liberar_acesso: dados.liberarAcesso ?? false,
    })
    if (error) falha('Falha ao registrar o pagamento', error)
    return String(data ?? '')
  },

  /** Estorna o último pagamento do cliente (o vencimento volta ao anterior). */
  async estornarPagamento(id: string, motivo?: string): Promise<void> {
    const { error } = await supabase.rpc('plataforma_estornar_pagamento', {
      p_pagamento_id: id,
      p_motivo: motivo ?? null,
    })
    if (error) falha('Falha ao estornar o pagamento', error)
  },

  // -------------------------------------------------------- contas a pagar
  /** Contas pagas a partir de `pagasDesde` (yyyy-mm-dd) e todas as em aberto. */
  async listarContas(pagasDesde: string): Promise<ContaPagar[]> {
    const { data, error } = await supabase
      .from('plataforma_contas_pagar')
      .select('*')
      .or(`pago_em.is.null,pago_em.gte.${pagasDesde}`)
      .order('vencimento', { ascending: true })
      .limit(2000)
    if (error) falha('Falha ao carregar as contas a pagar', error)
    return ((data ?? []) as ContaPagar[]).map((c) => ({
      ...c,
      valor: Number(c.valor) || 0,
      valor_pago: c.valor_pago === null ? null : Number(c.valor_pago) || 0,
    }))
  },

  async salvarConta(dados: DadosConta, id?: string): Promise<void> {
    const registro = {
      descricao: dados.descricao.trim(),
      categoria: dados.categoria,
      fornecedor: dados.fornecedor?.trim() || null,
      valor: Math.round(dados.valor * 100) / 100,
      vencimento: dados.vencimento,
      recorrencia: dados.recorrencia,
      observacao: dados.observacao?.trim() || null,
    }
    const { error } = id
      ? await supabase.from('plataforma_contas_pagar').update(registro).eq('id', id)
      : await supabase.from('plataforma_contas_pagar').insert(registro)
    if (error) falha('Falha ao salvar a conta', error)
  },

  async excluirConta(id: string): Promise<void> {
    const { error } = await supabase.from('plataforma_contas_pagar').delete().eq('id', id)
    if (error) falha('Falha ao excluir a conta', error)
  },

  /** Registra o pagamento; se a conta for recorrente, a próxima é criada. Devolve o id da próxima. */
  async pagarConta(id: string, pagoEm: string, valorPago: number, forma: FormaPagamento): Promise<string | null> {
    const { data, error } = await supabase.rpc('plataforma_pagar_conta', {
      p_id: id,
      p_pago_em: pagoEm,
      p_valor_pago: valorPago,
      p_forma: forma,
    })
    if (error) falha('Falha ao registrar o pagamento da conta', error)
    return (data as string | null) ?? null
  },

  async desfazerPagamentoConta(id: string): Promise<void> {
    const { error } = await supabase.rpc('plataforma_desfazer_pagamento_conta', { p_id: id })
    if (error) falha('Falha ao desfazer o pagamento', error)
  },

  // ------------------------------------------------------------- auditoria
  async listarAuditoria(filtro: FiltroAuditoria = {}): Promise<RegistroAuditoria[]> {
    let query = supabase
      .from('plataforma_auditoria')
      .select('*')
      .order('criado_em', { ascending: false })
      .limit(filtro.limite ?? 300)
    if (filtro.tenantId) query = query.eq('tenant_id', filtro.tenantId)
    if (filtro.acao) query = query.eq('acao', filtro.acao)
    if (filtro.de) query = query.gte('criado_em', filtro.de)
    if (filtro.ate) query = query.lte('criado_em', filtro.ate)
    const { data, error } = await query
    if (error) falha('Falha ao carregar o histórico', error)
    return (data ?? []) as RegistroAuditoria[]
  },
}
