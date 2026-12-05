/**
 * Módulo Fiscal (NFC-e) — acesso do navegador.
 *
 * Leitura de documentos, configuração e produtos pela RLS; tudo que fala com
 * a Brasil NFe (emitir, consultar, cancelar, arquivos, configuração da
 * integração, exportação) passa pela Edge Function "fiscal".
 */

import { supabase } from '@/lib/supabase'
import { mensagemErroEdgeFunction } from '@/services/edgeFunction'
import { tenantId } from '@/services/tenant'
import type { PerfilFiscal } from '../../../supabase/functions/_shared/fiscal/notaNfce'

export type { PerfilFiscal }

export type StatusDocumento = 'pendente' | 'processando' | 'autorizada' | 'rejeitada' | 'erro_comunicacao' | 'cancelada'
export type OrigemFiscal = 'venda' | 'comanda'

export interface StatusFiscal {
  /** Recurso contratado e ativo (pode emitir) */
  contratado: boolean
  /** Já teve o recurso ou documentos (pode consultar o histórico) */
  historico: boolean
  ambiente: 1 | 2
  integracao: 'nao_configurada' | 'configurada' | 'erro'
  emissao_automatica: boolean
  imprimir_automatico: boolean
  pedir_cpf: boolean
  impressora: string | null
  largura_papel: 58 | 80
}

export const STATUS_FISCAL_VAZIO: StatusFiscal = {
  contratado: false,
  historico: false,
  ambiente: 2,
  integracao: 'nao_configurada',
  emissao_automatica: true,
  imprimir_automatico: true,
  pedir_cpf: true,
  impressora: null,
  largura_papel: 80,
}

export interface DocumentoFiscal {
  id: string
  estabelecimento_id: string
  origem_tipo: OrigemFiscal
  origem_id: string
  origem_numero: string | null
  ambiente: 1 | 2
  cnpj_emitente: string
  status: StatusDocumento
  serie: string | null
  numero: number | null
  chave: string | null
  protocolo: string | null
  codigo_sefaz: number | null
  mensagem: string | null
  identificador: string
  valor_total: number
  valor_desconto: number
  consumidor_documento: string | null
  consumidor_nome: string | null
  snapshot: {
    itens?: Array<{ nome: string; quantidade: number; valorTotal: number; desconto?: number; outras?: number; fiscal?: PerfilFiscal }>
    pagamentos?: Array<{ forma: string; valor: number; valorRecebido?: number | null }>
    entrega?: boolean
  }
  xml_path: string | null
  pdf_path: string | null
  cancelamento_xml_path: string | null
  cancelamento_protocolo: string | null
  cancelamento_justificativa: string | null
  tentativas: number
  ultima_tentativa_em: string | null
  proxima_tentativa_em: string | null
  emitida_em: string | null
  autorizada_em: string | null
  cancelada_em: string | null
  criado_em: string
}

export interface EventoFiscal {
  id: number
  documento_id: string | null
  tipo: string
  sucesso: boolean | null
  codigo: string | null
  mensagem: string | null
  criado_em: string
}

export interface ConfigFiscal {
  estabelecimento_id: string
  razao_social: string | null
  nome_fantasia: string | null
  cnpj: string | null
  inscricao_estadual: string | null
  inscricao_municipal: string | null
  crt: 1 | 2 | 3 | 4 | null
  cnae: string | null
  telefone: string | null
  email: string | null
  cep: string | null
  logradouro: string | null
  numero: string | null
  complemento: string | null
  bairro: string | null
  municipio: string | null
  codigo_ibge: string | null
  uf: string | null
  ambiente: 1 | 2
  producao_liberada: boolean
  serie: string | null
  csc_id_homologacao: string | null
  csc_id_producao: string | null
  tem_csc_homologacao: boolean
  tem_csc_producao: boolean
  perfil_pizza: PerfilFiscal | null
  perfil_combo: PerfilFiscal | null
  emissao_automatica: boolean
  imprimir_automatico: boolean
  pedir_cpf: boolean
  impressora: string | null
  largura_papel: 58 | 80
  enviar_email: boolean
  integracao_status: 'nao_configurada' | 'configurada' | 'erro'
  tem_token: boolean
  ultima_comunicacao: string | null
  ultima_mensagem: string | null
  certificado_validade: string | null
  certificado_titular: string | null
}

export interface ResumoFiscal {
  total: number
  autorizadas: number
  rejeitadas: number
  canceladas: number
  pendentes: number
  valor_autorizado: number
  valor_cancelado: number
}

