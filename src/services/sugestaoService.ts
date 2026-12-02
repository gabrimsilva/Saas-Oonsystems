/**
 * Caixa de sugestões: o cliente envia (com anexos) e acompanha; a plataforma
 * responde, muda o status e, ao cancelar, justifica (regra também no banco).
 */

import { supabase } from '@/lib/supabase'

export type StatusSugestao = 'aberto' | 'pendente' | 'concluido' | 'cancelado'
export type CategoriaSugestao = 'melhoria' | 'nova_funcao' | 'problema' | 'duvida' | 'outro'
export type UrgenciaSugestao = 'baixa' | 'media' | 'alta' | 'urgente'

export interface AnexoSugestao {
  caminho: string
  nome: string
  tipo: string
  tamanho: number
}

export interface Sugestao {
  id: string
  numero: number
  tenant_id: string
  estabelecimento_id: string | null
  autor_id: string | null
  autor_nome: string | null
  titulo: string
  descricao: string
  categoria: CategoriaSugestao
  urgencia: UrgenciaSugestao
  status: StatusSugestao
  anexos: AnexoSugestao[]
  devolutiva: string | null
  devolutiva_em: string | null
  justificativa_cancelamento: string | null
  /** A OonSystems respondeu e ninguém do cliente abriu ainda */
  resposta_nao_lida: boolean
  /** O cliente respondeu ou reabriu e a plataforma ainda não abriu */
  mensagem_cliente_nao_lida: boolean
  status_em: string
  criado_em: string
  atualizado_em: string
}

export type TipoMensagemSugestao = 'mensagem' | 'status' | 'cancelamento' | 'reabertura'

/** Item da conversa (mensagens e mudanças de status, em ordem) */
export interface MensagemSugestao {
  id: string
  sugestao_id: string
  origem: 'cliente' | 'plataforma'
  tipo: TipoMensagemSugestao
  /** Em "status", o novo status */
  texto: string
  autor_nome: string | null
  criado_em: string
}

export interface NovaSugestao {
  titulo: string
  descricao: string
  categoria: CategoriaSugestao
  urgencia: UrgenciaSugestao
  estabelecimentoId?: string | null
}

export const ROTULO_STATUS_SUGESTAO: Record<StatusSugestao, string> = {
  aberto: 'Aberto',
  pendente: 'Pendente',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
}

export const AJUDA_STATUS_SUGESTAO: Record<StatusSugestao, string> = {
  aberto: 'Recebida, ainda não analisada',
  pendente: 'Em análise ou aguardando',
  concluido: 'Resolvida ou implementada',
  cancelado: 'Não será feita (com justificativa)',
}

export const ROTULO_CATEGORIA_SUGESTAO: Record<CategoriaSugestao, string> = {
  melhoria: 'Melhoria',
  nova_funcao: 'Nova funcionalidade',
  problema: 'Problema / erro',
  duvida: 'Dúvida',
  outro: 'Outro',
}

export const ROTULO_URGENCIA_SUGESTAO: Record<UrgenciaSugestao, string> = {
  baixa: 'Baixa',
  media: 'Média',
  alta: 'Alta',
  urgente: 'Urgente',
}

/** Ordem para ordenar por urgência (maior primeiro) */
export const PESO_URGENCIA: Record<UrgenciaSugestao, number> = { urgente: 4, alta: 3, media: 2, baixa: 1 }

export const MAX_ANEXOS = 5
export const MAX_TAMANHO_ANEXO = 10 * 1024 * 1024
export const TIPOS_ANEXO = [
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'application/pdf', 'text/plain', 'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword', 'application/vnd.ms-excel',
  'video/mp4',
]
export const ACEITA_ANEXO = '.png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.mp4'

const PASTA = 'sugestoes-anexos'

/** Cliente do usuário logado (guardado por usuário durante a sessão da aba) */
let tenantEmCache: { userId: string; tenantId: string } | null = null
async function tenantDoUsuario(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession()
  const userId = session?.user.id
  if (!userId) throw new Error('Entre novamente para usar as sugestões')
  if (tenantEmCache?.userId === userId) return tenantEmCache.tenantId
  const { data, error } = await supabase
    .from('usuarios_estabelecimento')
    .select('tenant_id')
    .eq('user_id', userId)
    .eq('ativo', true)
    .limit(1)
    .maybeSingle()
  if (error || !data?.tenant_id) throw new Error('Seu usuário não está ligado a um cliente')
  tenantEmCache = { userId, tenantId: data.tenant_id as string }
  return tenantEmCache.tenantId
}

