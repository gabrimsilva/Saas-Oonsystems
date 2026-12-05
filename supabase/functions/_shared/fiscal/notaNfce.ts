// Montagem da NFC-e (modelo 65) para a Brasil NFe — funções puras, sem I/O.
//
// Usado pela Edge Function "fiscal" (Deno) e testado no Vitest
// (src/features/fiscal/__tests__/notaNfce.test.ts). Não importa nada: precisa
// rodar igual nos dois lugares.
//
// Os nomes dos campos do JSON seguem a referência da API
// (https://www.brasilnfe.com.br/api/nf-e-e-nfc-e — EnviarNotaFiscal).

export type Crt = 1 | 2 | 3 | 4
export type Ambiente = 1 | 2

/** Informações fiscais de um produto (ou o perfil padrão de pizza/combo). */
export interface PerfilFiscal {
  ncm?: string | null
  cest?: string | null
  cfop?: string | null
  origem?: number | null
  gtin?: string | null
  unidade_comercial?: string | null
  unidade_tributavel?: string | null
  fator_conversao?: number | null
  cst_icms?: string | null
  aliquota_icms?: number | null
  cst_pis?: string | null
  aliquota_pis?: number | null
  cst_cofins?: string | null
  aliquota_cofins?: number | null
  codigo_beneficio?: string | null
  codigo_tributacao?: string | null
  ibscbs_classificacao?: string | null
  informacao_adicional?: string | null
}

export type TipoItem = 'produto' | 'pizza' | 'combo'

/** Item comercial já com o valor final cobrado (o que o cliente pagou pela linha). */
export interface ItemComercial {
  produtoId: string | null
  nome: string
  quantidade: number
  valorTotal: number
  tipo: TipoItem
}

export interface PagamentoComercial {
  /** Forma interna (CASH, PIX, DEBIT, CREDIT, A_PRAZO, VA, VR, ...) */
  forma: string
  valor: number
  /** Valor entregue pelo cliente (dinheiro), quando houver troco */
  valorRecebido?: number | null
  /** PIX gerado pelo sistema (Mercado Pago) = dinâmico; manual = estático */
  pixDinamico?: boolean
}

export interface Destinatario {
  documento?: string | null
  nome?: string | null
  email?: string | null
  endereco?: {
    cep?: string | null
    logradouro?: string | null
    numero?: string | null
    complemento?: string | null
    bairro?: string | null
    municipio?: string | null
    uf?: string | null
  } | null
}

export interface EntradaNota {
  crt: Crt
  ambiente: Ambiente
  identificador: string
  itens: ItemComercial[]
  pagamentos: PagamentoComercial[]
  /** Valor final da operação (itens − descontos + acréscimos/taxa de entrega) */
  valorTotal: number
  /** Venda com entrega em domicílio (indPres 4) */
  entrega: boolean
  destinatario?: Destinatario | null
  /** Perfil fiscal por produto */
  fiscalDosProdutos: Record<string, PerfilFiscal | undefined>
  perfilPizza?: PerfilFiscal | null
  perfilCombo?: PerfilFiscal | null
  observacao?: string | null
  /** Pede à Brasil NFe para enviar a nota ao e-mail do consumidor */
  enviarEmail?: boolean
}

export interface ItemFiscal {
  item: ItemComercial
  perfil: PerfilFiscal
  quantidade: number
  valorBruto: number
  desconto: number
  outras: number
}

export interface ResultadoNota {
  ok: boolean
  pendencias: string[]
  payload?: Record<string, unknown>
  itens?: ItemFiscal[]
}

/** CFOPs aceitos na NFC-e (rejeições 725 e 386 para os demais). */
export const CFOPS_NFCE = ['5101', '5102', '5103', '5104', '5115', '5405', '5656', '5667', '5933', '6108', '6109', '6110']

/**
 * CSOSN (Simples Nacional, CRT 1 e 4) e CST do ICMS (regime normal) que o
 * sistema monta sozinho. Os demais (crédito do Simples, redução de base, ST
 * própria) exigem campos extras: use a "regra de tributação" da Brasil NFe.
 */
export const CSOSN_VALIDOS = ['102', '103', '300', '400', '500', '900']
export const CST_ICMS_VALIDOS = ['00', '40', '41', '60']

const centavos = (v: number) => Math.round((Number(v) || 0) * 100)
const reais = (c: number) => Math.round(c) / 100
const soDigitos = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '')
const texto = (v: string | null | undefined) => (v ?? '').trim()

