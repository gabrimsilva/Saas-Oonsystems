/**
 * Super Admin › cliente › Módulo Fiscal — Emissão de NFC-e.
 * Recurso adicional por estabelecimento (unidade emissora, um CNPJ cada),
 * independente do plano. Desligar bloqueia novas emissões e mantém o histórico.
 * A produção só é liberada depois dos testes em homologação.
 */

import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Switch } from '@/components/ui/switch'
import { InputMoeda } from '@/components/ui/input-moeda'
import { Badge } from '@/components/ui/badge'
import { TabelaCarregando } from '@/components/ui/feedback'
import { confirmar } from '@/components/ui/confirmar'
import type { ClientePlataforma } from '@/services/plataformaService'
import { fiscalService, formatarDocumento } from '@/features/fiscal/fiscalService'
import { BotaoPrimario, BotaoSecundario, Campo, classeInput, formatarData, formatarDataHora, formatarReais, Modal } from './comum'

interface LinhaFiscal {
  estabelecimento_id: string
  estabelecimento_nome: string
  ativo: boolean
  valor_mensal: number
  observacoes: string | null
  ativado_em: string | null
  cnpj: string | null
  ambiente: 1 | 2
  integracao_status: 'nao_configurada' | 'configurada' | 'erro'
  certificado_validade: string | null
  ultima_comunicacao: string | null
  producao_liberada: boolean
}

const ROTULO_INTEGRACAO = { nao_configurada: 'Não configurada', configurada: 'Conectada', erro: 'Com erro' } as const

