// Edge Function "fiscal": módulo Fiscal (NFC-e pela Brasil NFe).
//
// POST { acao, estabelecimento_id, ... } com o JWT do usuário.
// Toda emissão, consulta, cancelamento, configuração e exportação passa por
// aqui: o navegador nunca fala com a Brasil NFe nem vê token/CSC/certificado.
//
// Regras gerais:
// * usuário precisa pertencer ao estabelecimento (mesma regra da RLS);
// * emitir/reprocessar exige o recurso contratado (fiscal_contratacoes.ativo);
// * consultar e baixar arquivos continuam liberados com o recurso desligado
//   (o histórico é da loja);
// * cancelar, exportar, configurar e certificado: só administradores;
// * produção só depois de liberada pela OonSystems (acao liberar_producao).
//
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BRASILNFE_USER_TOKEN
// (opcional: sem ele a loja informa o token da empresa manualmente).
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { zipSync, strToU8 } from 'https://esm.sh/fflate@0.8.2'
import { brasilNfe, ErroComunicacao, type CredenciaisFiscais } from '../_shared/fiscal/brasilNfe.ts'
import {
  documentoValido,
  itensDaOrigem,
  montarNotaNfce,
  normalizarRetornoConsulta,
  normalizarRetornoEmissao,
  pagamentosDaOrigem,
  podeCancelar,
  proximaTentativa,
  type Crt,
  type PerfilFiscal,
  type RetornoNormalizado,
} from '../_shared/fiscal/notaNfce.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

class ErroUsuario extends Error {
  constructor(mensagem: string, readonly status = 400) {
    super(mensagem)
  }
}

type Perfil = 'administrador_geral' | 'administrador_estabelecimento' | 'operador'
interface Contexto {
  db: SupabaseClient
  userId: string
  perfil: Perfil | null
  funcao: string | null
  plataforma: boolean
  estabelecimentoId: string
  tenantId: string
}

const ADMIN: Perfil[] = ['administrador_geral', 'administrador_estabelecimento']
const ehAdmin = (c: Contexto) => c.plataforma || (c.perfil !== null && ADMIN.includes(c.perfil))
const podeOperar = (c: Contexto) => ehAdmin(c) || (c.perfil === 'operador' && c.funcao !== 'entregador')
const exigir = (ok: boolean, msg = 'Você não tem permissão para esta ação.') => {
  if (!ok) throw new ErroUsuario(msg, 403)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const soDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '')

// ------------------------------------------------------------------ acesso
async function contexto(req: Request, db: SupabaseClient, estabelecimentoId: string): Promise<Contexto> {
  const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
  const { data: { user } } = await db.auth.getUser(jwt)
  if (!user) throw new ErroUsuario('Sessão expirada. Entre novamente.', 401)
  if (!UUID.test(estabelecimentoId)) throw new ErroUsuario('Estabelecimento inválido.')

  const { data: estab } = await db.from('estabelecimentos').select('id, tenant_id').eq('id', estabelecimentoId).maybeSingle()
  if (!estab) throw new ErroUsuario('Estabelecimento não encontrado.', 404)

  const { data: adm } = await db.from('plataforma_admins').select('user_id').eq('user_id', user.id).maybeSingle()
  if (adm) {
    return { db, userId: user.id, perfil: null, funcao: null, plataforma: true, estabelecimentoId, tenantId: estab.tenant_id }
  }

  const { data: ue } = await db
    .from('usuarios_estabelecimento')
    .select('perfil, estabelecimento_id, tenant_id, ativo')
    .eq('user_id', user.id)
    .eq('ativo', true)
    .maybeSingle()
  const { data: tenant } = await db.from('tenants').select('status').eq('id', estab.tenant_id).maybeSingle()
  const mesmoTenant = ue && ue.tenant_id === estab.tenant_id && ['trial', 'ativo'].includes(tenant?.status ?? '')
  const acessa = mesmoTenant && (ue!.perfil === 'administrador_geral' || ue!.estabelecimento_id === estabelecimentoId)
  if (!acessa) throw new ErroUsuario('Você não tem acesso a este estabelecimento.', 403)

  let funcao: string | null = null
  if (ue!.perfil === 'operador') {
    const { data: f } = await db.from('funcionarios').select('funcao').eq('user_id', user.id).maybeSingle()
    funcao = f?.funcao ?? null
  }
  return { db, userId: user.id, perfil: ue!.perfil as Perfil, funcao, plataforma: false, estabelecimentoId, tenantId: estab.tenant_id }
}

async function contratado(c: Contexto): Promise<boolean> {
  const { data } = await c.db.from('fiscal_contratacoes').select('ativo').eq('estabelecimento_id', c.estabelecimentoId).maybeSingle()
  return !!data?.ativo
}

async function config(c: Contexto) {
  const { data } = await c.db.from('fiscal_config').select('*').eq('estabelecimento_id', c.estabelecimentoId).maybeSingle()
  return data
}

async function credenciais(c: Contexto): Promise<CredenciaisFiscais> {
  const { data } = await c.db.from('fiscal_segredos').select('token_empresa').eq('estabelecimento_id', c.estabelecimentoId).maybeSingle()
  if (!data?.token_empresa) throw new ErroUsuario('Integração com a Brasil NFe ainda não configurada.')
  return { token: data.token_empresa, userToken: Deno.env.get('BRASILNFE_USER_TOKEN') ?? null }
}

/** Ambiente efetivo: produção só quando escolhida E liberada. */
const ambienteDe = (cfg: any): 1 | 2 => (cfg?.ambiente === 1 && cfg?.producao_liberada ? 1 : 2)