/** Motivo de recusa do arquivo, ou null se pode anexar */
export function validarAnexo(arquivo: File): string | null {
  if (!TIPOS_ANEXO.includes(arquivo.type)) return `"${arquivo.name}": tipo de arquivo não aceito`
  if (arquivo.size > MAX_TAMANHO_ANEXO) return `"${arquivo.name}": maior que 10 MB`
  return null
}

export function formatarTamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
}

/** Nome seguro para o caminho no armazenamento (o nome original fica no registro) */
function nomeNoArmazenamento(nome: string, i: number): string {
  const limpo = nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .slice(-80)
  return `${i + 1}-${limpo || 'arquivo'}`
}

export interface FiltroSugestoes {
  status?: StatusSugestao[]
  categoria?: CategoriaSugestao | ''
  urgencia?: UrgenciaSugestao | ''
  tenantId?: string
  /** yyyy-mm-dd (inclusive) */
  de?: string
  ate?: string
}

/** Filtro aplicado na tela (as listas são pequenas: tudo vem de uma vez) */
export function filtrarSugestoes(lista: Sugestao[], f: FiltroSugestoes, busca = ''): Sugestao[] {
  const termo = busca.trim().toLowerCase()
  return lista.filter((s) => {
    if (f.status?.length && !f.status.includes(s.status)) return false
    if (f.categoria && s.categoria !== f.categoria) return false
    if (f.urgencia && s.urgencia !== f.urgencia) return false
    if (f.tenantId && s.tenant_id !== f.tenantId) return false
    const dia = diaLocal(s.criado_em)
    if (f.de && dia < f.de) return false
    if (f.ate && dia > f.ate) return false
    if (termo && ![s.titulo, s.descricao, s.autor_nome, `#${s.numero}`].some((t) => t?.toLowerCase().includes(termo))) {
      return false
    }
    return true
  })
}