export interface ProdutoFiscal extends PerfilFiscal {
  produto_id: string
  estabelecimento_id: string
}

export interface ResultadoEmissao {
  documento: DocumentoFiscal | null
  pendencias?: string[]
  em_andamento?: boolean
  ja_existia?: boolean
  erro?: string
}

async function chamar<T>(acao: string, corpo: Record<string, unknown> = {}, padrao = 'Não foi possível concluir a operação fiscal.'): Promise<T> {
  const { data, error } = await supabase.functions.invoke('fiscal', {
    body: { acao, estabelecimento_id: corpo.estabelecimento_id ?? tenantId(), ...corpo },
  })
  if (error) throw new Error(await mensagemErroEdgeFunction(error, padrao))
  return data as T
}

/** Campos de perfil fiscal aceitos no cadastro de produto. */
export const CAMPOS_PERFIL: Array<keyof PerfilFiscal> = [
  'ncm', 'cest', 'cfop', 'origem', 'gtin', 'unidade_comercial', 'unidade_tributavel', 'fator_conversao',
  'cst_icms', 'aliquota_icms', 'cst_pis', 'aliquota_pis', 'cst_cofins', 'aliquota_cofins',
  'codigo_beneficio', 'codigo_tributacao', 'ibscbs_classificacao', 'informacao_adicional',
]