async function evento(c: Contexto, tipo: string, dados: { documentoId?: string | null; sucesso?: boolean; codigo?: string | null; mensagem?: string; extra?: unknown }) {
  await c.db.from('fiscal_eventos').insert({
    estabelecimento_id: c.estabelecimentoId,
    documento_id: dados.documentoId ?? null,
    tipo,
    sucesso: dados.sucesso ?? null,
    codigo: dados.codigo ?? null,
    mensagem: dados.mensagem?.slice(0, 1000) ?? null,
    dados: dados.extra ?? null,
    usuario_id: c.userId,
  })
}

function base64ParaBytes(b64: string): Uint8Array {
  const limpo = b64.replace(/^data:[^,]+,/, '').replace(/\s/g, '')
  return Uint8Array.from(atob(limpo), (ch) => ch.charCodeAt(0))
}

async function guardarArquivo(c: Contexto, caminho: string, b64: string, tipo: string): Promise<string | null> {
  const { error } = await c.db.storage.from('fiscal').upload(caminho, base64ParaBytes(b64), { contentType: tipo, upsert: true })
  if (error) {
    console.error('fiscal: falha ao guardar arquivo', caminho, error.message)
    return null
  }
  return caminho
}

/** Registra a última comunicação com a Brasil NFe (aparece na Visão geral). */
async function comunicou(c: Contexto, mensagem: string) {
  await c.db.from('fiscal_config').update({
    ultima_comunicacao: new Date().toISOString(),
    ultima_mensagem: mensagem.slice(0, 500),
  }).eq('estabelecimento_id', c.estabelecimentoId)
}

// ------------------------------------------------------------------ origem da nota
interface Origem {
  tipo: 'venda' | 'comanda'
  id: string
  numero: string
  total: number
  itens: unknown
  pagamentos: ReturnType<typeof pagamentosDaOrigem>
  entrega: boolean
  destinatario: { documento?: string | null; nome?: string | null; email?: string | null; endereco?: Record<string, string | null> | null } | null
}

async function carregarOrigem(c: Contexto, tipo: string, id: string): Promise<Origem> {
  if (!UUID.test(id)) throw new ErroUsuario('Venda inválida.')
  if (tipo === 'venda') {
    const { data: v } = await c.db.from('sales').select('*').eq('id', id).eq('estabelecimento_id', c.estabelecimentoId).maybeSingle()
    if (!v) throw new ErroUsuario('Venda não encontrada.', 404)
    if (v.sale_type === 'INTERNAL_CONSUMPTION' || v.payment_method === 'INTERNAL_CONSUMPTION') {
      throw new ErroUsuario('Consumo interno não gera NFC-e.')
    }
    let pedido: any = null
    if (v.pedido_id) {
      const { data } = await c.db.from('pedidos').select('*').eq('pedido_id', v.pedido_id).eq('estabelecimento_id', c.estabelecimentoId).maybeSingle()
      pedido = data
    }
    const total = Number(v.total_amount) || 0
    const entrega = v.sale_type === 'DELIVERY' && (pedido ? pedido.entrega_domicilio !== false : true)
    return {
      tipo: 'venda',
      id,
      numero: v.sale_number,
      total,
      itens: v.items,
      pagamentos: pagamentosDaOrigem({ ...v, total, pixDinamico: !!pedido?.mercado_pago_payment_id }),
      entrega,
      destinatario: pedido
        ? {
            documento: soDigitos(pedido.cliente_cpf) || null,
            nome: `${pedido.cliente_nome ?? ''} ${pedido.cliente_sobrenome ?? ''}`.trim(),
            email: pedido.cliente_email ?? null,
            endereco: {
              cep: pedido.cliente_cep, logradouro: pedido.cliente_endereco, numero: pedido.cliente_numero,
              complemento: pedido.cliente_complemento, bairro: pedido.cliente_bairro,
              municipio: pedido.cliente_cidade, uf: pedido.cliente_estado,
            },
          }
        : v.customer_name ? { nome: v.customer_name } : null,
    }
  }
  if (tipo === 'comanda') {
    const { data: h } = await c.db.from('historico_comandas').select('*').eq('id', id).eq('estabelecimento_id', c.estabelecimentoId).maybeSingle()
    if (!h) throw new ErroUsuario('Comanda não encontrada.', 404)
    const total = Number(h.total) || 0
    return {
      tipo: 'comanda', id, numero: `Comanda ${h.numero_comanda}`, total, itens: h.itens,
      pagamentos: pagamentosDaOrigem({ ...h, total }), entrega: false, destinatario: null,
    }
  }
  throw new ErroUsuario('Origem da nota inválida.')
}

// ------------------------------------------------------------------ emissão
async function aplicarRetorno(c: Contexto, doc: any, r: RetornoNormalizado, ambiente: number) {
  const agora = new Date().toISOString()
  const mudancas: Record<string, unknown> = {
    status: r.status,
    mensagem: r.mensagem?.slice(0, 1000) || null,
    codigo_sefaz: r.codigoSefaz,
    atualizado_em: agora,
  }
  if (r.status === 'autorizada') {
    const chave = r.chave ?? doc.chave
    Object.assign(mudancas, {
      chave, protocolo: r.protocolo ?? doc.protocolo, numero: r.numero ?? doc.numero, serie: r.serie ?? doc.serie,
      autorizada_em: doc.autorizada_em ?? agora, proxima_tentativa_em: null,
    })
    if (chave) {
      const pasta = `${c.estabelecimentoId}/${ambiente}/${chave}`
      if (r.xmlBase64) mudancas.xml_path = await guardarArquivo(c, `${pasta}.xml`, r.xmlBase64, 'application/xml')
      if (r.pdfBase64) mudancas.pdf_path = await guardarArquivo(c, `${pasta}.pdf`, r.pdfBase64, 'application/pdf')
    }
  } else if (r.status === 'erro_comunicacao') {
    mudancas.proxima_tentativa_em = proximaTentativa(doc.tentativas ?? 0)?.toISOString() ?? null
  } else {
    mudancas.proxima_tentativa_em = null
  }
  const { data } = await c.db.from('fiscal_documentos').update(mudancas).eq('id', doc.id).select('*').single()
  return data
}

