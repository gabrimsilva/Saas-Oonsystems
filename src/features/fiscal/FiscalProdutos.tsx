/**
 * Produtos › situação do cadastro fiscal: selo por produto, filtro de
 * pendências e edição em lote (com cópia das informações de um produto).
 * Nada é alterado sem confirmação; campos vazios na edição em lote não mudam.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, FileWarning, Layers } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { confirmar } from '@/components/ui/confirmar'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { usePermissoes } from '@/hooks/usePermissoes'
import { CamposPerfilFiscal, useCrtFiscal } from './CamposPerfilFiscal'
import { CAMPOS_PERFIL, fiscalService, pendenciasDoPerfil, type PerfilFiscal, type ProdutoFiscal } from './fiscalService'

interface ProdutoBasico {
  id: string
  nome: string
}

export function useFiscalProdutos() {
  const { fiscal } = usePermissoes()
  const crt = useCrtFiscal()
  const [mapa, setMapa] = useState<Record<string, ProdutoFiscal>>({})
  const ativo = fiscal.editarProdutos
  const recarregar = useCallback(() => {
    if (!ativo) return
    fiscalService.produtosFiscais().then(setMapa).catch(() => undefined)
  }, [ativo])
  useEffect(recarregar, [recarregar])
  const completo = useCallback(
    (produtoId: string) => !!crt && pendenciasDoPerfil(mapa[produtoId] ?? null, crt).length === 0,
    [mapa, crt],
  )
  return { ativo, crt, mapa, completo, recarregar }
}

export function SeloFiscal({ completo }: { completo: boolean }) {
  return completo ? (
    <Badge variant="success" title="Cadastro fiscal completo"><CheckCircle2 /> Fiscal</Badge>
  ) : (
    <Badge variant="warning" title="Faltam informações fiscais para emitir NFC-e"><FileWarning /> Fiscal pendente</Badge>
  )
}

/** Mescla: só os campos preenchidos no lote substituem o que o produto já tem. */
export function mesclarPerfil(atual: PerfilFiscal | undefined, lote: PerfilFiscal): PerfilFiscal {
  const resultado: PerfilFiscal = { ...(atual ?? {}) }
  for (const k of CAMPOS_PERFIL) {
    const v = lote[k]
    if (v !== undefined && v !== null && String(v).trim() !== '') (resultado as Record<string, unknown>)[k] = v
  }
  return resultado
}

export function BarraFiscalProdutos({
  produtos,
  fiscal,
  somentePendentes,
  onSomentePendentes,
}: {
  produtos: ProdutoBasico[]
  fiscal: ReturnType<typeof useFiscalProdutos>
  somentePendentes: boolean
  onSomentePendentes: (v: boolean) => void
}) {
  const [loteAberto, setLoteAberto] = useState(false)
  if (!fiscal.ativo) return null
  const pendentes = produtos.filter((p) => !fiscal.completo(p.id)).length
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">Informações fiscais</p>
        <p className="text-muted-foreground">
          {pendentes === 0 ? 'Todos os produtos estão prontos para NFC-e.' : `${pendentes} de ${produtos.length} produtos com cadastro fiscal incompleto.`}
        </p>
      </div>
      <Switch id="filtro-pendencia-fiscal" checked={somentePendentes} onChange={onSomentePendentes} label="Só com pendência fiscal" />
      <Button variant="outline" onClick={() => setLoteAberto(true)}><Layers /> Editar em lote</Button>
      <EdicaoFiscalLote aberto={loteAberto} onFechar={() => setLoteAberto(false)} produtos={produtos} fiscal={fiscal} />
    </div>
  )
}

