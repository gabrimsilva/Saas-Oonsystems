/**
 * Configurações › Delivery (módulo Delivery do Food): entrega e retirada,
 * taxa fixa ou por bairro, pedido mínimo, previsões, bloqueio fora do horário
 * e pausa temporária. O servidor (catalogo-pedidos) aplica as mesmas regras.
 */

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Bike, PauseCircle, Plus, Save, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { InputMoeda } from '@/components/ui/input-moeda'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Alerta, CabecalhoPagina, Carregando } from '@/components/ui/feedback'
import { confirmar } from '@/components/ui/confirmar'
import { AvisoPedidosDesligados } from './AvisoPedidosDesligados'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { formatarMoeda } from '@/utils/formatacao'
import { cn } from '@/lib/utils'
import {
  CONFIG_DELIVERY_PADRAO,
  deliveryService,
  validarConfigDelivery,
  type BairroAtendido,
  type ConfigDelivery,
} from './deliveryService'

const minutosOuNulo = (v: string) => (v.trim() === '' ? null : Math.floor(Number(v)))

export default function ConfiguracoesDeliveryPage() {
  const { estabelecimentoAtual } = useEstabelecimento()
  const [config, setConfig] = useState<ConfigDelivery>(CONFIG_DELIVERY_PADRAO)
  const [bairros, setBairros] = useState<BairroAtendido[]>([])
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [novoBairro, setNovoBairro] = useState({ nome: '', taxa: 0 })

  const carregar = useCallback(async () => {
    try {
      const [c, b] = await Promise.all([deliveryService.obterConfig(), deliveryService.listarBairros()])
      setConfig(c)
      setBairros(b)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    if (!estabelecimentoAtual?.id) return
    setCarregando(true)
    carregar()
  }, [estabelecimentoAtual?.id, carregar])

  const salvar = async (proxima: ConfigDelivery = config) => {
    const erro = validarConfigDelivery(proxima, bairros.filter((b) => b.ativo).length)
    if (erro) return toast.error(erro)
    setSalvando(true)
    try {
      await deliveryService.salvarConfig(proxima)
      setConfig(proxima)
      toast.success('Delivery salvo')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao salvar')
    } finally {
      setSalvando(false)
    }
  }

  const alternarPausa = async () => {
    const proxima = { ...config, pausado: !config.pausado }
    await salvar(proxima)
  }

  const adicionarBairro = async () => {
    if (!novoBairro.nome.trim()) return toast.error('Informe o nome do bairro')
    try {
      await deliveryService.salvarBairro({ nome: novoBairro.nome, taxa: novoBairro.taxa, ativo: true, ordem: (bairros.at(-1)?.ordem ?? 0) + 1 })
      setNovoBairro({ nome: '', taxa: 0 })
      setBairros(await deliveryService.listarBairros())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao salvar o bairro')
    }
  }

  const atualizarBairro = async (b: BairroAtendido) => {
    try {
      await deliveryService.salvarBairro(b)
      setBairros(await deliveryService.listarBairros())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao salvar o bairro')
    }
  }

  const excluirBairro = async (b: BairroAtendido) => {
    if (!(await confirmar({ titulo: `Excluir o bairro "${b.nome}"?`, descricao: 'Pedidos já feitos não mudam.', perigo: true, confirmar: 'Excluir' }))) return
    try {
      await deliveryService.excluirBairro(b.id)
      setBairros(await deliveryService.listarBairros())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao excluir')
    }
  }

  if (carregando) return <div className="p-6"><Carregando /></div>

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Delivery"
        descricao="Entrega e retirada no cardápio: taxa, pedido mínimo, previsão e horário."
        icone={Bike}
        acoes={<Button onClick={() => salvar()} loading={salvando}><Save /> Salvar</Button>}
      />

      <AvisoPedidosDesligados />

      {/* Pausa temporária */}
      <section className={cn('flex flex-wrap items-center gap-3 rounded-xl border p-4', config.pausado ? 'border-warning/40 bg-warning/10' : 'border-border bg-card')}>
        <PauseCircle className={cn('size-6 shrink-0', config.pausado ? 'text-warning-foreground' : 'text-muted-foreground')} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{config.pausado ? 'Pedidos pausados' : 'Recebendo pedidos'}</p>
          <p className="text-sm text-muted-foreground">
            {config.pausado ? 'O cardápio mostra o aviso e não aceita pedidos novos.' : 'Pause quando a cozinha estiver lotada; os pedidos voltam quando você retomar.'}
          </p>
        </div>
        <Button variant={config.pausado ? 'default' : 'outline'} onClick={alternarPausa} loading={salvando}>
          {config.pausado ? 'Retomar pedidos' : 'Pausar pedidos'}
        </Button>
        <div className="w-full">
          <Label htmlFor="msg-pausa" className="text-xs text-muted-foreground">Aviso durante a pausa (opcional)</Label>
          <Input id="msg-pausa" maxLength={200} placeholder="Ex.: Voltamos a receber pedidos às 19h." value={config.mensagem_pausa ?? ''}
            onChange={(e) => setConfig({ ...config, mensagem_pausa: e.target.value })} />
        </div>
      </section>

      {/* Atendimento */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
        <h2 className="text-base font-semibold">Formas de atendimento</h2>
        <Switch checked={config.aceita_entrega} onChange={(v) => setConfig({ ...config, aceita_entrega: v })}
          label="Entrega no endereço" description="O cliente informa o endereço e paga a taxa de entrega." />
        <Switch checked={config.aceita_retirada} onChange={(v) => setConfig({ ...config, aceita_retirada: v })}
          label="Retirada no local" description="Sem taxa e sem endereço." />
        {!config.aceita_entrega && !config.aceita_retirada && (
          <p role="alert" className="text-sm font-medium text-destructive">Deixe ao menos uma forma ligada.</p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="prev-entrega">Previsão de entrega (min)</Label>
            <Input id="prev-entrega" type="number" min={1} max={600} placeholder="Ex.: 45" disabled={!config.aceita_entrega}
              value={config.previsao_entrega_min ?? ''} onChange={(e) => setConfig({ ...config, previsao_entrega_min: minutosOuNulo(e.target.value) })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="prev-retirada">Previsão de retirada (min)</Label>
            <Input id="prev-retirada" type="number" min={1} max={600} placeholder="Ex.: 20" disabled={!config.aceita_retirada}
              value={config.previsao_retirada_min ?? ''} onChange={(e) => setConfig({ ...config, previsao_retirada_min: minutosOuNulo(e.target.value) })} />
          </div>
        </div>
      </section>

      {/* Taxa e mínimo */}
      {config.aceita_entrega && (
        <section className="space-y-4 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
          <h2 className="text-base font-semibold">Taxa de entrega</h2>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de taxa">
            {([['fixa', 'Taxa fixa', 'O mesmo valor para qualquer endereço'], ['bairro', 'Por bairro', 'Só os bairros cadastrados, cada um com sua taxa']] as const).map(([valor, titulo, texto]) => (
              <button key={valor} type="button" role="radio" aria-checked={config.tipo_taxa === valor}
                onClick={() => setConfig({ ...config, tipo_taxa: valor })}
                className={cn('rounded-lg border p-3 text-left text-sm', config.tipo_taxa === valor ? 'border-primary bg-primary/5 ring-1 ring-primary/40' : 'border-border hover:bg-accent')}>
                <span className="block font-medium">{titulo}</span>
                <span className="block text-xs text-muted-foreground">{texto}</span>
              </button>
            ))}
          </div>

          {config.tipo_taxa === 'fixa' ? (
            <div className="max-w-xs space-y-1.5">
              <Label htmlFor="taxa-fixa">Taxa fixa</Label>
              <InputMoeda id="taxa-fixa" value={config.taxa_fixa} onChange={(v) => setConfig({ ...config, taxa_fixa: v })} />
              <p className="text-xs text-muted-foreground">R$ 0,00 = entrega grátis.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">O cliente escolhe o bairro numa lista; bairro fora dela não pode pedir entrega.</p>
              {bairros.length > 0 && (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {bairros.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <span className={cn('min-w-32 flex-1 text-sm font-medium', !b.ativo && 'text-muted-foreground line-through')}>{b.nome}</span>
                      <div className="w-36">
                        <InputMoeda value={b.taxa} onChange={(v) => setBairros(bairros.map((x) => (x.id === b.id ? { ...x, taxa: v } : x)))} aria-label={`Taxa de ${b.nome}`} />
                      </div>
                      <Button size="sm" variant="outline" onClick={() => atualizarBairro(b)}>Salvar</Button>
                      <Button size="sm" variant="ghost" onClick={() => atualizarBairro({ ...b, ativo: !b.ativo })}>{b.ativo ? 'Desativar' : 'Ativar'}</Button>
                      <button type="button" className="rounded p-2 hover:bg-destructive/5" aria-label={`Excluir ${b.nome}`} onClick={() => excluirBairro(b)}>
                        <Trash2 className="size-4 text-destructive" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); adicionarBairro() }}>
                <div className="min-w-40 flex-1 space-y-1.5">
                  <Label htmlFor="novo-bairro">Bairro</Label>
                  <Input id="novo-bairro" maxLength={80} value={novoBairro.nome} placeholder="Ex.: Centro" onChange={(e) => setNovoBairro({ ...novoBairro, nome: e.target.value })} />
                </div>
                <div className="w-36 space-y-1.5">
                  <Label htmlFor="taxa-bairro">Taxa</Label>
                  <InputMoeda id="taxa-bairro" value={novoBairro.taxa} onChange={(v) => setNovoBairro({ ...novoBairro, taxa: v })} />
                </div>
                <Button type="submit" variant="outline"><Plus /> Adicionar</Button>
              </form>
              {bairros.filter((b) => b.ativo).length === 0 && (
                <Alerta tipo="atencao">Sem bairro ativo, ninguém consegue pedir entrega.</Alerta>
              )}
            </div>
          )}

          <div className="max-w-xs space-y-1.5">
            <Label htmlFor="minimo">Pedido mínimo para entrega</Label>
            <InputMoeda id="minimo" placeholder="R$ 0,00 (sem mínimo)" value={config.pedido_minimo_entrega} onChange={(v) => setConfig({ ...config, pedido_minimo_entrega: v })} />
            <p className="text-xs text-muted-foreground">Vale para a soma dos produtos, sem a taxa. Retirada não tem mínimo.</p>
          </div>
        </section>
      )}

      {/* Horário */}
      <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
        <h2 className="text-base font-semibold">Horário de funcionamento</h2>
        <Switch checked={config.bloquear_fora_horario} onChange={(v) => setConfig({ ...config, bloquear_fora_horario: v })}
          label="Não aceitar pedidos fora do horário"
          description="Vale o horário de Brasília. Horários que passam da meia-noite (ex.: 18:00 às 02:00) são respeitados." />
        <p className="text-sm text-muted-foreground">
          Os horários ficam em <Link to="/sistema/configuracoes-horario" className="font-medium text-primary hover:underline">Configurações › Horários</Link>.
          {config.aceita_entrega && config.tipo_taxa === 'fixa' && config.taxa_fixa > 0 && ` Taxa atual: ${formatarMoeda(config.taxa_fixa)}.`}
        </p>
      </section>

      <div className="flex justify-end">
        <Button onClick={() => salvar()} loading={salvando}><Save /> Salvar</Button>
      </div>
    </div>
  )
}