/** yyyy-mm-dd no fuso local */
export function diaLocal(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export type OrdemSugestoes = 'recentes' | 'antigas' | 'urgencia'

export function ordenarSugestoes(lista: Sugestao[], ordem: OrdemSugestoes): Sugestao[] {
  const copia = [...lista]
  if (ordem === 'antigas') return copia.sort((a, b) => a.criado_em.localeCompare(b.criado_em))
  if (ordem === 'urgencia') {
    return copia.sort((a, b) => PESO_URGENCIA[b.urgencia] - PESO_URGENCIA[a.urgencia] || b.criado_em.localeCompare(a.criado_em))
  }
  return copia.sort((a, b) => b.criado_em.localeCompare(a.criado_em))
}

export const sugestaoService = {
  /** Plataforma: todas as sugestões (a RLS só libera para o administrador). */
  async listar(): Promise<Sugestao[]> {
    const { data, error } = await supabase
      .from('sugestoes')
      .select('*')
      .order('criado_em', { ascending: false })
    if (error) throw new Error(`Erro ao carregar as sugestões: ${error.message}`)
    return (data ?? []) as Sugestao[]
  },

  /**
   * Cliente: só as do próprio cliente. O filtro é necessário porque quem é
   * também administrador da plataforma enxerga as de todos pela RLS.
   */
  async listarDoCliente(): Promise<Sugestao[]> {
    const tenantId = await tenantDoUsuario()
    const { data, error } = await supabase
      .from('sugestoes')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('criado_em', { ascending: false })
    if (error) throw new Error(`Erro ao carregar as sugestões: ${error.message}`)
    return (data ?? []) as Sugestao[]
  },

  /** Quantas aguardam a plataforma: novas (status "aberto") ou com mensagem do cliente */
  async contarAbertas(): Promise<number> {
    const { count, error } = await supabase
      .from('sugestoes')
      .select('id', { count: 'exact', head: true })
      .or('status.eq.aberto,mensagem_cliente_nao_lida.eq.true')
    if (error) throw new Error(error.message)
    return count ?? 0
  },

  /** Cliente: quantas têm resposta da OonSystems ainda não aberta */
  async contarRespostasNaoLidas(): Promise<number> {
    const tenantId = await tenantDoUsuario()
    const { count, error } = await supabase
      .from('sugestoes')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('resposta_nao_lida', true)
    if (error) throw new Error(error.message)
    return count ?? 0
  },

  /** Conversa da sugestão (mais antigas primeiro) */
  async listarMensagens(sugestaoId: string): Promise<MensagemSugestao[]> {
    const { data, error } = await supabase
      .from('sugestoes_mensagens')
      .select('id, sugestao_id, origem, tipo, texto, autor_nome, criado_em')
      .eq('sugestao_id', sugestaoId)
      .order('criado_em', { ascending: true })
    if (error) throw new Error(`Erro ao carregar a conversa: ${error.message}`)
    return (data ?? []) as MensagemSugestao[]
  },

  /** Cliente: responde na conversa (a plataforma é avisada) */
  async responderComoCliente(id: string, texto: string): Promise<void> {
    if (!texto.trim()) throw new Error('Escreva a mensagem')
    const { error } = await supabase.rpc('cliente_responder_sugestao', { p_id: id, p_texto: texto })
    if (error) throw new Error(error.message)
  },

  /** Cliente: reabre uma concluída/cancelada. Justificativa obrigatória. */
  async reabrir(id: string, justificativa: string): Promise<void> {
    if (justificativa.trim().length < 10) throw new Error('Para reabrir, escreva a justificativa (pelo menos 10 caracteres)')
    const { error } = await supabase.rpc('cliente_reabrir_sugestao', { p_id: id, p_justificativa: justificativa })
    if (error) throw new Error(error.message)
  },

  /** Plataforma: abriu a sugestão, a mensagem do cliente deixa de ser novidade */
  async marcarLidaPlataforma(id: string): Promise<void> {
    const { error } = await supabase.rpc('plataforma_marcar_sugestao_lida', { p_id: id })
    if (error) throw new Error(error.message)
  },

  /** Cliente: abriu a sugestão, a resposta deixa de ser novidade */
  async marcarLida(id: string): Promise<void> {
    const { error } = await supabase.rpc('marcar_sugestao_lida', { p_id: id })
    if (error) throw new Error(error.message)
  },

  /**
   * Envia a sugestão. Os anexos sobem antes (na pasta do cliente/sugestão) e,
   * se a gravação falhar, são apagados.
   */
  async enviar(dados: NovaSugestao, arquivos: File[]): Promise<Sugestao> {
    if (arquivos.length > MAX_ANEXOS) throw new Error(`Envie no máximo ${MAX_ANEXOS} anexos`)
    for (const a of arquivos) {
      const erro = validarAnexo(a)
      if (erro) throw new Error(erro)
    }

    // Cliente do usuário logado (a pasta dos anexos é por cliente; o banco confere de novo)
    const tenantId = await tenantDoUsuario()

    const id = crypto.randomUUID()
    const anexos: AnexoSugestao[] = []
    try {
      for (const [i, arquivo] of arquivos.entries()) {
        const caminho = `${tenantId}/${id}/${nomeNoArmazenamento(arquivo.name, i)}`
        const { error } = await supabase.storage.from(PASTA).upload(caminho, arquivo, { contentType: arquivo.type })
        if (error) throw new Error(`Não foi possível enviar "${arquivo.name}": ${error.message}`)
        anexos.push({ caminho, nome: arquivo.name, tipo: arquivo.type, tamanho: arquivo.size })
      }

      const { data, error } = await supabase
        .from('sugestoes')
        .insert({
          id,
          tenant_id: tenantId,
          estabelecimento_id: dados.estabelecimentoId ?? null,
          titulo: dados.titulo.trim(),
          descricao: dados.descricao.trim(),
          categoria: dados.categoria,
          urgencia: dados.urgencia,
          anexos,
        })
        .select('*')
        .single()
      if (error) throw new Error(`Erro ao enviar a sugestão: ${error.message}`)
      return data as Sugestao
    } catch (e) {
      if (anexos.length) await supabase.storage.from(PASTA).remove(anexos.map((a) => a.caminho)).catch(() => {})
      throw e
    }
  },

  /** Link temporário (10 min) para abrir/baixar um anexo */
  async linkAnexo(anexo: AnexoSugestao): Promise<string> {
    const { data, error } = await supabase.storage.from(PASTA).createSignedUrl(anexo.caminho, 600, { download: anexo.nome })
    if (error || !data?.signedUrl) throw new Error('Não foi possível abrir o anexo')
    return data.signedUrl
  },

  /** Plataforma: muda o status e grava a devolutiva. Cancelar exige justificativa. */
  async responder(id: string, status: StatusSugestao, devolutiva: string, justificativa: string): Promise<void> {
    if (status === 'cancelado' && justificativa.trim().length < 10) {
      throw new Error('Para cancelar, escreva a justificativa (pelo menos 10 caracteres)')
    }
    const { error } = await supabase.rpc('plataforma_responder_sugestao', {
      p_id: id,
      p_status: status,
      p_devolutiva: devolutiva,
      p_justificativa: status === 'cancelado' ? justificativa : null,
    })
    if (error) throw new Error(error.message)
  },
}