function EdicaoFiscalLote({
  aberto,
  onFechar,
  produtos,
  fiscal,
}: {
  aberto: boolean
  onFechar: () => void
  produtos: ProdutoBasico[]
  fiscal: ReturnType<typeof useFiscalProdutos>
}) {
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set())
  const [busca, setBusca] = useState('')
  const [lote, setLote] = useState<PerfilFiscal>({})
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    if (aberto) {
      setSelecionados(new Set())
      setBusca('')
      setLote({})
    }
  }, [aberto])

  const visiveis = useMemo(
    () => produtos.filter((p) => p.nome.toLowerCase().includes(busca.trim().toLowerCase())),
    [produtos, busca],
  )
  const comCadastro = produtos.filter((p) => fiscal.mapa[p.id])

  const alternar = (id: string) =>
    setSelecionados((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const copiarDe = (id: string) => {
    const origem = fiscal.mapa[id]
    if (!origem) return
    const copia: PerfilFiscal = {}
    for (const k of CAMPOS_PERFIL) (copia as Record<string, unknown>)[k] = origem[k] ?? null
    setLote(copia)
  }

  const aplicar = async () => {
    const ids = [...selecionados]
    if (ids.length === 0) {
      toast.error('Selecione ao menos um produto.')
      return
    }
    const preenchidos = CAMPOS_PERFIL.filter((k) => lote[k] !== undefined && lote[k] !== null && String(lote[k]).trim() !== '')
    if (preenchidos.length === 0) {
      toast.error('Preencha ao menos um campo para aplicar.')
      return
    }
    const ok = await confirmar({
      titulo: `Aplicar informações fiscais a ${ids.length} produto${ids.length > 1 ? 's' : ''}?`,
      descricao: 'Os campos preenchidos substituem os valores atuais desses produtos. Campos vazios não mudam. Confira os códigos com a contabilidade.',
      confirmar: 'Aplicar',
    })
    if (!ok) return
    setSalvando(true)
    try {
      await fiscalService.salvarPerfis(ids.map((id) => ({ produtoId: id, perfil: mesclarPerfil(fiscal.mapa[id], lote) })))
      toast.success('Informações fiscais aplicadas.')
      fiscal.recarregar()
      onFechar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível aplicar.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Editar informações fiscais em lote</DialogTitle>
          <DialogDescription>Escolha os produtos e preencha só o que deve mudar.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-6 md:grid-cols-[minmax(0,16rem)_1fr]">
          <div className="space-y-2">
            <Label htmlFor="lote-busca">Produtos ({selecionados.size} selecionados)</Label>
            <Input id="lote-busca" placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <div className="flex gap-2 text-xs">
              <button type="button" className="text-primary hover:underline cursor-pointer" onClick={() => setSelecionados(new Set(visiveis.map((p) => p.id)))}>Marcar visíveis</button>
              <button type="button" className="text-primary hover:underline cursor-pointer" onClick={() => setSelecionados(new Set(visiveis.filter((p) => !fiscal.completo(p.id)).map((p) => p.id)))}>Só pendentes</button>
              <button type="button" className="text-muted-foreground hover:underline cursor-pointer" onClick={() => setSelecionados(new Set())}>Limpar</button>
            </div>
            <ul className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
              {visiveis.map((p) => (
                <li key={p.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-accent">
                    <Checkbox checked={selecionados.has(p.id)} onCheckedChange={() => alternar(p.id)} />
                    <span className="min-w-0 flex-1 truncate">{p.nome}</span>
                    {!fiscal.completo(p.id) && <FileWarning className="size-3.5 text-warning-foreground" aria-label="pendente" />}
                  </label>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-4">
            {comCadastro.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="lote-copiar">Copiar de um produto (opcional)</Label>
                <select
                  id="lote-copiar"
                  className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
                  defaultValue=""
                  onChange={(e) => copiarDe(e.target.value)}
                >
                  <option value="" disabled>Escolha um produto com cadastro fiscal</option>
                  {comCadastro.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select>
              </div>
            )}
            <CamposPerfilFiscal valor={lote} onChange={setLote} crt={fiscal.crt} idBase="lote-fiscal" disabled={salvando} emLote />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onFechar} disabled={salvando}>Cancelar</Button>
          <Button onClick={aplicar} loading={salvando}>Aplicar aos selecionados</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
