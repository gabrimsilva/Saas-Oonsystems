/**
 * Seção "Informações fiscais" do cadastro de produto. Só aparece com o
 * Módulo Fiscal ativo e para quem pode editar (administradores).
 */

import { useEffect, useState } from 'react'
import { FileCheck2 } from 'lucide-react'
import { usePermissoes } from '@/hooks/usePermissoes'
import { CamposPerfilFiscal, useCrtFiscal } from './CamposPerfilFiscal'
import { fiscalService, type PerfilFiscal } from './fiscalService'

export function useSecaoFiscalProduto(produtoId: string | null | undefined) {
  const { fiscal } = usePermissoes()
  const [perfil, setPerfil] = useState<PerfilFiscal>({})
  const [alterado, setAlterado] = useState(false)
  useEffect(() => {
    if (!fiscal.editarProdutos || !produtoId) return
    fiscalService.produtoFiscal(produtoId).then((p) => p && setPerfil(p)).catch(() => undefined)
  }, [fiscal.editarProdutos, produtoId])
  return {
    visivel: fiscal.editarProdutos,
    perfil,
    alterado,
    onChange: (p: PerfilFiscal) => {
      setPerfil(p)
      setAlterado(true)
    },
  }
}

/** Grava a seção depois que o produto foi salvo (precisa do id). */
export async function salvarSecaoFiscal(produtoId: string, secao: { visivel: boolean; alterado: boolean; perfil: PerfilFiscal }) {
  if (!secao.visivel || !secao.alterado) return
  await fiscalService.salvarProdutos([produtoId], secao.perfil)
}

export function SecaoFiscalProduto({ secao, disabled }: { secao: ReturnType<typeof useSecaoFiscalProduto>; disabled?: boolean }) {
  const crt = useCrtFiscal()
  if (!secao.visivel) return null
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4" aria-labelledby="secao-fiscal-titulo">
      <div className="flex items-start gap-2">
        <FileCheck2 className="mt-0.5 size-5 text-muted-foreground" aria-hidden="true" />
        <div>
          <h2 id="secao-fiscal-titulo" className="font-semibold">Informações fiscais</h2>
          <p className="text-sm text-muted-foreground">Usadas na NFC-e. Confira os códigos com a sua contabilidade.</p>
        </div>
      </div>
      <CamposPerfilFiscal valor={secao.perfil} onChange={secao.onChange} crt={crt} idBase="produto-fiscal" disabled={disabled} />
    </section>
  )
}