export const fiscalService = {
  async status(estabelecimentoId: string): Promise<StatusFiscal> {
    const { data, error } = await supabase.rpc('fiscal_meu_status', { p_estabelecimento_id: estabelecimentoId })
    if (error || !data) return STATUS_FISCAL_VAZIO
    return { ...STATUS_FISCAL_VAZIO, ...(data as Partial<StatusFiscal>) }
  },

  async config(): Promise<ConfigFiscal | null> {
    const { data, error } = await supabase.from('fiscal_config').select('*').eq('estabelecimento_id', tenantId()).maybeSingle()
    if (error) throw new Error('Não foi possível carregar as configurações fiscais.')
    return data as ConfigFiscal | null
  },

  async resumo(inicio: Date, fim: Date, ambiente: 1 | 2): Promise<ResumoFiscal> {
    const { data, error } = await supabase.rpc('fiscal_resumo', {
      p_estabelecimento_id: tenantId(),
      p_inicio: inicio.toISOString(),
      p_fim: fim.toISOString(),
      p_ambiente: ambiente,
    })
    if (error) throw new Error('Não foi possível carregar os indicadores fiscais.')
    return data as ResumoFiscal
  },

  async documentos(filtro: {
    inicio: Date
    fim: Date
    ambiente: 1 | 2
    status?: StatusDocumento[]
    busca?: string
    limite?: number
  }): Promise<DocumentoFiscal[]> {
    let q = supabase
      .from('fiscal_documentos')
      .select('*')
      .eq('estabelecimento_id', tenantId())
      .eq('ambiente', filtro.ambiente)
      .gte('criado_em', filtro.inicio.toISOString())
      .lt('criado_em', filtro.fim.toISOString())
      .order('criado_em', { ascending: false })
      .limit(filtro.limite ?? 500)
    if (filtro.status?.length) q = q.in('status', filtro.status)
    const busca = (filtro.busca ?? '').trim()
    if (busca) {
      const digitos = busca.replace(/\D/g, '')
      if (digitos.length === 44) q = q.eq('chave', digitos)
      else if (digitos.length === 11 || digitos.length === 14) q = q.eq('consumidor_documento', digitos)
      else if (/^\d{1,9}$/.test(busca)) q = q.eq('numero', Number(busca))
      else q = q.ilike('origem_numero', `%${busca.replace(/[%_,()]/g, '')}%`)
    }
    const { data, error } = await q
    if (error) throw new Error('Não foi possível carregar as notas fiscais.')
    return (data ?? []) as DocumentoFiscal[]
  },

  async pendencias(): Promise<DocumentoFiscal[]> {
    const { data, error } = await supabase
      .from('fiscal_documentos')
      .select('*')
      .eq('estabelecimento_id', tenantId())
      .in('status', ['pendente', 'processando', 'rejeitada', 'erro_comunicacao'])
      .order('criado_em', { ascending: false })
      .limit(300)
    if (error) throw new Error('Não foi possível carregar as pendências fiscais.')
    return (data ?? []) as DocumentoFiscal[]
  },

  async documentoDaOrigem(origem: OrigemFiscal, origemId: string): Promise<DocumentoFiscal | null> {
    const { data } = await supabase
      .from('fiscal_documentos')
      .select('*')
      .eq('origem_tipo', origem)
      .eq('origem_id', origemId)
      .order('ambiente', { ascending: true })
      .limit(1)
      .maybeSingle()
    return (data as DocumentoFiscal | null) ?? null
  },

  async eventos(documentoId: string): Promise<EventoFiscal[]> {
    const { data } = await supabase
      .from('fiscal_eventos')
      .select('id, documento_id, tipo, sucesso, codigo, mensagem, criado_em')
      .eq('documento_id', documentoId)
      .order('criado_em', { ascending: true })
    return (data ?? []) as EventoFiscal[]
  },

  async eventosRecentes(limite = 8): Promise<EventoFiscal[]> {
    const { data } = await supabase
      .from('fiscal_eventos')
      .select('id, documento_id, tipo, sucesso, codigo, mensagem, criado_em')
      .eq('estabelecimento_id', tenantId())
      .order('criado_em', { ascending: false })
      .limit(limite)
    return (data ?? []) as EventoFiscal[]
  },

  // ---------------------------------------------------------------- produtos
  async produtosFiscais(): Promise<Record<string, ProdutoFiscal>> {
    const { data, error } = await supabase.from('produto_fiscal').select('*').eq('estabelecimento_id', tenantId())
    if (error) return {}
    return Object.fromEntries((data ?? []).map((p) => [p.produto_id, p as ProdutoFiscal]))
  },

  async produtoFiscal(produtoId: string): Promise<ProdutoFiscal | null> {
    const { data } = await supabase.from('produto_fiscal').select('*').eq('produto_id', produtoId).maybeSingle()
    return (data as ProdutoFiscal | null) ?? null
  },

  /** Grava (ou substitui) as informações fiscais de vários produtos. */
  async salvarProdutos(produtoIds: string[], perfil: PerfilFiscal): Promise<void> {
    await this.salvarPerfis(produtoIds.map((id) => ({ produtoId: id, perfil })))
  },

  /** Grava um perfil por produto (edição em lote). */
  async salvarPerfis(itens: Array<{ produtoId: string; perfil: PerfilFiscal }>): Promise<void> {
    if (itens.length === 0) return
    const linhas = itens.map(({ produtoId, perfil }) => ({
      produto_id: produtoId,
      estabelecimento_id: tenantId(),
      ...limparPerfil(perfil),
      atualizado_em: new Date().toISOString(),
    }))
    const { error } = await supabase.from('produto_fiscal').upsert(linhas, { onConflict: 'produto_id' })
    if (error) throw new Error(`Não foi possível salvar as informações fiscais: ${error.message}`)
  },

  // ---------------------------------------------------------------- Edge Function
  emitir: (origem: OrigemFiscal, origemId: string, cpf?: string | null) =>
    chamar<ResultadoEmissao>('emitir', { origem_tipo: origem, origem_id: origemId, cpf: cpf || null }, 'Não foi possível emitir a NFC-e.'),
  reprocessar: (documentoId: string) => chamar<ResultadoEmissao>('reprocessar', { documento_id: documentoId }, 'Não foi possível reprocessar a NFC-e.'),
  consultar: (documentoId: string) =>
    chamar<{ documento: DocumentoFiscal; encontrada: boolean; mensagem?: string }>('consultar', { documento_id: documentoId }, 'Não foi possível consultar a nota.'),
  cancelar: (documentoId: string, justificativa: string) =>
    chamar<{ documento: DocumentoFiscal }>('cancelar', { documento_id: documentoId, justificativa }, 'Não foi possível cancelar a NFC-e.'),
  arquivo: (documentoId: string, tipo: 'xml' | 'pdf' | 'cancelamento', opcoes: { baixar?: boolean; reimpressao?: boolean } = {}) =>
    chamar<{ url: string }>('arquivo', { documento_id: documentoId, tipo, ...opcoes }, 'Arquivo indisponível.'),
  processarPendentes: () => chamar<{ processados: number }>('processar_pendentes'),
  salvarConfig: (dados: Partial<ConfigFiscal>, segredos: { token_empresa?: string; csc_homologacao?: string; csc_producao?: string }) =>
    chamar<{ config: ConfigFiscal; aviso: string | null }>('salvar_config', { dados, segredos }, 'Não foi possível salvar as configurações fiscais.'),
  testarConexao: () => chamar<{ ok: boolean; mensagem: string }>('testar_conexao', {}, 'Não foi possível testar a conexão.'),
  enviarCertificado: (base64: string, senha: string) =>
    chamar<{ validade: string | null }>('certificado', { base64, senha }, 'Não foi possível enviar o certificado.'),
  exportar: (filtro: { inicio: Date; fim: Date; ambiente: 1 | 2; status?: StatusDocumento[] }) =>
    chamar<{ url: string; documentos: number }>('exportar', {
      inicio: filtro.inicio.toISOString(), fim: filtro.fim.toISOString(), ambiente: filtro.ambiente, status: filtro.status ?? [],
    }, 'Não foi possível exportar.'),
  /** Super Admin */
  liberarProducao: (estabelecimentoId: string, liberar: boolean) =>
    chamar<{ ok: boolean }>('liberar_producao', { estabelecimento_id: estabelecimentoId, liberar }, 'Não foi possível alterar a liberação de produção.'),
}

