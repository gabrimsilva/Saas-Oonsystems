/**
 * Delivery no cardápio (módulo opcional do Food): mesmas regras da Edge
 * Function catalogo-pedidos (regras.ts), aqui só para mostrar a taxa e
 * avisar antes de enviar. O valor que vale é o calculado no servidor.
 */

export type Atendimento = 'entrega' | 'retirada'

/** Configuração pública (função catalogo_delivery); null = loja sem o módulo */
export interface ConfigDeliveryPublica {
  aceita_entrega: boolean
  aceita_retirada: boolean
  tipo_taxa: 'fixa' | 'bairro'
  taxa_fixa: number
  pedido_minimo_entrega: number
  previsao_entrega_min: number | null
  previsao_retirada_min: number | null
  bloquear_fora_horario: boolean
  pausado: boolean
  mensagem_pausa: string | null
  aberto_agora: boolean
  bairros: Array<{ id: string; nome: string; taxa: number }>
}

export interface EnderecoCheckout {
  cep: string
  rua: string
  numero: string
  bairro: string
  bairro_id: string | null
  cidade: string
  uf: string
  complemento: string
  referencia: string
}

export const ENDERECO_VAZIO: EnderecoCheckout = { cep: '', rua: '', numero: '', bairro: '', bairro_id: null, cidade: '', uf: '', complemento: '', referencia: '' }

/** Normaliza o que vem do banco (numeric chega como texto) */
export function normalizarConfigDelivery(bruto: unknown): ConfigDeliveryPublica | null {
  if (!bruto || typeof bruto !== 'object') return null
  const c = bruto as Record<string, unknown>
  return {
    aceita_entrega: !!c.aceita_entrega,
    aceita_retirada: !!c.aceita_retirada,
    tipo_taxa: c.tipo_taxa === 'bairro' ? 'bairro' : 'fixa',
    taxa_fixa: Number(c.taxa_fixa) || 0,
    pedido_minimo_entrega: Number(c.pedido_minimo_entrega) || 0,
    previsao_entrega_min: c.previsao_entrega_min == null ? null : Number(c.previsao_entrega_min),
    previsao_retirada_min: c.previsao_retirada_min == null ? null : Number(c.previsao_retirada_min),
    bloquear_fora_horario: !!c.bloquear_fora_horario,
    pausado: !!c.pausado,
    mensagem_pausa: (c.mensagem_pausa as string | null) ?? null,
    aberto_agora: c.aberto_agora !== false,
    bairros: ((c.bairros as Array<Record<string, unknown>>) ?? []).map((b) => ({ id: String(b.id), nome: String(b.nome), taxa: Number(b.taxa) || 0 })),
  }
}

/** Atendimento inicial: o que a loja aceita (entrega primeiro) */
export const atendimentoPadrao = (c: ConfigDeliveryPublica): Atendimento => (c.aceita_entrega ? 'entrega' : 'retirada')

/** Pedidos bloqueados agora? (mensagem para o cliente) ou null */
export function bloqueioDosPedidos(c: ConfigDeliveryPublica | null): string | null {
  if (!c) return null
  if (c.pausado) return c.mensagem_pausa?.trim() || 'A loja pausou os pedidos por alguns minutos. Tente de novo em breve.'
  if (c.bloquear_fora_horario && !c.aberto_agora) return 'A loja está fechada agora. Confira o horário de funcionamento.'
  return null
}

/** Taxa de entrega exibida (null = falta escolher o bairro) */
export function taxaDeEntrega(c: ConfigDeliveryPublica | null, atendimento: Atendimento, bairroId: string | null): number | null {
  if (!c || atendimento === 'retirada') return 0
  if (c.tipo_taxa === 'bairro') return c.bairros.find((b) => b.id === bairroId)?.taxa ?? null
  return c.taxa_fixa
}

/** O que falta no endereço (mesma ordem de mensagens do servidor) ou null */
export function faltaNoEndereco(c: ConfigDeliveryPublica, e: EnderecoCheckout): string | null {
  if (e.cep && e.cep.replace(/\D/g, '').length !== 8) return 'CEP inválido.'
  if (!e.rua.trim()) return 'Informe a rua.'
  if (!e.numero.trim()) return 'Informe o número.'
  if (c.tipo_taxa === 'bairro' ? !e.bairro_id : !e.bairro.trim()) return c.tipo_taxa === 'bairro' ? 'Escolha um dos bairros atendidos pela loja.' : 'Informe o bairro.'
  if (!e.cidade.trim()) return 'Informe a cidade.'
  if (!/^[A-Za-z]{2}$/.test(e.uf.trim())) return 'Informe o estado (UF) com 2 letras.'
  return null
}

/** Pedido mínimo da entrega ainda não atingido: quanto falta (0 = ok) */
export function faltaParaMinimo(c: ConfigDeliveryPublica | null, atendimento: Atendimento, subtotal: number): number {
  if (!c || atendimento !== 'entrega' || c.pedido_minimo_entrega <= 0) return 0
  return Math.max(Math.round((c.pedido_minimo_entrega - subtotal) * 100) / 100, 0)
}

export function textoPrevisao(c: ConfigDeliveryPublica | null, atendimento: Atendimento): string | null {
  if (!c) return null
  const min = atendimento === 'entrega' ? c.previsao_entrega_min : c.previsao_retirada_min
  return min ? `${atendimento === 'entrega' ? 'Entrega' : 'Retirada'} em até ${min} min` : null
}

/** Endereço pelo CEP (ViaCEP, gratuito). null se não encontrar; o cliente pode digitar à mão. */
export async function buscarCep(cep: string): Promise<Partial<EnderecoCheckout> | null> {
  const digitos = cep.replace(/\D/g, '')
  if (digitos.length !== 8) return null
  try {
    const r = await fetch(`https://viacep.com.br/ws/${digitos}/json/`)
    if (!r.ok) return null
    const d = await r.json()
    if (d?.erro) return null
    return { rua: d.logradouro ?? '', bairro: d.bairro ?? '', cidade: d.localidade ?? '', uf: d.uf ?? '' }
  } catch {
    return null
  }
}

export const formatarCepDigitado = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 8)
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d
}
