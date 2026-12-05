// Provedor fiscal: Brasil NFe (https://www.brasilnfe.com.br/docs).
//
// Única parte do sistema que conhece a API do fornecedor. Trocar de
// fornecedor = escrever outro arquivo com a mesma interface ProvedorFiscal.
//
// Autenticação (docs › Autenticação): header "Token" com o token da EMPRESA
// emitente; as operações de cadastro de empresa exigem também "UserToken"
// (conta da OonSystems na Brasil NFe, secret BRASILNFE_USER_TOKEN).
// A API responde HTTP 200 mesmo com erro: o corpo traz status/erros.

const BASE = 'https://api.brasilnfe.com.br/services'
const TEMPO_LIMITE_MS = 25_000

export class ErroComunicacao extends Error {
  constructor(mensagem: string, readonly transitorio = true) {
    super(mensagem)
  }
}

export interface CredenciaisFiscais {
  /** Token da empresa emitente (um por CNPJ) */
  token: string
  /** Token do usuário da conta (só cadastro de empresa e certificado) */
  userToken?: string | null
}

export interface DadosEmpresa {
  CNPJ: string
  NmFantasia?: string | null
  RzSocial: string
  IE?: string | null
  IM?: string | null
  CRT: number
  CNAE?: string | null
  CodigoInterno?: string
  Endereco?: Record<string, unknown>
  Contato?: Record<string, unknown>
  Configuracao?: Record<string, unknown>
}

export interface ProvedorFiscal {
  emitir(c: CredenciaisFiscais, nota: Record<string, unknown>): Promise<any>
  consultarPorIdentificador(c: CredenciaisFiscais, identificador: string, ambiente: number): Promise<any>
  cancelar(c: CredenciaisFiscais, dados: { chave: string; justificativa: string; ambiente: number }): Promise<any>
  obterArquivo(c: CredenciaisFiscais, chave: string, tipo: 'xml' | 'pdf'): Promise<string | null>
  adicionarEmpresa(userToken: string, dados: DadosEmpresa): Promise<any>
  editarEmpresa(c: CredenciaisFiscais, dados: DadosEmpresa): Promise<any>
  verificarCertificado(c: CredenciaisFiscais, base64: string, senha: string): Promise<any>
  alterarCertificado(c: CredenciaisFiscais, base64: string, senha: string): Promise<any>
}

async function post(caminho: string, corpo: unknown, headers: Record<string, string>): Promise<any> {
  const controle = new AbortController()
  const timer = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS)
  let resposta: Response
  try {
    resposta = await fetch(`${BASE}/${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(corpo ?? {}),
      signal: controle.signal,
    })
  } catch (err) {
    const tempo = err instanceof DOMException && err.name === 'AbortError'
    throw new ErroComunicacao(tempo ? 'A Brasil NFe não respondeu a tempo' : 'Sem comunicação com a Brasil NFe')
  } finally {
    clearTimeout(timer)
  }
  if (resposta.status === 429) {
    throw new ErroComunicacao(`Limite de requisições da Brasil NFe atingido; tente em ${resposta.headers.get('Retry-After') ?? '60'}s`)
  }
  if (resposta.status >= 500) throw new ErroComunicacao(`Brasil NFe indisponível (HTTP ${resposta.status})`)
  const textoResposta = await resposta.text()
  if (resposta.status >= 400) {
    throw new ErroComunicacao(`Brasil NFe recusou a requisição (HTTP ${resposta.status})`, false)
  }
  try {
    return JSON.parse(textoResposta)
  } catch {
    // ObterArquivoNotaFiscal devolve o Base64 puro (string JSON ou texto)
    return textoResposta
  }
}

const cab = (c: CredenciaisFiscais, comUsuario = false): Record<string, string> => {
  const h: Record<string, string> = { Token: c.token }
  if (comUsuario && c.userToken) h.UserToken = c.userToken
  return h
}

export const brasilNfe: ProvedorFiscal = {
  emitir: (c, nota) => post('fiscal/EnviarNotaFiscal', nota, cab(c)),

  consultarPorIdentificador: (c, identificador, ambiente) =>
    post('fiscal/ConsultarNotaFiscal', {
      IdentificadorInterno: identificador,
      TipoAmbiente: ambiente,
      ModeloDocumento: 65,
      RetornarArquivos: true,
    }, cab(c)),

  cancelar: (c, d) =>
    post('fiscal/CancelarNotaFiscal', { ChaveNF: d.chave, Justificativa: d.justificativa, TipoAmbiente: d.ambiente }, cab(c)),

  async obterArquivo(c, chave, tipo) {
    const r = await post('fiscal/ObterArquivoNotaFiscal', { ChaveNF: chave, FileType: tipo === 'xml' ? 1 : 2, TipoDocumentoFiscal: 1 }, cab(c))
    return typeof r === 'string' && r.length > 20 ? r.replace(/^"|"$/g, '') : null
  },

  adicionarEmpresa: (userToken, dados) => post('empresa/AdicionarEmpresa', dados, { UserToken: userToken }),

  editarEmpresa: (c, dados) => post('empresa/EditarEmpresa', dados, cab(c, true)),

  verificarCertificado: (c, base64, senha) =>
    post('empresa/VerificarCertificado', { Base64CertificateFile: base64, Senha: senha }, cab(c, true)),

  alterarCertificado: (c, base64, senha) =>
    post('empresa/AlterarCertificado', { Base64CertificateFile: base64, Senha: senha }, cab(c, true)),
}