export function limparPerfil(perfil: PerfilFiscal): PerfilFiscal {
  const numero = (v: unknown) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v))
  const texto = (v: unknown) => {
    const s = String(v ?? '').trim()
    return s ? s : null
  }
  const digitos = (v: unknown) => texto(String(v ?? '').replace(/\D/g, ''))
  return {
    ncm: digitos(perfil.ncm),
    cest: digitos(perfil.cest),
    cfop: digitos(perfil.cfop),
    origem: numero(perfil.origem),
    gtin: texto(perfil.gtin)?.toUpperCase() === 'SEM GTIN' ? 'SEM GTIN' : digitos(perfil.gtin),
    unidade_comercial: texto(perfil.unidade_comercial)?.toUpperCase() ?? null,
    unidade_tributavel: texto(perfil.unidade_tributavel)?.toUpperCase() ?? null,
    fator_conversao: numero(perfil.fator_conversao),
    cst_icms: digitos(perfil.cst_icms),
    aliquota_icms: numero(perfil.aliquota_icms),
    cst_pis: digitos(perfil.cst_pis),
    aliquota_pis: numero(perfil.aliquota_pis),
    cst_cofins: digitos(perfil.cst_cofins),
    aliquota_cofins: numero(perfil.aliquota_cofins),
    codigo_beneficio: texto(perfil.codigo_beneficio),
    codigo_tributacao: texto(perfil.codigo_tributacao),
    ibscbs_classificacao: digitos(perfil.ibscbs_classificacao),
    informacao_adicional: texto(perfil.informacao_adicional),
  }
}

// ---------------------------------------------------------------- apresentação

export const ROTULO_STATUS: Record<StatusDocumento, string> = {
  pendente: 'Pendente',
  processando: 'Processando',
  autorizada: 'Autorizada',
  rejeitada: 'Rejeitada',
  erro_comunicacao: 'Falha de comunicação',
  cancelada: 'Cancelada',
}

/** Variante do Badge para cada situação (verde, vermelho, amarelo, azul, cinza). */
export const TOM_STATUS: Record<StatusDocumento, 'success' | 'destructive' | 'warning' | 'info' | 'secondary'> = {
  autorizada: 'success',
  rejeitada: 'destructive',
  erro_comunicacao: 'warning',
  pendente: 'warning',
  processando: 'info',
  cancelada: 'secondary',
}

/** Rejeição por cadastro incompleto (validada antes de enviar à SEFAZ). */
export const ehCadastroIncompleto = (d: Pick<DocumentoFiscal, 'status' | 'codigo_sefaz' | 'mensagem'>) =>
  d.status === 'rejeitada' && d.codigo_sefaz == null && (d.mensagem ?? '').startsWith('Cadastro incompleto')

export const ROTULO_CRT: Record<number, string> = {
  1: 'Simples Nacional',
  2: 'Simples Nacional — excesso de sublimite',
  3: 'Regime normal',
  4: 'MEI',
}

export const formatarChave = (chave: string | null) => (chave ? chave.replace(/(\d{4})(?=\d)/g, '$1 ') : '')
export const formatarDocumento = (doc: string | null) => {
  const d = (doc ?? '').replace(/\D/g, '')
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return doc ?? ''
}

/** Completo para o modelo de cálculo do sistema (regra da Edge Function). */
export { pendenciasDoPerfil, documentoValido } from '../../../supabase/functions/_shared/fiscal/notaNfce'