export const usaCsosn = (crt: Crt) => crt === 1 || crt === 4

/** Código do meio de pagamento da NFC-e (tPag) para a forma usada na venda. */
export function codigoFormaPagamento(forma: string, pixDinamico = false): string {
  const f = (forma || '').trim().toUpperCase().replace(/[\s-]/g, '_')
  switch (f) {
    case 'CASH':
    case 'DINHEIRO':
      return '01'
    case 'CREDIT':
    case 'CARTAOCREDITO':
    case 'CARTAO_CREDITO':
    case 'CREDITO':
      return '03'
    case 'DEBIT':
    case 'CARTAODEBITO':
    case 'CARTAO_DEBITO':
    case 'DEBITO':
      return '04'
    case 'A_PRAZO':
    case 'APRAZO':
    case 'FIADO':
      return '05'
    case 'VA':
    case 'VALE_ALIMENTACAO':
      return '10'
    case 'VR':
    case 'VALE_REFEICAO':
      return '11'
    case 'PIX':
      return pixDinamico ? '17' : '20'
    default:
      return '99'
  }
}

const ehCartao = (codigo: string) => codigo === '03' || codigo === '04'

/** Itens comerciais a partir do JSON de itens de sales / historico_comandas. */
export function itensDaOrigem(itens: unknown): ItemComercial[] {
  if (!Array.isArray(itens)) return []
  return itens
    .map((bruto) => {
      const i = (bruto ?? {}) as Record<string, any>
      const produto = (i.produto ?? {}) as Record<string, any>
      const quantidade = Number(i.quantidade) || 0
      const unitario = Number(i.precoUnitario ?? produto.preco ?? 0) || 0
      const total = i.precoTotal != null ? Number(i.precoTotal) : unitario * quantidade
      const tipo: TipoItem = i.pizza ? 'pizza' : i.combo ? 'combo' : 'produto'
      let nome = texto(produto.nome) || 'Item'
      if (i.pizza?.tamanho_nome && !nome.toLowerCase().includes(String(i.pizza.tamanho_nome).toLowerCase())) {
        nome = `${nome} ${i.pizza.tamanho_nome}`
      }
      return {
        produtoId: typeof produto.id === 'string' ? produto.id : null,
        nome: nome.slice(0, 120),
        quantidade,
        valorTotal: Number.isFinite(total) ? total : 0,
        tipo,
      }
    })
    .filter((i) => i.quantidade > 0 && i.valorTotal > 0)
}

/** Pagamentos a partir das colunas de sales / historico_comandas. */
export function pagamentosDaOrigem(origem: {
  payment_method?: string | null
  forma_pagamento?: string | null
  total: number
  forma_pagamento_dividido?: boolean | null
  pagamento_1_tipo?: string | null
  pagamento_1_valor?: number | null
  pagamento_2_tipo?: string | null
  pagamento_2_valor?: number | null
  needs_change?: boolean | null
  change_amount?: number | null
  pixDinamico?: boolean
}): PagamentoComercial[] {
  if (origem.forma_pagamento_dividido && origem.pagamento_1_tipo && origem.pagamento_2_tipo) {
    return [
      { forma: origem.pagamento_1_tipo, valor: Number(origem.pagamento_1_valor) || 0 },
      { forma: origem.pagamento_2_tipo, valor: Number(origem.pagamento_2_valor) || 0 },
    ]
  }
  const forma = origem.payment_method || origem.forma_pagamento || 'CASH'
  const recebido = origem.needs_change && Number(origem.change_amount) > origem.total ? Number(origem.change_amount) : null
  return [{ forma, valor: origem.total, valorRecebido: recebido, pixDinamico: origem.pixDinamico }]
}

/**
 * Distribui a diferença entre o total da operação e a soma dos itens:
 * negativa vira desconto, positiva vira "outras despesas" (ex.: taxa de entrega).
 * Rateio proporcional em centavos; a sobra vai para o maior item.
 */
