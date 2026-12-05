/**
 * Impressão do DANFE NFC-e (PDF oficial gerado pela Brasil NFe).
 * Nunca gera nota: só busca o arquivo da nota já autorizada. Usa o QZ Tray
 * quando configurado; senão abre o PDF para o navegador imprimir.
 */

import { configuracaoService } from '@/services'
import { qzTrayService } from '@/lib/qzTrayService'
import { fiscalService } from './fiscalService'

export type ResultadoImpressao = 'qz' | 'navegador' | 'falhou'

export async function imprimirDanfe(
  documentoId: string,
  opcoes: { impressora?: string | null; larguraPapel?: 58 | 80; reimpressao?: boolean } = {},
): Promise<ResultadoImpressao> {
  const { url } = await fiscalService.arquivo(documentoId, 'pdf', { reimpressao: opcoes.reimpressao })
  try {
    const [usarQz, padrao] = await Promise.all([
      configuracaoService.buscarPorChave('usar_qz_tray'),
      configuracaoService.buscarPorChave('impressora_padrao'),
    ])
    const impressora = opcoes.impressora || padrao?.valor || ''
    if (usarQz?.valor === 'true' && impressora) {
      const ok = await qzTrayService.printPDF(impressora, url, opcoes.larguraPapel)
      if (ok) return 'qz'
    }
  } catch (err) {
    console.warn('DANFE: QZ Tray indisponível, abrindo no navegador', err)
  }
  const janela = window.open(url, '_blank', 'noopener')
  return janela ? 'navegador' : 'falhou'
}

/** Baixa um arquivo da nota (XML autorizado, XML do cancelamento ou PDF). */
export async function baixarArquivoNota(documentoId: string, tipo: 'xml' | 'pdf' | 'cancelamento') {
  const { url } = await fiscalService.arquivo(documentoId, tipo, { baixar: true })
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** URL de consulta pública da NFC-e (QR Code do XML autorizado). */
export async function urlConsultaOficial(documentoId: string): Promise<string | null> {
  const { url } = await fiscalService.arquivo(documentoId, 'xml')
  const resposta = await fetch(url)
  if (!resposta.ok) return null
  const xml = await resposta.text()
  const qr = /<qrCode>\s*(?:<!\[CDATA\[)?([^<\]]+)/i.exec(xml)?.[1]?.trim()
  if (qr && /^https?:\/\//i.test(qr)) return qr
  const consulta = /<urlChave>\s*([^<]+)/i.exec(xml)?.[1]?.trim()
  return consulta && /^https?:\/\//i.test(consulta) ? consulta : null
}
