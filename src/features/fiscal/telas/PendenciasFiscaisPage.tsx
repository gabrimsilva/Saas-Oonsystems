/**
 * Fiscal › Pendências: notas rejeitadas, com cadastro incompleto ou com
 * falha de comunicação. Falhas passageiras são reenviadas sozinhas (até 5
 * vezes); rejeições da SEFAZ e cadastro incompleto pedem correção e
 * "Regularizar". Antes de reenviar após falha de comunicação, o servidor
 * consulta a nota anterior (não duplica).
 */

import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { FileWarning, RotateCcw, Search } from 'lucide-react'
import { Alerta, CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { Button } from '@/components/ui/button'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { usePermissoes } from '@/hooks/usePermissoes'
import { formatarMoeda } from '@/utils/formatacao'
import { ehCadastroIncompleto, fiscalService, type DocumentoFiscal } from '../fiscalService'
import { DetalhesNotaModal } from '../componentes/DetalhesNotaModal'
import { SeloAmbiente, StatusNota } from '../componentes/StatusNota'

export default function PendenciasFiscaisPage() {
  const navigate = useNavigate()
  const { estabelecimentoAtual } = useEstabelecimento()
  const { fiscal } = usePermissoes()
  const [docs, setDocs] = useState<DocumentoFiscal[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aberto, setAberto] = useState<DocumentoFiscal | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro(null)
    try {
      setDocs(await fiscalService.pendencias())
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar pendências.')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar, estabelecimentoAtual?.id])

  const substituir = (novo: DocumentoFiscal | null | undefined) => {
    if (!novo) return
    setDocs((lista) =>
      ['autorizada', 'cancelada'].includes(novo.status) ? lista.filter((d) => d.id !== novo.id) : lista.map((d) => (d.id === novo.id ? novo : d)),
    )
  }

  const acao = async (d: DocumentoFiscal, tipo: 'consultar' | 'reprocessar') => {
    setOcupado(`${tipo}:${d.id}`)
    try {
      if (tipo === 'consultar') {
        const r = await fiscalService.consultar(d.id)
        substituir(r.documento)
        toast(r.encontrada ? `Situação: ${r.documento.mensagem ?? r.documento.status}` : r.mensagem ?? 'Nota não encontrada.')
      } else {
        const r = await fiscalService.reprocessar(d.id)
        substituir(r.documento)
        if (r.pendencias?.length) toast.error(`Ainda faltam informações: ${r.pendencias.join(' · ')}`)
        else if (r.documento?.status === 'autorizada') toast.success('NFC-e autorizada.')
        else toast(r.documento?.mensagem ?? r.erro ?? 'Reenvio concluído.')
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível concluir.')
    } finally {
      setOcupado(null)
    }
  }

  const incompletas = docs.filter(ehCadastroIncompleto).length

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Pendências fiscais"
        descricao="Vendas registradas cuja NFC-e ainda não foi autorizada."
        icone={FileWarning}
        acoes={<Button variant="outline" onClick={() => void carregar()}>Atualizar</Button>}
      />

      <Alerta tipo="info">
        Falhas de comunicação são reenviadas automaticamente até 5 vezes. Rejeições da SEFAZ e cadastros incompletos precisam de correção: ajuste o cadastro e clique em Regularizar.
      </Alerta>
      {incompletas > 0 && fiscal.editarProdutos && (
        <Alerta tipo="atencao" titulo={`${incompletas} nota${incompletas > 1 ? 's' : ''} com cadastro fiscal incompleto`}
          acao={<div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => navigate('/sistema/produtos')}>Produtos</Button><Button size="sm" variant="outline" onClick={() => navigate('/sistema/fiscal-configuracoes')}>Configurações</Button></div>}>
          Complete as informações indicadas em cada nota.
        </Alerta>
      )}
      {erro && <Alerta tipo="erro">{erro}</Alerta>}

      {carregando ? (
        <TabelaCarregando colunas={7} />
      ) : docs.length === 0 ? (
        <EstadoVazio icone={FileWarning} titulo="Nenhuma pendência" descricao="Todas as vendas com NFC-e estão autorizadas." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Venda</th>
                <th className="px-3 py-2">Valor</th>
                <th className="px-3 py-2">Situação</th>
                <th className="px-3 py-2">Código</th>
                <th className="px-3 py-2">Mensagem</th>
                <th className="px-3 py-2">Tentativas</th>
                <th className="px-3 py-2">Última tentativa</th>
                <th className="px-3 py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="border-t border-border align-top">
                  <td className="px-3 py-2">
                    <p>{d.origem_numero ?? '—'}</p>
                    <p className="text-xs text-muted-foreground">{new Date(d.criado_em).toLocaleString('pt-BR')}</p>
                    <SeloAmbiente ambiente={d.ambiente} />
                  </td>
                  <td className="px-3 py-2 tabular-nums">{formatarMoeda(d.valor_total)}</td>
                  <td className="px-3 py-2"><StatusNota documento={d} /></td>
                  <td className="px-3 py-2 tabular-nums">{d.codigo_sefaz ?? '—'}</td>
                  <td className="max-w-sm px-3 py-2 text-xs">{d.mensagem ?? '—'}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {d.tentativas}
                    {d.status === 'erro_comunicacao' && d.proxima_tentativa_em && (
                      <p className="text-xs text-muted-foreground">próxima {new Date(d.proxima_tentativa_em).toLocaleTimeString('pt-BR')}</p>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-xs">{d.ultima_tentativa_em ? new Date(d.ultima_tentativa_em).toLocaleString('pt-BR') : '—'}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap justify-end gap-1">
                      {!ehCadastroIncompleto(d) && (
                        <Button size="sm" variant="ghost" loading={ocupado === `consultar:${d.id}`} onClick={() => acao(d, 'consultar')}><Search /> Consultar</Button>
                      )}
                      {fiscal.reprocessar && (
                        <Button size="sm" loading={ocupado === `reprocessar:${d.id}`} onClick={() => acao(d, 'reprocessar')}><RotateCcw /> Regularizar</Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => setAberto(d)}>Histórico</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <DetalhesNotaModal
        documento={aberto}
        onFechar={() => setAberto(null)}
        onAtualizado={(n) => {
          substituir(n)
          setAberto(n)
        }}
      />
    </div>
  )
}