export function ratearDiferenca(valores: number[], totalOperacao: number): { desconto: number[]; outras: number[] } {
  const cents = valores.map(centavos)
  const soma = cents.reduce((a, b) => a + b, 0)
  const diferenca = centavos(totalOperacao) - soma
  const zero = cents.map(() => 0)
  if (diferenca === 0 || soma === 0) return { desconto: zero.map(reais), outras: zero.map(reais) }
  const alvo = Math.abs(diferenca)
  const partes = cents.map((c) => Math.floor((c * alvo) / soma))
  let resto = alvo - partes.reduce((a, b) => a + b, 0)
  const ordem = cents.map((c, i) => [c, i] as const).sort((a, b) => b[0] - a[0])
  for (let k = 0; resto > 0; k = (k + 1) % ordem.length, resto--) partes[ordem[k][1]]++
  // desconto nunca maior que o próprio item
  if (diferenca < 0) {
    for (let i = 0; i < partes.length; i++) {
      if (partes[i] > cents[i]) throw new Error('Desconto maior que o valor dos itens')
    }
  }
  return diferenca < 0
    ? { desconto: partes.map(reais), outras: zero.map(reais) }
    : { desconto: zero.map(reais), outras: partes.map(reais) }
}

function perfilDoItem(item: ItemComercial, e: EntradaNota): PerfilFiscal | null {
  if (item.produtoId && e.fiscalDosProdutos[item.produtoId]) return e.fiscalDosProdutos[item.produtoId]!
  if (item.tipo === 'pizza' && e.perfilPizza) return e.perfilPizza
  if (item.tipo === 'combo' && e.perfilCombo) return e.perfilCombo
  return null
}

/** Pendências de cadastro de um perfil fiscal (sem chutar classificação nem alíquota). */
export function pendenciasDoPerfil(p: PerfilFiscal | null | undefined, crt: Crt): string[] {
  const faltas: string[] = []
  if (!p) return ['sem informações fiscais']
  if (p.codigo_tributacao) {
    if (!/^[0-9]{8}$/.test(p.ncm ?? '')) faltas.push('NCM')
    return faltas
  }
  if (!/^[0-9]{8}$/.test(p.ncm ?? '')) faltas.push('NCM')
  if (!p.cfop) faltas.push('CFOP')
  else if (!CFOPS_NFCE.includes(p.cfop)) faltas.push(`CFOP ${p.cfop} não é aceito na NFC-e`)
  if (p.origem == null) faltas.push('origem da mercadoria')
  const cst = p.cst_icms ?? ''
  if (!cst) faltas.push(usaCsosn(crt) ? 'CSOSN' : 'CST do ICMS')
  else if (usaCsosn(crt) && !CSOSN_VALIDOS.includes(cst)) faltas.push(`CSOSN ${cst} precisa de regra de tributação da Brasil NFe`)
  else if (!usaCsosn(crt) && !CST_ICMS_VALIDOS.includes(cst)) faltas.push(`CST ${cst} precisa de regra de tributação da Brasil NFe`)
  else if (!usaCsosn(crt) && cst === '00' && !(Number(p.aliquota_icms) > 0)) faltas.push('alíquota do ICMS')
  if (!p.cst_pis) faltas.push('CST do PIS')
  if (!p.cst_cofins) faltas.push('CST da COFINS')
  if (p.cfop === '5405' && !p.cest) faltas.push('CEST (produto com substituição tributária)')
  return faltas
}

const arred = (v: number, casas = 2) => Number(v.toFixed(casas))

function impostoDoItem(p: PerfilFiscal, crt: Crt, base: number): Record<string, unknown> {
  const icms: Record<string, unknown> = { CodSituacaoTributaria: p.cst_icms }
  if (!usaCsosn(crt) && p.cst_icms === '00') {
    const aliquota = Number(p.aliquota_icms) || 0
    icms.BaseCalculo = arred(base)
    icms.AliquotaICMS = aliquota
    icms.ValorIcms = arred((base * aliquota) / 100)
  }
  const imposto: Record<string, unknown> = { ICMS: icms }
  imposto.PIS = { CodSituacaoTributaria: p.cst_pis, Aliquota: Number(p.aliquota_pis) || 0, BaseCalculo: Number(p.aliquota_pis) > 0 ? arred(base) : 0 }
  imposto.COFINS = { CodSituacaoTributaria: p.cst_cofins, Aliquota: Number(p.aliquota_cofins) || 0, BaseCalculo: Number(p.aliquota_cofins) > 0 ? arred(base) : 0 }
  if (p.ibscbs_classificacao) {
    imposto.IBSCBS = { CodClassificacaoTributaria: p.ibscbs_classificacao }
  }
  return imposto
}

