import { describe, expect, it } from 'vitest'
import { permissoesFiscais, podeAcessarPaginaFiscal, SEM_PERMISSAO_FISCAL } from '../permissoes'
import { mesclarPerfil } from '../FiscalProdutos'
import { diasParaVencer, faltasDaConfiguracao } from '../telas/VisaoGeralFiscalPage'
import { periodoDoAtalho } from '../componentes/FiltroPeriodo'
import { limparPerfil, type ConfigFiscal } from '../fiscalService'
import { cpfNotaInvalido } from '../CampoCpfNota'

const ativo = { contratado: true, historico: true }

describe('permissões fiscais', () => {
  it('cliente sem o módulo não vê nada (mesmo administrador)', () => {
    expect(permissoesFiscais('administrador_geral', null, { contratado: false, historico: false })).toEqual(SEM_PERMISSAO_FISCAL)
  })
  it('administrador tem tudo', () => {
    expect(Object.values(permissoesFiscais('administrador_estabelecimento', null, ativo)).every(Boolean)).toBe(true)
  })
  it('operador de caixa emite e acompanha, mas não configura, cancela nem exporta', () => {
    const p = permissoesFiscais('operador', null, ativo)
    expect(p).toMatchObject({ emitir: true, reimprimir: true, verDocumentos: true, verPendencias: true, reprocessar: true })
    expect(p).toMatchObject({ configurar: false, cancelar: false, exportar: false, editarProdutos: false, verPainel: false })
  })
  it('garçom e atendente só emitem e reimprimem; entregador nada', () => {
    expect(permissoesFiscais('operador', 'garcom', ativo)).toMatchObject({ emitir: true, reimprimir: true, verDocumentos: false, configurar: false })
    expect(permissoesFiscais('operador', 'entregador', ativo)).toMatchObject({ emitir: false, reimprimir: false })
  })
  it('módulo desligado: só histórico, sem emissão nem configuração', () => {
    const p = permissoesFiscais('administrador_geral', null, { contratado: false, historico: true })
    expect(p).toMatchObject({ verDocumentos: true, verPainel: true, exportar: true, emitir: false, cancelar: false, configurar: false, verPendencias: false })
  })
  it('páginas do menu', () => {
    const op = permissoesFiscais('operador', null, ativo)
    expect(podeAcessarPaginaFiscal('fiscal-notas', op)).toBe(true)
    expect(podeAcessarPaginaFiscal('fiscal-configuracoes', op)).toBe(false)
    expect(podeAcessarPaginaFiscal('fiscal-inexistente', op)).toBe(false)
  })
})

describe('edição fiscal em lote', () => {
  it('campos vazios não apagam o que o produto já tem', () => {
    expect(mesclarPerfil({ ncm: '21069090', cfop: '5102', cst_icms: '102' }, { cfop: '5405', cst_icms: '', ncm: null })).toEqual({
      ncm: '21069090', cfop: '5405', cst_icms: '102',
    })
  })
  it('limparPerfil guarda só dígitos e números', () => {
    expect(limparPerfil({ ncm: '2106.90.90', cfop: ' 5102 ', aliquota_icms: '17' as unknown as number, gtin: 'sem gtin', unidade_comercial: 'un' })).toMatchObject({
      ncm: '21069090', cfop: '5102', aliquota_icms: 17, gtin: 'SEM GTIN', unidade_comercial: 'UN', cest: null,
    })
  })
})

describe('visão geral', () => {
  it('lista o que falta na configuração', () => {
    expect(faltasDaConfiguracao(null)).toEqual(['configurações fiscais'])
    const c = { cnpj: '11222333000181', razao_social: 'X', inscricao_estadual: '1', crt: 1, logradouro: 'R', municipio: 'M', uf: 'SC', cep: '89000000', codigo_ibge: '4202404', tem_token: true, ambiente: 2, tem_csc_homologacao: false, csc_id_homologacao: null } as unknown as ConfigFiscal
    expect(faltasDaConfiguracao(c)).toEqual(['CSC de homologação'])
  })
  it('dias para vencer o certificado', () => {
    const agora = new Date('2026-12-01T10:00:00')
    expect(diasParaVencer('2026-12-31', agora)).toBe(30)
    expect(diasParaVencer('2026-11-30', agora)).toBeLessThan(0)
    expect(diasParaVencer(null, agora)).toBeNull()
  })
  it('atalhos de período', () => {
    const agora = new Date(2026, 11, 15, 10)
    expect(periodoDoAtalho('mes', agora)).toEqual({ inicio: new Date(2026, 11, 1), fim: new Date(2027, 0, 1) })
    expect(periodoDoAtalho('mes_anterior', agora)).toEqual({ inicio: new Date(2026, 10, 1), fim: new Date(2026, 11, 1) })
    expect(periodoDoAtalho('hoje', agora)).toEqual({ inicio: new Date(2026, 11, 15), fim: new Date(2026, 11, 16) })
  })
})

describe('CPF na nota', () => {
  it('vazio é aceito; inválido não', () => {
    expect(cpfNotaInvalido('')).toBe(false)
    expect(cpfNotaInvalido('529.982.247-25')).toBe(false)
    expect(cpfNotaInvalido('123.456.789-00')).toBe(true)
  })
})
