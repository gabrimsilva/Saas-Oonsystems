/**
 * Fiscal › Visão geral: indicadores calculados só dos documentos fiscais
 * registrados (nunca do faturamento comercial), situação da integração e do
 * certificado e alertas do que impede a emissão.
 */

import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Ban, CheckCircle2, Clock, FileCheck2, Gauge, PlugZap, ShieldCheck, XCircle } from 'lucide-react'
import { Alerta, CabecalhoPagina, Carregando } from '@/components/ui/feedback'
import { CartaoIndicador, TituloSecao } from '@/components/ui/indicador'
import { Button } from '@/components/ui/button'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { usePermissoes } from '@/hooks/usePermissoes'
import { produtoService } from '@/services'
import { formatarMoeda } from '@/utils/formatacao'
import { fiscalService, pendenciasDoPerfil, type ConfigFiscal, type EventoFiscal, type ResumoFiscal } from '../fiscalService'
import { FiltroPeriodo, SeletorAmbiente, periodoDoAtalho, type Periodo } from '../componentes/FiltroPeriodo'

const RESUMO_VAZIO: ResumoFiscal = { total: 0, autorizadas: 0, rejeitadas: 0, canceladas: 0, pendentes: 0, valor_autorizado: 0, valor_cancelado: 0 }

/** Dias até o vencimento do certificado (negativo = vencido). */
export function diasParaVencer(validade: string | null, agora = new Date()): number | null {
  if (!validade) return null
  const fim = new Date(`${validade}T23:59:59`)
  return Math.floor((fim.getTime() - agora.getTime()) / 86_400_000)
}

/** O que falta na configuração para emitir. */
export function faltasDaConfiguracao(c: ConfigFiscal | null): string[] {
  if (!c) return ['configurações fiscais']
  const f: string[] = []
  if (!c.cnpj) f.push('CNPJ')
  if (!c.razao_social) f.push('razão social')
  if (!c.inscricao_estadual) f.push('inscrição estadual')
  if (!c.crt) f.push('regime tributário')
  if (!c.logradouro || !c.municipio || !c.uf || !c.cep) f.push('endereço')
  if (!c.codigo_ibge) f.push('código IBGE do município')
  if (!c.tem_token) f.push('integração com a Brasil NFe')
  if (c.ambiente === 2 && (!c.tem_csc_homologacao || !c.csc_id_homologacao)) f.push('CSC de homologação')
  if (c.ambiente === 1 && (!c.tem_csc_producao || !c.csc_id_producao)) f.push('CSC de produção')
  return f
}