async function emitir(c: Contexto, body: any, documentoExistente?: any) {
  exigir(podeOperar(c))
  if (!(await contratado(c))) throw new ErroUsuario('O Módulo Fiscal não está ativo para este estabelecimento.', 403)
  const cfg = await config(c)
  if (!cfg?.cnpj || !cfg?.crt || !cfg?.tem_token) {
    throw new ErroUsuario('Configurações fiscais incompletas. Peça ao administrador para concluir em Fiscal › Configurações.')
  }
  const ambiente = ambienteDe(cfg)
  const tipo = documentoExistente?.origem_tipo ?? body.origem_tipo
  const origemId = documentoExistente?.origem_id ?? body.origem_id
  const origem = await carregarOrigem(c, tipo, origemId)
  if (!(origem.total > 0)) throw new ErroUsuario('Venda sem valor não gera NFC-e.')

  const cpfInformado = soDigitos(body.cpf)
  if (cpfInformado && !documentoValido(cpfInformado)) throw new ErroUsuario('CPF/CNPJ do consumidor inválido.')

  // Documento atual desta venda neste ambiente (uma nota por venda)
  let { data: doc } = await c.db.from('fiscal_documentos').select('*')
    .eq('origem_tipo', origem.tipo).eq('origem_id', origem.id).eq('ambiente', ambiente).maybeSingle()

  if (doc && ['autorizada', 'cancelada'].includes(doc.status)) return { documento: doc, ja_existia: true }
  if (doc?.status === 'processando' && doc.ultima_tentativa_em && Date.now() - new Date(doc.ultima_tentativa_em).getTime() < 90_000) {
    return { documento: doc, em_andamento: true }
  }

  const cred = await credenciais(c)

  // Falha de comunicação anterior: consultar antes de reenviar (evita nota em dobro)
  if (doc && ['erro_comunicacao', 'processando'].includes(doc.status)) {
    try {
      const consulta = normalizarRetornoConsulta(await brasilNfe.consultarPorIdentificador(cred, doc.identificador, ambiente))
      if (consulta.encontrada && consulta.status === 'autorizada') {
        const atualizado = await aplicarRetorno(c, doc, consulta, ambiente)
        await evento(c, 'consulta_autorizada', { documentoId: doc.id, sucesso: true, codigo: String(consulta.codigoSefaz ?? ''), mensagem: consulta.mensagem })
        return { documento: atualizado }
      }
      if (consulta.encontrada && consulta.status === 'rejeitada') {
        doc = await aplicarRetorno(c, doc, consulta, ambiente)
      }
    } catch (err) {
      if (err instanceof ErroComunicacao) {
        await evento(c, 'consulta_falhou', { documentoId: doc.id, sucesso: false, mensagem: err.message })
        return { documento: doc, erro: err.message }
      }
      throw err
    }
  }

  // Produtos e perfis fiscais (cópia guardada no documento)
  const itens = itensDaOrigem(origem.itens)
  const ids = [...new Set(itens.map((i) => i.produtoId).filter((x): x is string => !!x && UUID.test(x)))]
  const fiscalDosProdutos: Record<string, PerfilFiscal> = {}
  if (ids.length) {
    const { data } = await c.db.from('produto_fiscal').select('*').in('produto_id', ids).eq('estabelecimento_id', c.estabelecimentoId)
    for (const p of data ?? []) fiscalDosProdutos[p.produto_id] = p
  }

  const destinatario = origem.destinatario ?? (cpfInformado ? {} : null)
  if (destinatario && cpfInformado) destinatario.documento = cpfInformado

  // Identificador: novo a cada reenvio de nota rejeitada (a SEFAZ já viu o anterior)
  const novoDoc = !doc
  const id = doc?.id ?? crypto.randomUUID()
  const tentativa = (doc?.tentativas ?? 0) + 1
  const identificador = !doc ? `${id}-1` : doc.status === 'rejeitada' ? `${id}-${tentativa}` : doc.identificador

  const resultado = montarNotaNfce({
    crt: cfg.crt as Crt,
    ambiente,
    identificador,
    itens,
    pagamentos: origem.pagamentos,
    valorTotal: origem.total,
    entrega: origem.entrega,
    destinatario,
    fiscalDosProdutos,
    perfilPizza: cfg.perfil_pizza,
    perfilCombo: cfg.perfil_combo,
    observacao: origem.numero,
    enviarEmail: cfg.enviar_email === true,
  })

  const snapshot = {
    itens: resultado.itens?.map((f) => ({ ...f.item, desconto: f.desconto, outras: f.outras, fiscal: f.perfil })) ?? itens,
    pagamentos: origem.pagamentos,
    entrega: origem.entrega,
    crt: cfg.crt,
  }
  const base = {
    tenant_id: c.tenantId,
    estabelecimento_id: c.estabelecimentoId,
    origem_tipo: origem.tipo,
    origem_id: origem.id,
    origem_numero: origem.numero,
    ambiente,
    cnpj_emitente: cfg.cnpj,
    valor_total: origem.total,
    valor_desconto: resultado.itens?.reduce((a, f) => a + f.desconto, 0) ?? 0,
    consumidor_documento: destinatario?.documento || null,
    consumidor_nome: destinatario?.nome || null,
    snapshot,
    atualizado_em: new Date().toISOString(),
  }

  if (!resultado.ok) {
    const mensagem = `Cadastro incompleto: ${resultado.pendencias.join(' | ')}`
    const linha = { ...base, status: 'rejeitada', mensagem: mensagem.slice(0, 1000), codigo_sefaz: null, identificador }
    const { data } = novoDoc
      ? await c.db.from('fiscal_documentos').insert({ id, ...linha, criado_por: c.userId }).select('*').single()
      : await c.db.from('fiscal_documentos').update(linha).eq('id', id).select('*').single()
    await evento(c, 'validacao', { documentoId: id, sucesso: false, mensagem, extra: { pendencias: resultado.pendencias } })
    return { documento: data, pendencias: resultado.pendencias }
  }

  // Reserva o documento (só um envio por vez para a mesma venda)
  const reserva = { ...base, status: 'processando', identificador, tentativas: tentativa, ultima_tentativa_em: new Date().toISOString(), emitida_em: new Date().toISOString() }
  if (novoDoc) {
    const { data, error } = await c.db.from('fiscal_documentos').insert({ id, ...reserva, criado_por: c.userId }).select('*').single()
    if (error) {
      // corrida: outra tela criou a nota desta venda agora
      const { data: atual } = await c.db.from('fiscal_documentos').select('*')
        .eq('origem_tipo', origem.tipo).eq('origem_id', origem.id).eq('ambiente', ambiente).maybeSingle()
      return { documento: atual, em_andamento: true }
    }
    doc = data
  } else {
    const { data } = await c.db.from('fiscal_documentos').update(reserva).eq('id', id)
      .in('status', ['pendente', 'rejeitada', 'erro_comunicacao', 'processando']).select('*').maybeSingle()
    if (!data) return { documento: doc, em_andamento: true }
    doc = data
  }

  let retorno: RetornoNormalizado
  try {
    retorno = normalizarRetornoEmissao(await brasilNfe.emitir(cred, resultado.payload!))
    await comunicou(c, retorno.mensagem || 'Emissão enviada')
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha de comunicação'
    retorno = {
      status: err instanceof ErroComunicacao && !err.transitorio ? 'rejeitada' : 'erro_comunicacao',
      mensagem: msg, codigoSefaz: null, chave: null, protocolo: null, numero: null, serie: null,
      xmlBase64: null, pdfBase64: null, transitorio: true,
    }
    await comunicou(c, msg)
  }
  const atualizado = await aplicarRetorno(c, doc, retorno, ambiente)
  await evento(c, `emissao_${retorno.status}`, {
    documentoId: id,
    sucesso: retorno.status === 'autorizada',
    codigo: retorno.codigoSefaz != null ? String(retorno.codigoSefaz) : null,
    mensagem: retorno.mensagem,
    extra: { tentativa, identificador },
  })
  return { documento: atualizado }
}

