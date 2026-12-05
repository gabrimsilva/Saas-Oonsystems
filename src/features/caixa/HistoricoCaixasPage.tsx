/**
 * PDV › Histórico de caixas: aberturas e fechamentos da loja, com vendas por
 * forma de pagamento, suprimentos, sangrias e a diferença do dinheiro
 * contado. O administrador escolhe se o PDV exige o caixa aberto para vender.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Eye, Printer, Vault } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { CabecalhoPagina, Carregando, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { CartaoIndicador } from '@/components/ui/indicador'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { usePermissoes } from '@/hooks/usePermissoes'
import { formatarMoeda } from '@/utils/formatacao'
import { caixaService, situacaoDiferenca, type MovimentoCaixa, type ResumoCaixa, type SessaoCaixa } from './caixaService'
import { imprimirFechamento, SeloDiferenca, TabelaResumoCaixa } from './CaixaPDV'

const dataHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—')

export default function HistoricoCaixasPage() {
  const { estabelecimentoAtual } = useEstabelecimento()
  const { isAdmin, perfil } = usePermissoes()
  const ehAdmin = isAdmin && (perfil === 'administrador_geral' || perfil === 'administrador_estabelecimento')
  const [sessoes, setSessoes] = useState<SessaoCaixa[] | null>(null)
  const [exigir, setExigir] = useState(false)
  const [salvandoConfig, setSalvandoConfig] = useState(false)
  const [aberta, setAberta] = useState<SessaoCaixa | null>(null)

  const carregar = useCallback(async () => {
    try {
      const [s, e] = await Promise.all([caixaService.historico(), caixaService.exigirCaixaAberto()])
      setSessoes(s)
      setExigir(e)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao carregar os caixas', { id: 'historico-caixas' })
      setSessoes([])
    }
  }, [])

  useEffect(() => {
    setSessoes(null)
    void carregar()
  }, [carregar, estabelecimentoAtual?.id])

  const alternarExigir = async (v: boolean) => {
    setSalvandoConfig(true)
    try {
      await caixaService.definirExigirCaixaAberto(v)
      setExigir(v)
      toast.success(v ? 'O PDV agora exige o caixa aberto' : 'O PDV vende mesmo com o caixa fechado')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao salvar')
    } finally {
      setSalvandoConfig(false)
    }
  }

  // Indicadores dos últimos 30 dias (caixas fechados)
  const ind = useMemo(() => {
    const limite = Date.now() - 30 * 86_400_000
    const fechados = (sessoes ?? []).filter((s) => s.status === 'fechado' && new Date(s.aberto_em).getTime() >= limite)
    const dif = fechados.reduce((t, s) => t + (s.diferenca ?? 0), 0)
    return {
      qtd: fechados.length,
      vendas: fechados.reduce((t, s) => t + (s.resumo?.total_vendas ?? 0), 0),
      comDiferenca: fechados.filter((s) => situacaoDiferenca(s.diferenca ?? 0) !== 'confere').length,
      dif,
    }
  }, [sessoes])

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Histórico de caixas"
        descricao="Aberturas e fechamentos do caixa do PDV, com a conferência do dinheiro."
        icone={Vault}
        acoes={<Button variant="outline" onClick={() => void carregar()}>Atualizar</Button>}
      />

      {ehAdmin && (
        <div className="rounded-xl border border-border bg-card p-4">
          <Switch
            id="exigir-caixa"
            checked={exigir}
            disabled={salvandoConfig}
            onChange={(v) => void alternarExigir(v)}
            label="Exigir caixa aberto para vender no PDV"
            description="Desligado, o PDV continua vendendo normalmente e a abertura do caixa é opcional. Comandas e pedidos online não são bloqueados."
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <CartaoIndicador titulo="Caixas fechados (30 dias)" valor={ind.qtd} icone={Vault} />
        <CartaoIndicador titulo="Vendas nesses caixas" valor={formatarMoeda(ind.vendas)} icone={Vault} tom="primario" />
        <CartaoIndicador
          titulo="Diferença acumulada"
          valor={formatarMoeda(ind.dif)}
          descricao={`${ind.comDiferenca} fechamento(s) com sobra ou falta`}
          icone={Vault}
          tom={situacaoDiferenca(ind.dif) === 'falta' ? 'perigo' : situacaoDiferenca(ind.dif) === 'confere' ? 'sucesso' : 'info'}
          colorirValor
        />
      </div>

      {!sessoes ? (
        <TabelaCarregando colunas={6} />
      ) : sessoes.length === 0 ? (
        <EstadoVazio icone={Vault} titulo="Nenhum caixa aberto ainda" descricao="Abra o caixa no PDV informando o dinheiro da gaveta. Os fechamentos aparecem aqui." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Abertura</th>
                <th className="px-4 py-3 text-left font-semibold">Fechamento</th>
                <th className="px-4 py-3 text-right font-semibold">Fundo</th>
                <th className="px-4 py-3 text-right font-semibold">Vendas</th>
                <th className="px-4 py-3 text-right font-semibold">Esperado / contado</th>
                <th className="px-4 py-3 text-left font-semibold">Conferência</th>
                <th className="px-4 py-3 text-right font-semibold">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sessoes.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3">
                    {dataHora(s.aberto_em)}
                    <span className="block text-xs text-muted-foreground">{s.aberto_por_nome ?? '—'}</span>
                  </td>
                  <td className="px-4 py-3">
                    {s.status === 'aberto' ? <Badge variant="success">Aberto</Badge> : dataHora(s.fechado_em)}
                    {s.fechado_por_nome && <span className="block text-xs text-muted-foreground">{s.fechado_por_nome}</span>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatarMoeda(s.valor_abertura)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{s.resumo ? formatarMoeda(s.resumo.total_vendas) : '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                    {s.status === 'fechado' ? <>{formatarMoeda(s.valor_esperado ?? 0)} / {formatarMoeda(s.valor_contado ?? 0)}</> : '—'}
                  </td>
                  <td className="px-4 py-3">{s.status === 'fechado' ? <SeloDiferenca diferenca={s.diferenca ?? 0} /> : <span className="text-muted-foreground">em andamento</span>}</td>
                  <td className="px-2 py-2 text-right">
                    <Button size="sm" variant="outline" onClick={() => setAberta(s)}><Eye /> Detalhes</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {aberta && <DetalhesCaixa sessao={aberta} loja={estabelecimentoAtual?.nome ?? ''} onFechar={() => setAberta(null)} />}
    </div>
  )
}

function DetalhesCaixa({ sessao, loja, onFechar }: { sessao: SessaoCaixa; loja: string; onFechar: () => void }) {
  const [resumo, setResumo] = useState<ResumoCaixa | null>(sessao.resumo)
  const [movs, setMovs] = useState<MovimentoCaixa[] | null>(null)

  useEffect(() => {
    caixaService.movimentos(sessao.id).then(setMovs).catch(() => setMovs([]))
    if (!sessao.resumo) caixaService.resumo(sessao.id).then(setResumo).catch(() => setResumo(null))
  }, [sessao.id, sessao.resumo])

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Caixa de {dataHora(sessao.aberto_em)}</DialogTitle>
          <DialogDescription>
            Aberto por {sessao.aberto_por_nome ?? '—'}
            {sessao.status === 'fechado' ? ` · fechado em ${dataHora(sessao.fechado_em)} por ${sessao.fechado_por_nome ?? '—'}` : ' · ainda aberto (valores até agora)'}
          </DialogDescription>
        </DialogHeader>

        {!resumo ? <Carregando /> : <TabelaResumoCaixa resumo={resumo} />}

        {sessao.status === 'fechado' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
            <span>Contado: <strong className="tabular-nums">{formatarMoeda(sessao.valor_contado ?? 0)}</strong></span>
            <SeloDiferenca diferenca={sessao.diferenca ?? 0} />
          </div>
        )}
        {(sessao.observacao_abertura || sessao.observacao_fechamento) && (
          <div className="space-y-1 text-sm text-muted-foreground">
            {sessao.observacao_abertura && <p>Abertura: {sessao.observacao_abertura}</p>}
            {sessao.observacao_fechamento && <p>Fechamento: {sessao.observacao_fechamento}</p>}
          </div>
        )}

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Suprimentos e sangrias</p>
          {!movs ? <Carregando /> : movs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum movimento.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {movs.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    <span className={m.tipo === 'sangria' ? 'font-medium text-destructive' : 'font-medium text-success'}>{m.tipo === 'sangria' ? 'Sangria' : 'Suprimento'}</span>
                    {m.motivo && <span className="text-muted-foreground"> · {m.motivo}</span>}
                    <span className="block text-xs text-muted-foreground">{dataHora(m.criado_em)}{m.criado_por_nome ? ` · ${m.criado_por_nome}` : ''}</span>
                  </span>
                  <span className="tabular-nums">{m.tipo === 'sangria' ? '−' : '+'}{formatarMoeda(m.valor)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter>
          {sessao.status === 'fechado' && resumo && (
            <Button variant="outline" onClick={() => imprimirFechamento(loja, sessao, { ...resumo, valor_contado: sessao.valor_contado ?? 0, diferenca: sessao.diferenca ?? 0 }, sessao.observacao_fechamento)}>
              <Printer /> Reimprimir
            </Button>
          )}
          <Button onClick={onFechar}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