/** CPF (11) ou CNPJ (14) com dígitos verificadores válidos. */
export function documentoValido(doc: string): boolean {
  const d = soDigitos(doc)
  if (d.length === 11) {
    if (/^(\d)\1{10}$/.test(d)) return false
    const dv = (n: number) => {
      let s = 0
      for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i)
      const r = (s * 10) % 11
      return r === 10 ? 0 : r
    }
    return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
  }
  if (d.length === 14) {
    if (/^(\d)\1{13}$/.test(d)) return false
    const dv = (n: number) => {
      const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      const s = pesos.reduce((acc, p, i) => acc + Number(d[i]) * p, 0)
      const r = s % 11
      return r < 2 ? 0 : 11 - r
    }
    return dv(12) === Number(d[12]) && dv(13) === Number(d[13])
  }
  return false
}

/**
 * Monta o corpo do EnviarNotaFiscal. Não envia nada: devolve as pendências
 * quando faltam dados (o operador corrige e reprocessa).
 */
export function montarNotaNfce(e: EntradaNota): ResultadoNota {
  const pendencias: string[] = []
  if (e.itens.length === 0) pendencias.push('A venda não tem itens com valor.')
  if (!(e.valorTotal > 0)) pendencias.push('O valor da venda precisa ser maior que zero.')

  const perfis = e.itens.map((item) => {
    const perfil = perfilDoItem(item, e)
    const faltas = pendenciasDoPerfil(perfil, e.crt)
    if (faltas.length) pendencias.push(`${item.nome}: ${faltas.join(', ')}`)
    return perfil
  })

  const doc = soDigitos(e.destinatario?.documento)
  if (doc && !documentoValido(doc)) pendencias.push('CPF/CNPJ do consumidor inválido.')

  const somaPagamentos = e.pagamentos.reduce((a, p) => a + centavos(p.valor), 0)
  if (e.pagamentos.length === 0) pendencias.push('Venda sem forma de pagamento.')
  else if (somaPagamentos !== centavos(e.valorTotal)) {
    pendencias.push('A soma dos pagamentos não confere com o total da venda.')
  }

  let rateio: { desconto: number[]; outras: number[] } = { desconto: [], outras: [] }
  try {
    rateio = ratearDiferenca(e.itens.map((i) => i.valorTotal), e.valorTotal)
  } catch (err) {
    pendencias.push(err instanceof Error ? err.message : 'Desconto inválido')
  }

  if (pendencias.length) return { ok: false, pendencias }

  const itensFiscais: ItemFiscal[] = e.itens.map((item, idx) => ({
    item,
    perfil: perfis[idx]!,
    quantidade: item.quantidade,
    valorBruto: item.valorTotal,
    desconto: rateio.desconto[idx] ?? 0,
    outras: rateio.outras[idx] ?? 0,
  }))

  const produtos = itensFiscais.map((f, idx) => {
    const p = f.perfil
    const fator = Number(p.fator_conversao) > 0 ? Number(p.fator_conversao) : 1
    const qtdTrib = arred(f.quantidade * fator, 4)
    const unitario = arred(f.valorBruto / f.quantidade, 10)
    const base = f.valorBruto - f.desconto + f.outras
    const linha: Record<string, unknown> = {
      NmProduto: f.item.nome,
      CodProdutoServico: (f.item.produtoId ?? `${f.item.tipo.toUpperCase()}-${idx + 1}`).slice(0, 60),
      EAN: p.gtin || 'SEM GTIN',
      NCM: p.ncm,
      UnidadeComercial: (p.unidade_comercial || 'UN').toUpperCase(),
      UnidadeComercialTributavel: (p.unidade_tributavel || p.unidade_comercial || 'UN').toUpperCase(),
      Quantidade: f.quantidade,
      QuantidadeTributavel: qtdTrib,
      ValorUnitario: unitario,
      ValorUnitarioTributavel: arred(f.valorBruto / qtdTrib, 10),
      ValorTotal: arred(f.valorBruto),
      OrigemProduto: p.origem ?? 0,
    }
    if (p.cest) linha.CEST = p.cest
    if (f.desconto > 0) linha.ValorDesconto = f.desconto
    if (f.outras > 0) linha.ValorOutrasDespesas = f.outras
    if (p.codigo_beneficio) linha.cBenef = p.codigo_beneficio
    if (p.informacao_adicional) linha.InformacaoAdicional = p.informacao_adicional
    if (p.codigo_tributacao) {
      linha.CodTributacao = p.codigo_tributacao
    } else {
      linha.CFOP = p.cfop
      linha.Imposto = impostoDoItem(p, e.crt, base)
    }
    return linha
  })

  const pagamentos = e.pagamentos.map((pg) => {
    const codigo = codigoFormaPagamento(pg.forma, pg.pixDinamico)
    const recebido = codigo === '01' && pg.valorRecebido && pg.valorRecebido > pg.valor ? pg.valorRecebido : null
    const linha: Record<string, unknown> = {
      FormaPagamento: codigo,
      IndicadorPagamento: 0,
      VlPago: arred(recebido ?? pg.valor),
    }
    if (recebido) linha.VlTroco = arred(recebido - pg.valor)
    if (ehCartao(codigo)) linha.TipoIntegracao = 2 // maquininha não integrada ao sistema
    if (codigo === '99') linha.Descricao = String(pg.forma).slice(0, 60)
    return linha
  })

  const payload: Record<string, unknown> = {
    ModeloDocumento: 65,
    TipoAmbiente: e.ambiente,
    Finalidade: 1,
    NaturezaOperacao: 'VENDA',
    ConsumidorFinal: true,
    IndicadorPresenca: e.entrega ? 4 : 1,
    TipoDanfe: 4,
    CalcularIBPT: true,
    IdentificadorInterno: e.identificador,
    Produtos: produtos,
    Pagamentos: pagamentos,
  }
  const descontoTotal = arred(itensFiscais.reduce((a, f) => a + f.desconto, 0))
  if (descontoTotal > 0) payload.ValorDesconto = descontoTotal
  payload.ValorTotal = arred(e.valorTotal)
  if (e.observacao) payload.Observacao = e.observacao.slice(0, 2000)

  const d = e.destinatario
  const email = e.enviarEmail && d?.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email) ? d.email.trim() : null
  if (doc || (e.entrega && d)) {
    const cliente: Record<string, unknown> = {}
    if (doc) cliente.CpfCnpj = doc
    if (d?.nome) cliente.NmCliente = d.nome.slice(0, 60)
    if (email) {
      cliente.Contato = { Email: email }
      payload.EnviarEmail = true
    }
    if (e.entrega && d?.endereco) {
      const en = d.endereco
      cliente.Endereco = {
        Cep: soDigitos(en.cep),
        Logradouro: texto(en.logradouro),
        Numero: texto(en.numero) || 'S/N',
        Complemento: texto(en.complemento),
        Bairro: texto(en.bairro),
        Municipio: texto(en.municipio),
        Uf: texto(en.uf).toUpperCase(),
      }
    }
    cliente.IndicadorIe = 9 // não contribuinte
    payload.Cliente = cliente
  }

  return { ok: true, pendencias: [], payload, itens: itensFiscais }
}