async function documento(c: Contexto, id: string) {
  if (!UUID.test(String(id))) throw new ErroUsuario('Documento inválido.')
  const { data } = await c.db.from('fiscal_documentos').select('*').eq('id', id).eq('estabelecimento_id', c.estabelecimentoId).maybeSingle()
  if (!data) throw new ErroUsuario('Documento não encontrado.', 404)
  return data
}

async function consultar(c: Contexto, body: any) {
  exigir(podeOperar(c))
  const doc = await documento(c, body.documento_id)
  const cred = await credenciais(c)
  const r = normalizarRetornoConsulta(await brasilNfe.consultarPorIdentificador(cred, doc.identificador, doc.ambiente))
  await comunicou(c, r.mensagem || 'Consulta realizada')
  await evento(c, 'consulta', { documentoId: doc.id, sucesso: r.encontrada, codigo: r.codigoSefaz != null ? String(r.codigoSefaz) : null, mensagem: r.mensagem })
  if (!r.encontrada) return { documento: doc, encontrada: false, mensagem: 'A Brasil NFe não tem esta nota. Ela pode ser reenviada.' }
  if (doc.status === 'cancelada') return { documento: doc, encontrada: true }
  return { documento: await aplicarRetorno(c, doc, r, doc.ambiente), encontrada: true }
}