export function ModalFiscal({ cliente, onFechar }: { cliente: ClientePlataforma; onFechar: () => void }) {
  const [linhas, setLinhas] = useState<LinhaFiscal[] | null>(null)
  const [edicao, setEdicao] = useState<Record<string, { ativo: boolean; valor: number; observacoes: string }>>({})
  const [salvando, setSalvando] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('plataforma_fiscal_listar', { p_tenant_id: cliente.id })
    if (error) {
      // PGRST202 = função não existe (migration fiscal ainda não aplicada)
      const naoInstalado = error.code === 'PGRST202' || error.code === '42883'
      toast.error(naoInstalado ? 'Módulo Fiscal ainda não instalado no banco de dados.' : 'Erro ao carregar o Módulo Fiscal', { id: 'modal-fiscal-erro' })
      setLinhas([])
      return
    }
    const lista = (data ?? []) as LinhaFiscal[]
    setLinhas(lista)
    setEdicao(Object.fromEntries(lista.map((l) => [l.estabelecimento_id, { ativo: l.ativo, valor: Number(l.valor_mensal), observacoes: l.observacoes ?? '' }])))
  }, [cliente.id])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const salvar = async (l: LinhaFiscal) => {
    const e = edicao[l.estabelecimento_id]
    if (l.ativo && !e.ativo) {
      const ok = await confirmar({
        titulo: `Desativar o Módulo Fiscal de ${l.estabelecimento_nome}?`,
        descricao: 'Novas emissões ficam bloqueadas. As notas já emitidas e o histórico continuam disponíveis para a loja.',
        confirmar: 'Desativar',
        perigo: true,
      })
      if (!ok) return
    }
    setSalvando(l.estabelecimento_id)
    try {
      const { error } = await supabase.rpc('plataforma_fiscal_salvar', {
        p_estabelecimento_id: l.estabelecimento_id,
        p_ativo: e.ativo,
        p_valor_mensal: e.valor,
        p_observacoes: e.observacoes,
      })
      if (error) throw new Error(error.message)
      toast.success('Módulo Fiscal atualizado.')
      await carregar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao salvar')
    } finally {
      setSalvando(null)
    }
  }

  const alternarProducao = async (l: LinhaFiscal, liberar: boolean) => {
    const ok = await confirmar({
      titulo: liberar ? `Liberar produção para ${l.estabelecimento_nome}?` : `Voltar ${l.estabelecimento_nome} para homologação?`,
      descricao: liberar
        ? 'Confira credenciamento na SEFAZ, CSC de produção, certificado válido, tributação validada pela contabilidade e testes em homologação. A loja escolhe o ambiente de produção nas configurações fiscais.'
        : 'Novas notas voltam a ser emitidas em homologação (sem valor fiscal).',
      confirmar: liberar ? 'Liberar produção' : 'Voltar para homologação',
      perigo: !liberar,
    })
    if (!ok) return
    setSalvando(`prod:${l.estabelecimento_id}`)
    try {
      await fiscalService.liberarProducao(l.estabelecimento_id, liberar)
      toast.success(liberar ? 'Produção liberada.' : 'Produção bloqueada.')
      await carregar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível alterar.')
    } finally {
      setSalvando(null)
    }
  }

  const totalMensal = (linhas ?? []).filter((l) => l.ativo).reduce((a, l) => a + Number(l.valor_mensal), 0)

  return (
    <Modal
      aberto
      onFechar={onFechar}
      titulo="Módulo Fiscal — Emissão de NFC-e"
      descricao="Recurso adicional por estabelecimento, independente do plano."
      largura="sm:max-w-3xl"
      rodape={<BotaoSecundario onClick={onFechar}>Fechar</BotaoSecundario>}
    >
      {!linhas ? (
        <TabelaCarregando colunas={3} linhas={2} />
      ) : (
        <div className="space-y-4">
          {linhas.length === 0 && (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              Nenhum estabelecimento disponível. Se o Módulo Fiscal acabou de ser criado, confira se a migration fiscal foi aplicada no banco.
            </p>
          )}
          {linhas.map((l) => {
            const e = edicao[l.estabelecimento_id]
            if (!e) return null
            const mudou = e.ativo !== l.ativo || e.valor !== Number(l.valor_mensal) || e.observacoes !== (l.observacoes ?? '')
            return (
              <section key={l.estabelecimento_id} className="space-y-3 rounded-lg border border-border p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{l.estabelecimento_nome}</h3>
                  <Badge variant={l.ativo ? 'success' : 'secondary'}>{l.ativo ? 'Ativo' : 'Desativado'}</Badge>
                  <Badge variant={l.ambiente === 1 && l.producao_liberada ? 'outline' : 'info'}>{l.ambiente === 1 && l.producao_liberada ? 'Emitindo em produção' : 'Homologação'}</Badge>
                  {l.producao_liberada && <Badge variant="success">Produção liberada</Badge>}
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                  <div><dt className="inline text-muted-foreground">CNPJ emissor: </dt><dd className="inline">{l.cnpj ? formatarDocumento(l.cnpj) : '—'}</dd></div>
                  <div><dt className="inline text-muted-foreground">Integração: </dt><dd className="inline">{ROTULO_INTEGRACAO[l.integracao_status]}</dd></div>
                  <div><dt className="inline text-muted-foreground">Ativado em: </dt><dd className="inline">{formatarData(l.ativado_em)}</dd></div>
                  <div><dt className="inline text-muted-foreground">Certificado até: </dt><dd className="inline">{formatarData(l.certificado_validade)}</dd></div>
                  <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Última comunicação: </dt><dd className="inline">{formatarDataHora(l.ultima_comunicacao)}</dd></div>
                </dl>
                <Switch id={`fiscal-${l.estabelecimento_id}`} checked={e.ativo} onChange={(v) => setEdicao((s) => ({ ...s, [l.estabelecimento_id]: { ...e, ativo: v } }))} label="Módulo Fiscal habilitado" />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Campo rotulo="Valor mensal (R$)">
                    <InputMoeda value={e.valor} onChange={(v) => setEdicao((s) => ({ ...s, [l.estabelecimento_id]: { ...e, valor: v } }))} />
                  </Campo>
                  <Campo rotulo="Observações administrativas">
                    <input className={classeInput + ' w-full'} maxLength={1000} value={e.observacoes} onChange={(ev) => setEdicao((s) => ({ ...s, [l.estabelecimento_id]: { ...e, observacoes: ev.target.value } }))} />
                  </Campo>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  {l.ativo && (
                    <BotaoSecundario onClick={() => alternarProducao(l, !l.producao_liberada)} disabled={salvando !== null}>
                      {salvando === `prod:${l.estabelecimento_id}` && <Loader2 className="h-4 w-4 animate-spin" />}
                      {l.producao_liberada ? 'Voltar para homologação' : 'Liberar produção'}
                    </BotaoSecundario>
                  )}
                  <BotaoPrimario carregando={salvando === l.estabelecimento_id} disabled={!mudou || salvando !== null} onClick={() => salvar(l)}>
                    Salvar
                  </BotaoPrimario>
                </div>
              </section>
            )
          })}
          <div className="flex justify-between border-t border-border pt-3 text-sm">
            <span className="text-muted-foreground">Mensalidade adicional (estabelecimentos ativos)</span>
            <span className="font-semibold">{formatarReais(totalMensal)}</span>
          </div>
        </div>
      )}
    </Modal>
  )
}