// ---------------------------------------------------------------- retorno

export type StatusFiscal = 'autorizada' | 'rejeitada' | 'erro_comunicacao' | 'processando'

export interface RetornoNormalizado {
  status: StatusFiscal
  mensagem: string
  codigoSefaz: number | null
  chave: string | null
  protocolo: string | null
  numero: number | null
  serie: string | null
  xmlBase64: string | null
  pdfBase64: string | null
  /** Erro passageiro (manutenção, limite, já processando): pode tentar de novo */
  transitorio: boolean
}

/** Códigos da SEFAZ que significam "autorizado" (100; 150 = autorizado fora do prazo). */
const AUTORIZADO = [100, 150]
/** Erros da Brasil NFe que passam sozinhos: manutenção (BR0003), já processando (BR0006). */
const BR_TRANSITORIOS = ['BR0003', 'BR0006']

/** Normaliza o retorno do EnviarNotaFiscal (HTTP 200 mesmo com erro). */
export function normalizarRetornoEmissao(r: any): RetornoNormalizado {
  const base: RetornoNormalizado = {
    status: 'rejeitada', mensagem: '', codigoSefaz: null, chave: null, protocolo: null,
    numero: null, serie: null, xmlBase64: null, pdfBase64: null, transitorio: false,
  }
  if (!r || typeof r !== 'object') return { ...base, status: 'erro_comunicacao', mensagem: 'Resposta vazia da Brasil NFe', transitorio: true }
  const erros = listaDeErros(r)
  const nf = r.ReturnNF ?? r.returnNF ?? null
  if (nf) {
    const codigo = Number(nf.CodStatusRespostaSefaz)
    const autorizado = nf.Ok === true || AUTORIZADO.includes(codigo)
    return {
      ...base,
      status: autorizado ? 'autorizada' : 'rejeitada',
      mensagem: String(nf.DsStatusRespostaSefaz ?? erros.map((e) => e.descricao).join('; ') ?? ''),
      codigoSefaz: Number.isFinite(codigo) ? codigo : null,
      chave: nf.ChaveNF ? String(nf.ChaveNF) : null,
      protocolo: nf.NumeroProtocolo ? String(nf.NumeroProtocolo) : null,
      numero: nf.Numero != null ? Number(nf.Numero) : null,
      serie: nf.Serie != null ? String(nf.Serie) : null,
      xmlBase64: r.Base64Xml || null,
      pdfBase64: r.Base64File || null,
    }
  }
  if (erros.length) {
    const transitorio = erros.some((e) => BR_TRANSITORIOS.includes(e.codigo))
    return {
      ...base,
      status: transitorio ? 'erro_comunicacao' : 'rejeitada',
      mensagem: erros.map((e) => (e.codigo ? `${e.codigo}: ${e.descricao}` : e.descricao)).join('; '),
      transitorio,
    }
  }
  return { ...base, status: 'erro_comunicacao', mensagem: 'Retorno desconhecido da Brasil NFe', transitorio: true }
}