async function cancelar(c: Contexto, body: any) {
  exigir(ehAdmin(c), 'Só administradores podem cancelar NFC-e.')
  const doc = await documento(c, body.documento_id)
  const justificativa = String(body.justificativa ?? '').trim()
  if (justificativa.length < 15 || justificativa.length > 1000) throw new ErroUsuario('A justificativa precisa ter de 15 a 1000 caracteres.')
  if (doc.status !== 'autorizada' || !doc.chave) throw new ErroUsuario('Só notas autorizadas podem ser canceladas.')
  if (!podeCancelar(doc.autorizada_em)) throw new ErroUsuario('O prazo de cancelamento da NFC-e (30 minutos após a autorização) já passou.')
  const cred = await credenciais(c)
  const r = await brasilNfe.cancelar(cred, { chave: doc.chave, justificativa, ambiente: doc.ambiente })
  const codigo = Number(r?.CodStatusRespostaSefaz)
  const ok = Number(r?.Status) === 1 && [135, 155].includes(codigo)
  const mensagem = String(r?.DsMotivo ?? r?.Error ?? (r?.erros ?? []).map((e: any) => e.descricao).join('; ') ?? '')
  await comunicou(c, mensagem || 'Cancelamento enviado')
  await evento(c, ok ? 'cancelamento' : 'cancelamento_recusado', { documentoId: doc.id, sucesso: ok, codigo: Number.isFinite(codigo) ? String(codigo) : null, mensagem, extra: { justificativa } })
  if (!ok) throw new ErroUsuario(`Cancelamento não autorizado: ${mensagem || 'resposta sem detalhes'}`)
  const xmlPath = r.Base64Xml ? await guardarArquivo(c, `${c.estabelecimentoId}/${doc.ambiente}/${doc.chave}-cancelamento.xml`, r.Base64Xml, 'application/xml') : null
  const { data } = await c.db.from('fiscal_documentos').update({
    status: 'cancelada', cancelada_em: new Date().toISOString(), cancelamento_protocolo: r.NuProtocolo ?? null,
    cancelamento_justificativa: justificativa, cancelamento_xml_path: xmlPath, atualizado_em: new Date().toISOString(),
  }).eq('id', doc.id).select('*').single()
  return { documento: data }
}

async function arquivo(c: Contexto, body: any) {
  exigir(podeOperar(c))
  const doc = await documento(c, body.documento_id)
  const tipo = body.tipo as 'xml' | 'pdf' | 'cancelamento'
  if (!['xml', 'pdf', 'cancelamento'].includes(tipo)) throw new ErroUsuario('Tipo de arquivo inválido.')
  if (tipo === 'xml' || tipo === 'cancelamento') exigir(ehAdmin(c) || c.perfil === 'operador', 'Sem permissão para baixar XML.')
  let caminho: string | null = tipo === 'xml' ? doc.xml_path : tipo === 'pdf' ? doc.pdf_path : doc.cancelamento_xml_path
  if (!caminho && tipo !== 'cancelamento' && doc.chave && ['autorizada', 'cancelada'].includes(doc.status)) {
    const b64 = await brasilNfe.obterArquivo(await credenciais(c), doc.chave, tipo)
    if (b64) {
      caminho = await guardarArquivo(c, `${c.estabelecimentoId}/${doc.ambiente}/${doc.chave}.${tipo}`, b64, tipo === 'xml' ? 'application/xml' : 'application/pdf')
      if (caminho) await c.db.from('fiscal_documentos').update(tipo === 'xml' ? { xml_path: caminho } : { pdf_path: caminho }).eq('id', doc.id)
    }
  }
  if (!caminho) throw new ErroUsuario('Arquivo ainda não disponível para esta nota.', 404)
  const { data, error } = await c.db.storage.from('fiscal').createSignedUrl(caminho, 120, { download: body.baixar ? `${doc.chave ?? doc.id}.${tipo === 'pdf' ? 'pdf' : 'xml'}` : undefined })
  if (error || !data) throw new ErroUsuario('Não foi possível gerar o link do arquivo.')
  if (body.reimpressao) await evento(c, 'reimpressao', { documentoId: doc.id, sucesso: true })
  return { url: data.signedUrl }
}

async function processarPendentes(c: Contexto) {
  exigir(podeOperar(c))
  if (!(await contratado(c))) return { processados: 0 }
  const { data } = await c.db.from('fiscal_documentos').select('*')
    .eq('estabelecimento_id', c.estabelecimentoId).eq('status', 'erro_comunicacao')
    .lte('proxima_tentativa_em', new Date().toISOString()).order('proxima_tentativa_em').limit(5)
  let processados = 0
  for (const doc of data ?? []) {
    try {
      await emitir(c, {}, doc)
      processados++
    } catch (err) {
      console.error('fiscal: reprocessamento automático falhou', doc.id, err instanceof Error ? err.message : err)
    }
  }
  return { processados }
}

// ------------------------------------------------------------------ configuração
const txt = (v: unknown, max: number) => {
  const s = String(v ?? '').trim()
  return s ? s.slice(0, max) : null
}
const PERFIL_CAMPOS = ['ncm', 'cest', 'cfop', 'origem', 'gtin', 'unidade_comercial', 'unidade_tributavel', 'fator_conversao', 'cst_icms', 'aliquota_icms', 'cst_pis', 'aliquota_pis', 'cst_cofins', 'aliquota_cofins', 'codigo_beneficio', 'codigo_tributacao', 'ibscbs_classificacao', 'informacao_adicional']
function limparPerfil(p: any): Record<string, unknown> | null {
  if (!p || typeof p !== 'object') return null
  const out: Record<string, unknown> = {}
  for (const k of PERFIL_CAMPOS) if (p[k] !== undefined && p[k] !== '' && p[k] !== null) out[k] = p[k]
  return Object.keys(out).length ? out : null
}

