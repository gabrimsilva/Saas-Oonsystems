/**
 * Entregadores (módulo do Food): cadastro e histórico de entregas.
 * Todos da loja veem e mudam a disponibilidade; só administradores
 * cadastram (o banco garante). O entregador não acessa o sistema.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Bike, Clock, MessageCircle, Plus, Search, Timer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { campoBase } from '@/components/ui/estilos'
import { CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { confirmar } from '@/components/ui/confirmar'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { usePermissoes } from '@/hooks/usePermissoes'
import { formatarTelefone } from '@/utils/formatacao'
import { cn } from '@/lib/utils'
import {
  duracaoMinutos,
  entregadoresService,
  indicadoresEntregas,
  ROTULO_STATUS_ENTREGA,
  type Entrega,
  type Entregador,
  type FiltroEntregas,
} from './entregadoresService'
import { telefoneWhatsApp } from './mensagem'
import { AcoesLinha, classeCelula, classeLinha, SeloAtivo, TabelaCadastro } from '@/features/pizzaria/telas/comum'

const hoje = () => new Date().toISOString().slice(0, 10)
const diasAtras = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—')
const dataCurta = (iso: string) => new Date(iso).toLocaleDateString('pt-BR')

export default function EntregadoresPage() {
  const { estabelecimentoAtual } = useEstabelecimento()
  const { perfil } = usePermissoes()
  const admin = perfil === 'administrador_geral' || perfil === 'administrador_estabelecimento'
  const [lista, setLista] = useState<Entregador[] | null>(null)

  const carregar = useCallback(async () => {
    try {
      setLista(await entregadoresService.listar())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar')
      setLista([])
    }
  }, [])
  useEffect(() => {
    if (estabelecimentoAtual?.id) carregar()
  }, [estabelecimentoAtual?.id, carregar])

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina titulo="Entregadores" descricao="Cadastro, disponibilidade e histórico das entregas." icone={Bike} />
      <Tabs defaultValue="cadastro" className="space-y-4">
        <TabsList>
          <TabsTrigger value="cadastro">Entregadores</TabsTrigger>
          <TabsTrigger value="historico">Histórico de entregas</TabsTrigger>
        </TabsList>
        <TabsContent value="cadastro" className="mt-0">
          <AbaCadastro lista={lista} admin={admin} recarregar={carregar} />
        </TabsContent>
        <TabsContent value="historico" className="mt-0">
          <AbaHistorico entregadores={lista ?? []} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

type Form = Omit<Entregador, 'id' | 'criado_em'> & { id?: string }
const NOVO: Form = { nome: '', whatsapp: '', ativo: true, disponivel: true, observacoes: '' }

function AbaCadastro({ lista, admin, recarregar }: { lista: Entregador[] | null; admin: boolean; recarregar: () => void }) {
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<'ativos' | 'inativos' | 'todos'>('ativos')
  const [form, setForm] = useState<Form | null>(null)
  const [salvando, setSalvando] = useState(false)

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return (lista ?? []).filter((e) =>
      (filtro === 'todos' || e.ativo === (filtro === 'ativos')) &&
      (!termo || e.nome.toLowerCase().includes(termo) || e.whatsapp.includes(termo.replace(/\D/g, '') || '#')),
    )
  }, [lista, busca, filtro])

  const salvar = async () => {
    if (!form) return
    if (!form.nome.trim()) return toast.error('Informe o nome')
    if (!telefoneWhatsApp(form.whatsapp)) return toast.error('Informe o WhatsApp com DDD')
    setSalvando(true)
    try {
      await entregadoresService.salvar(form)
      toast.success(form.id ? 'Entregador salvo' : 'Entregador cadastrado')
      setForm(null)
      recarregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao salvar')
    } finally {
      setSalvando(false)
    }
  }

  const alternarDisponivel = async (e: Entregador) => {
    try {
      await entregadoresService.definirDisponivel(e.id, !e.disponivel)
      recarregar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao alterar')
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input className="pl-9" placeholder="Buscar por nome ou WhatsApp" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar entregador" />
        </div>
        <select className={cn(campoBase, 'h-9 w-auto px-3')} value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)} aria-label="Filtrar por situação">
          <option value="ativos">Ativos</option>
          <option value="inativos">Inativos</option>
          <option value="todos">Todos</option>
        </select>
        {admin && <Button onClick={() => setForm({ ...NOVO })}><Plus /> Novo entregador</Button>}
      </div>

      {!lista ? (
        <TabelaCarregando colunas={5} linhas={3} />
      ) : (
        <TabelaCadastro colunas={[{ titulo: 'Entregador' }, { titulo: 'WhatsApp' }, { titulo: 'Disponível' }, { titulo: 'Situação' }, { titulo: 'Ações', direita: true }]}>
          {visiveis.map((e) => (
            <tr key={e.id} className={classeLinha}>
              <td className={classeCelula}>
                <p className="font-medium">{e.nome}</p>
                <p className="text-xs text-muted-foreground">Desde {dataCurta(e.criado_em)}{e.observacoes ? ` · ${e.observacoes}` : ''}</p>
              </td>
              <td className={classeCelula}>
                <a href={`https://wa.me/${telefoneWhatsApp(e.whatsapp) ?? ''}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  <MessageCircle className="size-3.5" /> {formatarTelefone(e.whatsapp)}
                </a>
              </td>
              <td className={classeCelula}>
                <button type="button" onClick={() => alternarDisponivel(e)} disabled={!e.ativo}
                  className={cn('rounded-full px-2 py-0.5 text-xs font-medium', e.disponivel ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground')}
                  title="Tocar para alternar">
                  {e.disponivel ? 'Disponível' : 'Indisponível'}
                </button>
              </td>
              <td className={classeCelula}><SeloAtivo ativo={e.ativo} /></td>
              <td className={`${classeCelula} text-right`}>
                {admin ? (
                  <AcoesLinha
                    nome={e.nome}
                    ativo={e.ativo}
                    onEditar={() => setForm({ ...e })}
                    onAlternar={async () => {
                      try {
                        await entregadoresService.salvar({ ...e, ativo: !e.ativo })
                        recarregar()
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Erro')
                      }
                    }}
                    onExcluir={async () => {
                      if (!(await confirmar({ titulo: `Excluir "${e.nome}"?`, descricao: 'Com entregas no histórico não é possível: desative.', perigo: true, confirmar: 'Excluir' }))) return
                      try {
                        await entregadoresService.excluir(e.id)
                        recarregar()
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Erro ao excluir')
                      }
                    }}
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">—</span>
                )}
              </td>
            </tr>
          ))}
          {visiveis.length === 0 && (
            <tr>
              <td colSpan={5}>
                <EstadoVazio icone={Bike} titulo={(lista ?? []).length ? 'Nenhum entregador neste filtro' : 'Nenhum entregador cadastrado'}
                  descricao="O entregador não precisa de acesso ao sistema: recebe os pedidos pelo WhatsApp." />
              </td>
            </tr>
          )}
        </TabelaCadastro>
      )}

      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Editar entregador' : 'Novo entregador'}</DialogTitle>
            <DialogDescription>Os pedidos são enviados para este WhatsApp (você confirma o envio).</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="ent-nome">Nome completo *</Label>
                <Input id="ent-nome" maxLength={100} autoFocus value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ent-whats">WhatsApp *</Label>
                <Input id="ent-whats" type="tel" inputMode="tel" placeholder="(41) 99999-9999" maxLength={16}
                  value={formatarTelefone(form.whatsapp)} onChange={(e) => setForm({ ...form, whatsapp: e.target.value.replace(/\D/g, '') })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ent-obs">Observações</Label>
                <Textarea id="ent-obs" rows={2} maxLength={500} value={form.observacoes ?? ''} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} />
              </div>
              <Switch checked={form.disponivel} onChange={(v) => setForm({ ...form, disponivel: v })} label="Disponível" description="Marcação do dia; não limita quantos pedidos ele leva." />
              <Switch checked={form.ativo} onChange={(v) => setForm({ ...form, ativo: v })} label="Ativo" description="Inativo não aparece para novos pedidos; o histórico fica." />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Cancelar</Button>
            <Button onClick={salvar} loading={salvando}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function AbaHistorico({ entregadores }: { entregadores: Entregador[] }) {
  const [filtro, setFiltro] = useState<FiltroEntregas>({ de: diasAtras(6), ate: hoje(), entregadorId: '', bairro: '', status: '' })
  const [lista, setLista] = useState<Entrega[] | null>(null)

  useEffect(() => {
    let ativo = true
    setLista(null)
    entregadoresService
      .historico(filtro)
      .then((l) => ativo && setLista(l))
      .catch((e) => {
        toast.error(e instanceof Error ? e.message : 'Erro ao carregar')
        if (ativo) setLista([])
      })
    return () => { ativo = false }
  }, [filtro])

  const ind = useMemo(() => indicadoresEntregas(lista ?? []), [lista])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-xs text-muted-foreground">De
          <input type="date" className={cn(campoBase, 'block h-9 px-3')} value={filtro.de} onChange={(e) => setFiltro({ ...filtro, de: e.target.value })} />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">Até
          <input type="date" className={cn(campoBase, 'block h-9 px-3')} value={filtro.ate} onChange={(e) => setFiltro({ ...filtro, ate: e.target.value })} />
        </label>
        <select className={cn(campoBase, 'h-9 w-auto px-3')} value={filtro.entregadorId} onChange={(e) => setFiltro({ ...filtro, entregadorId: e.target.value })} aria-label="Entregador">
          <option value="">Todos os entregadores</option>
          {entregadores.map((e) => <option key={e.id} value={e.id}>{e.nome}{e.ativo ? '' : ' (inativo)'}</option>)}
        </select>
        <Input className="w-40" placeholder="Bairro" value={filtro.bairro} onChange={(e) => setFiltro({ ...filtro, bairro: e.target.value })} aria-label="Bairro" />
        <select className={cn(campoBase, 'h-9 w-auto px-3')} value={filtro.status} onChange={(e) => setFiltro({ ...filtro, status: e.target.value as FiltroEntregas['status'] })} aria-label="Situação">
          <option value="">Todas as situações</option>
          {(Object.keys(ROTULO_STATUS_ENTREGA) as Array<keyof typeof ROTULO_STATUS_ENTREGA>).map((s) => <option key={s} value={s}>{ROTULO_STATUS_ENTREGA[s]}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador titulo="Entregas concluídas" valor={String(ind.concluidas)} icone={Bike} />
        <Indicador titulo="Em andamento" valor={String(ind.andamento)} icone={Clock} />
        <Indicador titulo="Tempo médio" valor={ind.mediaMinutos === null ? '—' : `${ind.mediaMinutos} min`} icone={Timer} ajuda="Da saída à conclusão" />
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Por entregador</p>
          <ul className="mt-1 space-y-0.5 text-sm">
            {ind.porEntregador.slice(0, 4).map((p) => <li key={p.nome} className="flex justify-between gap-2"><span className="truncate">{p.nome}</span><strong className="tabular-nums">{p.qtd}</strong></li>)}
            {ind.porEntregador.length === 0 && <li className="text-muted-foreground">—</li>}
          </ul>
        </div>
      </div>

      {!lista ? (
        <TabelaCarregando colunas={8} linhas={4} />
      ) : (
        <TabelaCadastro colunas={[{ titulo: 'Pedido' }, { titulo: 'Entregador' }, { titulo: 'Bairro' }, { titulo: 'Data' }, { titulo: 'Atribuição' }, { titulo: 'Saída' }, { titulo: 'Conclusão' }, { titulo: 'Tempo' }, { titulo: 'Situação' }]}>
          {lista.map((e) => {
            const dur = duracaoMinutos(e)
            return (
              <tr key={e.id} className={classeLinha}>
                <td className={`${classeCelula} font-mono text-xs`}>#{e.codigo_pedido ?? '—'}</td>
                <td className={classeCelula}>{e.entregador_nome ?? <span className="text-muted-foreground">Sem entregador</span>}</td>
                <td className={classeCelula}>{e.bairro ?? '—'}</td>
                <td className={classeCelula}>{dataCurta(e.criado_em)}</td>
                <td className={`${classeCelula} tabular-nums`}>{hora(e.atribuido_em)}</td>
                <td className={`${classeCelula} tabular-nums`}>{hora(e.saiu_em)}</td>
                <td className={`${classeCelula} tabular-nums`}>{hora(e.concluido_em)}</td>
                <td className={`${classeCelula} tabular-nums`}>{dur === null ? '—' : `${dur} min`}</td>
                <td className={classeCelula}>
                  <span className={cn('rounded-full px-2 py-0.5 text-xs', e.status === 'concluida' ? 'bg-success/10 text-success' : e.status === 'cancelada' ? 'bg-muted text-muted-foreground' : 'bg-info/10 text-info')}>
                    {ROTULO_STATUS_ENTREGA[e.status]}
                  </span>
                </td>
              </tr>
            )
          })}
          {lista.length === 0 && (
            <tr><td colSpan={9}><EstadoVazio icone={Bike} titulo="Nenhuma entrega neste período" /></td></tr>
          )}
        </TabelaCadastro>
      )}
    </div>
  )
}

function Indicador({ titulo, valor, icone: Icone, ajuda }: { titulo: string; valor: string; icone: typeof Bike; ajuda?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icone className="size-3.5" /> {titulo}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{valor}</p>
      {ajuda && <p className="text-xs text-muted-foreground">{ajuda}</p>}
    </div>
  )
}
