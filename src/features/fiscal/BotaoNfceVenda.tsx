/**
 * Histórico de vendas › NFC-e da venda: abre a nota já emitida ou emite
 * manualmente (venda sem nota, ex.: emissão automática desligada).
 * Nunca cria uma segunda nota para a mesma venda (a Edge Function confere).
 */

import { useState } from 'react'
import toast from 'react-hot-toast'
import { FileCheck2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { confirmar } from '@/components/ui/confirmar'
import { usePermissoes } from '@/hooks/usePermissoes'
import { DetalhesNotaModal } from './componentes/DetalhesNotaModal'
import { emitirNfceDaVenda } from './emissaoNfce'
import { fiscalService, type DocumentoFiscal } from './fiscalService'

interface VendaBasica {
  id: string
  sale_number: string
  sale_type?: string | null
  payment_method?: string | null
  total_amount?: number | null
}

export function BotaoNfceVenda({ venda }: { venda: VendaBasica }) {
  const { fiscal, statusFiscal } = usePermissoes()
  const [documento, setDocumento] = useState<DocumentoFiscal | null>(null)
  const [buscando, setBuscando] = useState(false)

  const interna = venda.sale_type === 'INTERNAL_CONSUMPTION' || venda.payment_method === 'INTERNAL_CONSUMPTION' || !(Number(venda.total_amount) > 0)
  if (interna || !(fiscal.emitir || fiscal.verDocumentos || fiscal.reimprimir)) return null

  const abrir = async () => {
    setBuscando(true)
    try {
      const doc = await fiscalService.documentoDaOrigem('venda', venda.id)
      if (doc) {
        setDocumento(doc)
        return
      }
      if (!fiscal.emitir) {
        toast('Esta venda não tem NFC-e.')
        return
      }
      const ok = await confirmar({
        titulo: `Emitir NFC-e da venda #${venda.sale_number}?`,
        descricao: 'A nota é enviada à SEFAZ pela Brasil NFe. Cada venda tem uma única NFC-e.',
        confirmar: 'Emitir NFC-e',
      })
      if (ok) emitirNfceDaVenda(statusFiscal, { tipo: 'venda', id: venda.id, rotulo: `Venda #${venda.sale_number}` }, { forcar: true })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível abrir a NFC-e.')
    } finally {
      setBuscando(false)
    }
  }

  return (
    <>
      <Button variant="ghost" size="sm" className="h-8 w-8 p-0" title="NFC-e da venda" aria-label="NFC-e da venda" loading={buscando} onClick={abrir}>
        {!buscando && <FileCheck2 className="h-4 w-4" />}
      </Button>
      <DetalhesNotaModal documento={documento} onFechar={() => setDocumento(null)} onAtualizado={setDocumento} />
    </>
  )
}