async function salvarConfig(c: Contexto, body: any) {
  exigir(ehAdmin(c), 'Só administradores alteram as configurações fiscais.')
  if (!c.plataforma && !(await contratado(c))) throw new ErroUsuario('O Módulo Fiscal não está ativo para este estabelecimento.', 403)
  const d = body.dados ?? {}
  const atual = await config(c)
  const cnpj = soDigitos(d.cnpj)
  if (cnpj && (cnpj.length !== 14 || !documentoValido(cnpj))) throw new ErroUsuario('CNPJ inválido.')
  const crt = d.crt != null && d.crt !== '' ? Number(d.crt) : null
  if (crt !== null && ![1, 2, 3, 4].includes(crt)) throw new ErroUsuario('Regime tributário inválido.')
  const ibge = soDigitos(d.codigo_ibge)
  if (ibge && ibge.length !== 7) throw new ErroUsuario('Código IBGE do município deve ter 7 dígitos.')
  const ambiente = Number(d.ambiente) === 1 ? 1 : 2
  if (ambiente === 1 && !atual?.producao_liberada) throw new ErroUsuario('A produção ainda não foi liberada pela OonSystems. Conclua os testes em homologação.')

  const linha = {
    estabelecimento_id: c.estabelecimentoId,
    tenant_id: c.tenantId,
    razao_social: txt(d.razao_social, 120), nome_fantasia: txt(d.nome_fantasia, 120), cnpj: cnpj || null,
    inscricao_estadual: txt(soDigitos(d.inscricao_estadual) || (String(d.inscricao_estadual ?? '').trim().toUpperCase() === 'ISENTO' ? 'ISENTO' : ''), 20),
    inscricao_municipal: txt(d.inscricao_municipal, 20), crt, cnae: txt(soDigitos(d.cnae), 7),
    telefone: txt(soDigitos(d.telefone), 20), email: txt(d.email, 120), cep: txt(soDigitos(d.cep), 8),
    logradouro: txt(d.logradouro, 120), numero: txt(d.numero, 20), complemento: txt(d.complemento, 60),
    bairro: txt(d.bairro, 60), municipio: txt(d.municipio, 60), codigo_ibge: ibge || null,
    uf: txt(String(d.uf ?? '').toUpperCase(), 2), ambiente,
    serie: txt(soDigitos(d.serie), 3),
    csc_id_homologacao: txt(d.csc_id_homologacao, 10), csc_id_producao: txt(d.csc_id_producao, 10),
    perfil_pizza: limparPerfil(d.perfil_pizza), perfil_combo: limparPerfil(d.perfil_combo),
    emissao_automatica: d.emissao_automatica !== false, imprimir_automatico: d.imprimir_automatico !== false,
    pedir_cpf: d.pedir_cpf !== false, impressora: txt(d.impressora, 200),
    largura_papel: Number(d.largura_papel) === 58 ? 58 : 80, enviar_email: d.enviar_email === true,
    atualizado_em: new Date().toISOString(), atualizado_por: c.userId,
  }

  // Segredos: só mudam quando informados (campos de escrita)
  const segredos: Record<string, unknown> = {}
  if (txt(body.segredos?.token_empresa, 500)) segredos.token_empresa = String(body.segredos.token_empresa).trim()
  if (txt(body.segredos?.csc_homologacao, 100)) segredos.csc_homologacao = String(body.segredos.csc_homologacao).trim()
  if (txt(body.segredos?.csc_producao, 100)) segredos.csc_producao = String(body.segredos.csc_producao).trim()

  const { data: segAtual } = await c.db.from('fiscal_segredos').select('*').eq('estabelecimento_id', c.estabelecimentoId).maybeSingle()
  const seg = { ...(segAtual ?? {}), ...segredos }

  // Cadastro/atualização da empresa na Brasil NFe (precisa do UserToken da OonSystems)
  let avisoIntegracao: string | null = null
  const userToken = Deno.env.get('BRASILNFE_USER_TOKEN')
  const completo = linha.cnpj && linha.razao_social && linha.crt && linha.uf && linha.codigo_ibge && linha.logradouro && linha.municipio
  if (userToken && completo) {
    const dadosEmpresa = {
      CNPJ: linha.cnpj!, RzSocial: linha.razao_social!, NmFantasia: linha.nome_fantasia, IE: linha.inscricao_estadual,
      IM: linha.inscricao_municipal, CRT: linha.crt!, CNAE: linha.cnae, CodigoInterno: c.estabelecimentoId,
      Endereco: { Cep: linha.cep, Logradouro: linha.logradouro, Numero: linha.numero || 'S/N', Complemento: linha.complemento, Bairro: linha.bairro, CodMunicipio: linha.codigo_ibge, Municipio: linha.municipio, Uf: linha.uf },
      Contato: { Telefone: linha.telefone, Email: linha.email },
      Configuracao: { NFCe: { IdCSCProducao: linha.csc_id_producao, CSCProducao: seg.csc_producao ?? null, IdCSCHomologacao: linha.csc_id_homologacao, CSCHomologacao: seg.csc_homologacao ?? null } },
    }
    try {
      const r = seg.token_empresa
        ? await brasilNfe.editarEmpresa({ token: String(seg.token_empresa), userToken }, dadosEmpresa)
        : await brasilNfe.adicionarEmpresa(userToken, dadosEmpresa)
      const tokenNovo = r?.token ?? r?.Token
      if (!seg.token_empresa && tokenNovo) seg.token_empresa = String(tokenNovo)
      const erros = (r?.erros ?? []).map((e: any) => e.descricao).filter(Boolean)
      if (erros.length || Number(r?.status) === 2) avisoIntegracao = `Brasil NFe: ${erros.join('; ') || 'cadastro não confirmado'}`
    } catch (err) {
      avisoIntegracao = err instanceof Error ? err.message : 'Falha ao falar com a Brasil NFe'
    }
  }

  if (Object.keys(segredos).length || seg.token_empresa !== segAtual?.token_empresa) {
    await c.db.from('fiscal_segredos').upsert({
      estabelecimento_id: c.estabelecimentoId,
      token_empresa: seg.token_empresa ?? null, csc_homologacao: seg.csc_homologacao ?? null, csc_producao: seg.csc_producao ?? null,
      atualizado_em: new Date().toISOString(),
    })
  }

  const { data, error } = await c.db.from('fiscal_config').upsert({
    ...linha,
    tem_token: !!seg.token_empresa,
    tem_csc_homologacao: !!seg.csc_homologacao,
    tem_csc_producao: !!seg.csc_producao,
    integracao_status: avisoIntegracao ? 'erro' : seg.token_empresa ? 'configurada' : 'nao_configurada',
    ...(avisoIntegracao ? { ultima_mensagem: avisoIntegracao.slice(0, 500) } : {}),
  }).select('*').single()
  if (error) throw new ErroUsuario(`Não foi possível salvar: ${error.message}`)
  await evento(c, 'configuracao_alterada', { sucesso: !avisoIntegracao, mensagem: avisoIntegracao ?? 'Configurações fiscais salvas', extra: { campos_segredo: Object.keys(segredos) } })
  return { config: data, aviso: avisoIntegracao }
}