/** Normaliza o retorno do ConsultarNotaFiscal (busca por IdentificadorInterno). */
export function normalizarRetornoConsulta(r: any): RetornoNormalizado & { encontrada: boolean } {
  const vazio = {
    status: 'erro_comunicacao' as StatusFiscal, mensagem: '', codigoSefaz: null, chave: null, protocolo: null,
    numero: null, serie: null, xmlBase64: null, pdfBase64: null, transitorio: true, encontrada: false,
  }
  if (!r || typeof r !== 'object') return { ...vazio, mensagem: 'Resposta vazia da Brasil NFe' }
  const erros = listaDeErros(r)
  if (r.Encontrada === false) return { ...vazio, status: 'rejeitada', transitorio: false, mensagem: 'Nota não encontrada na Brasil NFe' }
  const nota = r.Nota ?? null
  if (!nota) return { ...vazio, mensagem: erros.map((e) => e.descricao).join('; ') || 'Retorno desconhecido' }
  const codigo = Number(nota.CodStatusResposta)
  const autorizado = AUTORIZADO.includes(codigo)
  return {
    ...vazio,
    encontrada: true,
    transitorio: false,
    status: autorizado ? 'autorizada' : 'rejeitada',
    mensagem: String(nota.DsStatusResposta ?? nota.DsStatus ?? ''),
    codigoSefaz: Number.isFinite(codigo) ? codigo : null,
    chave: nota.Chave ? String(nota.Chave) : null,
    protocolo: nota.NumeroProtocolo ? String(nota.NumeroProtocolo) : null,
    xmlBase64: nota.Base64Xml || null,
    pdfBase64: nota.Base64File || null,
  }
}

export function listaDeErros(r: any): Array<{ codigo: string; descricao: string }> {
  const lista = r?.erros ?? r?.Erros ?? r?.Error ?? r?.error ?? []
  if (typeof lista === 'string') return lista ? [{ codigo: '', descricao: lista }] : []
  if (!Array.isArray(lista)) return []
  return lista.map((e: any) =>
    typeof e === 'string' ? { codigo: '', descricao: e } : { codigo: String(e?.codigo ?? e?.Codigo ?? ''), descricao: String(e?.descricao ?? e?.Descricao ?? e?.mensagem ?? '') },
  )
}

/** Próxima tentativa automática após falha de comunicação (até 5 vezes). */
export function proximaTentativa(tentativas: number, agora = new Date()): Date | null {
  const esperas = [1, 3, 10, 30, 60] // minutos
  if (tentativas >= esperas.length) return null
  return new Date(agora.getTime() + esperas[tentativas] * 60_000)
}

/** Prazo de cancelamento da NFC-e: 30 minutos após a autorização. */
export function podeCancelar(autorizadaEm: string | Date | null, agora = new Date()): boolean {
  if (!autorizadaEm) return false
  return agora.getTime() - new Date(autorizadaEm).getTime() <= 30 * 60_000
}