export default function VisaoGeralFiscalPage() {
  const navigate = useNavigate()
  const { estabelecimentoAtual } = useEstabelecimento()
  const { fiscal, statusFiscal } = usePermissoes()
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho('mes'))
  const [ambiente, setAmbiente] = useState<1 | 2>(statusFiscal.ambiente)
  const [resumo, setResumo] = useState<ResumoFiscal>(RESUMO_VAZIO)
  const [config, setConfig] = useState<ConfigFiscal | null>(null)
  const [eventos, setEventos] = useState<EventoFiscal[]>([])
  const [semFiscal, setSemFiscal] = useState<number | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro(null)
    try {
      const [r, c, ev] = await Promise.all([
        fiscalService.resumo(periodo.inicio, periodo.fim, ambiente),
        fiscalService.config(),
        fiscalService.eventosRecentes(8),
      ])
      setResumo(r ?? RESUMO_VAZIO)
      setConfig(c)
      setEventos(ev)
      if (c?.crt) {
        const [produtos, mapa] = await Promise.all([produtoService.buscarTodos(), fiscalService.produtosFiscais()])
        const ativos = produtos.filter((p) => p.ativo !== false)
        setSemFiscal(ativos.filter((p) => pendenciasDoPerfil(mapa[p.id] ?? null, c.crt!).length > 0).length)
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível carregar a visão geral.')
    } finally {
      setCarregando(false)
    }
  }, [periodo, ambiente])

  useEffect(() => {
    void carregar()
  }, [carregar, estabelecimentoAtual?.id])

  const faltas = faltasDaConfiguracao(config)
  const dias = diasParaVencer(config?.certificado_validade ?? null)

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Visão geral fiscal"
        descricao={`NFC-e de ${estabelecimentoAtual?.nome ?? 'estabelecimento'} · valores somente de documentos fiscais.`}
        icone={Gauge}
      />

      {!statusFiscal.contratado && (
        <Alerta tipo="atencao" titulo="Módulo Fiscal desativado">
          Novas emissões estão bloqueadas. O histórico de notas continua disponível para consulta.
        </Alerta>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <FiltroPeriodo valor={periodo} onChange={setPeriodo} idBase="vg" />
        <SeletorAmbiente valor={ambiente} onChange={setAmbiente} id="vg-ambiente" />
      </div>

      {erro && <Alerta tipo="erro">{erro}</Alerta>}

      {/* Alertas */}
      <div className="space-y-2">
        {statusFiscal.contratado && faltas.length > 0 && (
          <Alerta tipo="atencao" titulo="Configurações fiscais incompletas"
            acao={fiscal.configurar ? <Button size="sm" variant="outline" onClick={() => navigate('/sistema/fiscal-configuracoes')}>Configurar</Button> : undefined}>
            Falta: {faltas.join(', ')}.
          </Alerta>
        )}
        {dias !== null && dias < 0 && <Alerta tipo="erro" titulo="Certificado digital vencido">Nenhuma NFC-e será autorizada até a troca do certificado.</Alerta>}
        {dias !== null && dias >= 0 && dias <= 30 && <Alerta tipo="atencao" titulo="Certificado perto do vencimento">Vence em {dias} dia{dias === 1 ? '' : 's'}. Providencie a renovação.</Alerta>}
        {config?.integracao_status === 'erro' && <Alerta tipo="erro" titulo="Falha na comunicação com a Brasil NFe">{config.ultima_mensagem}</Alerta>}
        {!!semFiscal && (
          <Alerta tipo="atencao" titulo={`${semFiscal} produto${semFiscal > 1 ? 's' : ''} sem informações fiscais obrigatórias`}
            acao={fiscal.editarProdutos ? <Button size="sm" variant="outline" onClick={() => navigate('/sistema/produtos')}>Ver produtos</Button> : undefined}>
            Vendas com esses produtos ficam pendentes até o cadastro ser completado.
          </Alerta>
        )}
        {resumo.pendentes + resumo.rejeitadas > 0 && (
          <Alerta tipo="atencao" titulo="Documentos pendentes de regularização"
            acao={fiscal.verPendencias ? <Button size="sm" variant="outline" onClick={() => navigate('/sistema/fiscal-pendencias')}>Ver pendências</Button> : undefined}>
            {resumo.pendentes} pendente{resumo.pendentes === 1 ? '' : 's'} e {resumo.rejeitadas} rejeitada{resumo.rejeitadas === 1 ? '' : 's'} no período.
          </Alerta>
        )}
      </div>

      {carregando ? (
        <Carregando texto="Carregando indicadores" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <CartaoIndicador titulo="Autorizadas" valor={resumo.autorizadas} icone={CheckCircle2} tom="sucesso" colorirValor />
            <CartaoIndicador titulo="Pendentes" valor={resumo.pendentes} icone={Clock} tom="atencao" />
            <CartaoIndicador titulo="Rejeitadas" valor={resumo.rejeitadas} icone={XCircle} tom="perigo" colorirValor />
            <CartaoIndicador titulo="Canceladas" valor={resumo.canceladas} icone={Ban} tom="neutro" />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <CartaoIndicador titulo="Valor autorizado" valor={formatarMoeda(resumo.valor_autorizado)} icone={FileCheck2} tom="primario" />
            <CartaoIndicador titulo="Valor cancelado" valor={formatarMoeda(resumo.valor_cancelado)} icone={Ban} tom="neutro" />
            <CartaoIndicador titulo="Emissões no período" valor={resumo.total} descricao="Todas as tentativas registradas" icone={Gauge} tom="info" />
          </div>
        </>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <TituloSecao icone={PlugZap}>Integração Brasil NFe</TituloSecao>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Situação</dt>
              <dd className="font-medium">{config?.integracao_status === 'configurada' ? 'Conectada' : config?.integracao_status === 'erro' ? 'Com erro' : 'Não configurada'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Ambiente em uso</dt>
              <dd>{config?.ambiente === 1 && config.producao_liberada ? 'Produção' : 'Homologação'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Última comunicação</dt>
              <dd>{config?.ultima_comunicacao ? new Date(config.ultima_comunicacao).toLocaleString('pt-BR') : '—'}</dd></div>
          </dl>
        </section>
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <TituloSecao icone={ShieldCheck}>Certificado digital</TituloSecao>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Validade</dt>
              <dd className="font-medium">{config?.certificado_validade ? new Date(`${config.certificado_validade}T12:00:00`).toLocaleDateString('pt-BR') : 'Não informado'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Situação</dt>
              <dd>{dias === null ? '—' : dias < 0 ? 'Vencido' : dias <= 30 ? `Vence em ${dias} dias` : 'Válido'}</dd></div>
            {config?.certificado_titular && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Titular</dt><dd>{config.certificado_titular}</dd></div>}
          </dl>
        </section>
      </div>

      {eventos.length > 0 && (
        <section className="space-y-2 rounded-xl border border-border bg-card p-4">
          <TituloSecao>Últimos eventos</TituloSecao>
          <ul className="divide-y divide-border text-sm">
            {eventos.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span className={e.sucesso === false ? 'text-destructive' : undefined}>{e.mensagem ?? e.tipo}</span>
                <span className="text-xs text-muted-foreground">{new Date(e.criado_em).toLocaleString('pt-BR')}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