async function testarConexao(c: Contexto) {
  exigir(ehAdmin(c))
  const cfg = await config(c)
  const cred = await credenciais(c)
  let ok = false
  let mensagem = ''
  try {
    // Consulta de uma nota que não existe: só valida token e comunicação
    const r = await brasilNfe.consultarPorIdentificador(cred, `teste-conexao-${c.estabelecimentoId}`, ambienteDe(cfg))
    const erros = (r?.erros ?? []).map((e: any) => `${e.codigo}: ${e.descricao}`)
    const tokenRuim = (r?.erros ?? []).some((e: any) => ['BR0000', 'BR0001', 'BR0002', 'BR0009'].includes(e.codigo))
    ok = !tokenRuim
    mensagem = ok ? 'Conexão com a Brasil NFe funcionando.' : erros.join('; ')
  } catch (err) {
    mensagem = err instanceof Error ? err.message : 'Falha de comunicação'
  }
  await c.db.from('fiscal_config').update({
    ultima_comunicacao: new Date().toISOString(), ultima_mensagem: mensagem.slice(0, 500),
    integracao_status: ok ? 'configurada' : 'erro',
  }).eq('estabelecimento_id', c.estabelecimentoId)
  await evento(c, 'teste_conexao', { sucesso: ok, mensagem })
  return { ok, mensagem }
}

async function certificado(c: Contexto, body: any) {
  exigir(ehAdmin(c), 'Só administradores alteram o certificado.')
  const base64 = String(body.base64 ?? '').replace(/^data:[^,]+,/, '')
  const senha = String(body.senha ?? '')
  if (base64.length < 100 || base64.length > 200_000) throw new ErroUsuario('Arquivo de certificado inválido (use o A1 .pfx ou .p12).')
  if (!senha) throw new ErroUsuario('Informe a senha do certificado.')
  const cred = await credenciais(c)
  if (!cred.userToken) throw new ErroUsuario('O envio de certificado precisa da conta da OonSystems na Brasil NFe (BRASILNFE_USER_TOKEN). Fale com o suporte.')
  const v = await brasilNfe.verificarCertificado(cred, base64, senha)
  const errosV = (v?.erros ?? []).map((e: any) => e.descricao).filter(Boolean)
  if (errosV.length) throw new ErroUsuario(`Certificado recusado: ${errosV.join('; ')}`)
  if (v?.Expirado === true) throw new ErroUsuario('Este certificado está vencido.')
  const r = await brasilNfe.alterarCertificado(cred, base64, senha)
  const erros = (r?.erros ?? []).map((e: any) => e.descricao).filter(Boolean)
  if (erros.length || Number(r?.status) === 2) throw new ErroUsuario(`A Brasil NFe não aceitou o certificado: ${erros.join('; ') || 'sem detalhes'}`)
  const validade = v?.DtExpiracao ? String(v.DtExpiracao).slice(0, 10) : null
  await c.db.from('fiscal_config').update({
    certificado_validade: validade, certificado_titular: txt(v?.Titular ?? v?.NomeTitular ?? null, 200),
    certificado_atualizado_em: new Date().toISOString(),
  }).eq('estabelecimento_id', c.estabelecimentoId)
  await evento(c, 'certificado_alterado', { sucesso: true, mensagem: validade ? `Válido até ${validade}` : 'Certificado enviado' })
  return { validade }
}

async function liberarProducao(c: Contexto, body: any) {
  exigir(c.plataforma, 'Só a OonSystems libera a produção.')
  const cfg = await config(c)
  const liberar = body.liberar !== false
  if (liberar) {
    const faltas: string[] = []
    if (!cfg?.tem_token) faltas.push('token da empresa')
    if (!cfg?.tem_csc_producao || !cfg?.csc_id_producao) faltas.push('CSC de produção')
    if (!cfg?.certificado_validade || new Date(cfg.certificado_validade) < new Date()) faltas.push('certificado válido')
    const { count } = await c.db.from('fiscal_documentos').select('id', { count: 'exact', head: true })
      .eq('estabelecimento_id', c.estabelecimentoId).eq('ambiente', 2).eq('status', 'autorizada')
    if (!count) faltas.push('ao menos uma NFC-e autorizada em homologação')
    if (faltas.length) throw new ErroUsuario(`Falta para liberar a produção: ${faltas.join(', ')}.`)
  }
  await c.db.from('fiscal_config').update({
    producao_liberada: liberar, producao_liberada_em: liberar ? new Date().toISOString() : null,
    producao_liberada_por: liberar ? c.userId : null, ...(liberar ? {} : { ambiente: 2 }),
  }).eq('estabelecimento_id', c.estabelecimentoId)
  await evento(c, liberar ? 'producao_liberada' : 'producao_bloqueada', { sucesso: true })
  return { ok: true }
}

