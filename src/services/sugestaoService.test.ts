import { describe, expect, it } from 'vitest'
import { filtrarSugestoes, ordenarSugestoes, validarAnexo, type Sugestao } from './sugestaoService'
import { contarPorStatus, statusDoFiltro } from '@/components/sugestoes/comum'

const base: Sugestao = {
  id: '1', numero: 1, tenant_id: 't1', estabelecimento_id: null, autor_id: null, autor_nome: 'Ana',
  titulo: 'Filtro no PDV', descricao: 'Quero filtrar', categoria: 'melhoria', urgencia: 'media', status: 'aberto',
  anexos: [], devolutiva: null, devolutiva_em: null, justificativa_cancelamento: null, resposta_nao_lida: false, mensagem_cliente_nao_lida: false,
  status_em: '2026-12-01T12:00:00Z', criado_em: '2026-12-01T12:00:00Z', atualizado_em: '2026-12-01T12:00:00Z',
}
const s = (p: Partial<Sugestao>): Sugestao => ({ ...base, ...p })

const lista = [
  s({ id: 'a', numero: 1, status: 'aberto', urgencia: 'baixa', criado_em: '2026-11-20T15:00:00Z' }),
  s({ id: 'b', numero: 2, status: 'pendente', urgencia: 'urgente', categoria: 'problema', tenant_id: 't2', criado_em: '2026-11-25T15:00:00Z' }),
  s({ id: 'c', numero: 3, status: 'concluido', urgencia: 'alta', criado_em: '2026-12-01T15:00:00Z', titulo: 'Relatório' }),
  s({ id: 'd', numero: 4, status: 'cancelado', urgencia: 'media', criado_em: '2026-12-02T15:00:00Z' }),
]

describe('caixa de sugestões', () => {
  it('"Em aberto" junta aberto e pendente', () => {
    const ids = filtrarSugestoes(lista, { status: statusDoFiltro('em_aberto') }).map((x) => x.id)
    expect(ids).toEqual(['a', 'b'])
  })

  it('filtra por cliente, categoria, urgência e período', () => {
    expect(filtrarSugestoes(lista, { tenantId: 't2' }).map((x) => x.id)).toEqual(['b'])
    expect(filtrarSugestoes(lista, { categoria: 'problema' }).map((x) => x.id)).toEqual(['b'])
    expect(filtrarSugestoes(lista, { urgencia: 'alta' }).map((x) => x.id)).toEqual(['c'])
    expect(filtrarSugestoes(lista, { de: '2026-11-25', ate: '2026-12-01' }).map((x) => x.id)).toEqual(['b', 'c'])
  })

  it('busca por título e número', () => {
    expect(filtrarSugestoes(lista, {}, 'relat').map((x) => x.id)).toEqual(['c'])
    expect(filtrarSugestoes(lista, {}, '#4').map((x) => x.id)).toEqual(['d'])
  })

  it('ordena por urgência e por data', () => {
    expect(ordenarSugestoes(lista, 'urgencia').map((x) => x.id)).toEqual(['b', 'c', 'd', 'a'])
    expect(ordenarSugestoes(lista, 'recentes').map((x) => x.id)).toEqual(['d', 'c', 'b', 'a'])
    expect(ordenarSugestoes(lista, 'antigas').map((x) => x.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('conta por status', () => {
    const c = contarPorStatus(lista)
    expect(c).toMatchObject({ em_aberto: 2, aberto: 1, pendente: 1, concluido: 1, cancelado: 1, todas: 4 })
  })

  it('recusa anexo de tipo não aceito ou maior que 10 MB', () => {
    expect(validarAnexo(new File(['x'], 'a.png', { type: 'image/png' }))).toBeNull()
    expect(validarAnexo(new File(['x'], 'a.exe', { type: 'application/x-msdownload' }))).toMatch(/não aceito/)
    const grande = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'b.pdf', { type: 'application/pdf' })
    expect(validarAnexo(grande)).toMatch(/10 MB/)
  })
})