// ------------------------------------------------------------------ exportação
async function exportar(c: Contexto, body: any) {
  exigir(ehAdmin(c), 'Só administradores exportam os documentos.')
  const inicio = new Date(String(body.inicio))
  const fim = new Date(String(body.fim))
  if (isNaN(+inicio) || isNaN(+fim) || fim <= inicio) throw new ErroUsuario('Período inválido.')
  if (fim.getTime() - inicio.getTime() > 370 * 86_400_000) throw new ErroUsuario('Exporte no máximo um ano por vez.')
  const ambiente = Number(body.ambiente) === 1 ? 1 : 2
  let q = c.db.from('fiscal_documentos').select('*').eq('estabelecimento_id', c.estabelecimentoId).eq('ambiente', ambiente)
    .gte('criado_em', inicio.toISOString()).lt('criado_em', fim.toISOString()).order('criado_em')
  const status = Array.isArray(body.status) ? body.status.filter((s: unknown) => typeof s === 'string') : []
  if (status.length) q = q.in('status', status)
  const { data: docs } = await q.limit(5000)
  const arquivos: Record<string, Uint8Array> = {}
  const linhasCsv = ['numero;serie;chave;status;ambiente;emissao;autorizacao;cancelamento;valor;consumidor;origem;protocolo']
  let autorizado = 0
  let cancelado = 0
  for (const d of docs ?? []) {
    if (d.status === 'autorizada') autorizado += Number(d.valor_total)
    if (d.status === 'cancelada') cancelado += Number(d.valor_total)
    linhasCsv.push([d.numero ?? '', d.serie ?? '', d.chave ?? '', d.status, d.ambiente === 1 ? 'producao' : 'homologacao',
      d.emitida_em ?? '', d.autorizada_em ?? '', d.cancelada_em ?? '', Number(d.valor_total).toFixed(2).replace('.', ','),
      d.consumidor_documento ?? '', d.origem_numero ?? '', d.protocolo ?? ''].join(';'))
    for (const [caminho, nome] of [[d.xml_path, `autorizadas/${d.chave}.xml`], [d.cancelamento_xml_path, `cancelamentos/${d.chave}-cancelamento.xml`]] as const) {
      if (!caminho) continue
      const { data: blob } = await c.db.storage.from('fiscal').download(caminho)
      if (blob) arquivos[nome] = new Uint8Array(await blob.arrayBuffer())
    }
  }
  arquivos['documentos.csv'] = strToU8('﻿' + linhasCsv.join('\r\n'))
  arquivos['resumo.txt'] = strToU8([
    `Período: ${inicio.toISOString().slice(0, 10)} a ${new Date(fim.getTime() - 1).toISOString().slice(0, 10)}`,
    `Ambiente: ${ambiente === 1 ? 'Produção' : 'Homologação (sem valor fiscal)'}`,
    `Documentos: ${docs?.length ?? 0}`,
    `Valor autorizado: R$ ${autorizado.toFixed(2).replace('.', ',')}`,
    `Valor cancelado: R$ ${cancelado.toFixed(2).replace('.', ',')}`,
  ].join('\r\n'))
  const zip = zipSync(arquivos)
  const caminho = `${c.estabelecimentoId}/exportacoes/${crypto.randomUUID()}.zip`
  const { error } = await c.db.storage.from('fiscal').upload(caminho, zip, { contentType: 'application/zip' })
  if (error) throw new ErroUsuario('Não foi possível gerar o arquivo de exportação.')
  const { data } = await c.db.storage.from('fiscal').createSignedUrl(caminho, 300, { download: `nfce-${ambiente === 1 ? 'producao' : 'homologacao'}-${inicio.toISOString().slice(0, 10)}.zip` })
  await evento(c, 'exportacao', { sucesso: true, mensagem: `${docs?.length ?? 0} documentos` })
  return { url: data?.signedUrl, documentos: docs?.length ?? 0 }
}

// ------------------------------------------------------------------ entrada
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  try {
    const body = await req.json().catch(() => ({}))
    const c = await contexto(req, db, String(body.estabelecimento_id ?? ''))
    switch (body.acao) {
      case 'emitir': return json(await emitir(c, body))
      case 'reprocessar': return json(await emitir(c, body, await documento(c, body.documento_id)))
      case 'consultar': return json(await consultar(c, body))
      case 'cancelar': return json(await cancelar(c, body))
      case 'arquivo': return json(await arquivo(c, body))
      case 'processar_pendentes': return json(await processarPendentes(c))
      case 'salvar_config': return json(await salvarConfig(c, body))
      case 'testar_conexao': return json(await testarConexao(c))
      case 'certificado': return json(await certificado(c, body))
      case 'liberar_producao': return json(await liberarProducao(c, body))
      case 'exportar': return json(await exportar(c, body))
      default: return json({ error: 'Ação inválida' }, 400)
    }
  } catch (err) {
    if (err instanceof ErroUsuario) return json({ error: err.message }, err.status)
    if (err instanceof ErroComunicacao) return json({ error: err.message, comunicacao: true }, 502)
    console.error('fiscal: erro inesperado', err instanceof Error ? err.message : err)
    return json({ error: 'Erro inesperado no módulo fiscal. Tente novamente.' }, 500)
  }
})
