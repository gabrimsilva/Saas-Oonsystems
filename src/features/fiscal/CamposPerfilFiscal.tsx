/**
 * Campos de informações fiscais (produto, perfil de pizza/combo, edição em
 * lote). Mostra só o que vale para o regime da loja e nunca preenche
 * classificação ou alíquota sozinho: os valores vêm da loja/contabilidade.
 */

import { useEffect, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alerta } from '@/components/ui/feedback'
import { textoAjuda } from '@/components/ui/estilos'
import { cn } from '@/lib/utils'
import { fiscalService, pendenciasDoPerfil, type PerfilFiscal } from './fiscalService'

export const ORIGENS = [
  { valor: 0, rotulo: '0 — Nacional' },
  { valor: 1, rotulo: '1 — Estrangeira, importação direta' },
  { valor: 2, rotulo: '2 — Estrangeira, adquirida no mercado interno' },
  { valor: 3, rotulo: '3 — Nacional, conteúdo de importação entre 40% e 70%' },
  { valor: 4, rotulo: '4 — Nacional, processos produtivos básicos' },
  { valor: 5, rotulo: '5 — Nacional, conteúdo de importação até 40%' },
  { valor: 6, rotulo: '6 — Estrangeira, importação direta sem similar (CAMEX)' },
  { valor: 7, rotulo: '7 — Estrangeira, mercado interno sem similar (CAMEX)' },
  { valor: 8, rotulo: '8 — Nacional, conteúdo de importação acima de 70%' },
]

const CSOSN = [
  { valor: '102', rotulo: '102 — Tributada pelo Simples sem permissão de crédito' },
  { valor: '103', rotulo: '103 — Isenção do ICMS no Simples para faixa de receita' },
  { valor: '300', rotulo: '300 — Imune' },
  { valor: '400', rotulo: '400 — Não tributada pelo Simples' },
  { valor: '500', rotulo: '500 — ICMS cobrado anteriormente por ST' },
  { valor: '900', rotulo: '900 — Outros' },
]
const CST_ICMS = [
  { valor: '00', rotulo: '00 — Tributada integralmente' },
  { valor: '40', rotulo: '40 — Isenta' },
  { valor: '41', rotulo: '41 — Não tributada' },
  { valor: '60', rotulo: '60 — ICMS cobrado anteriormente por ST' },
]

/** Regime tributário da loja (CRT), lido da configuração fiscal. */
export function useCrtFiscal(): 1 | 2 | 3 | 4 | null {
  const [crt, setCrt] = useState<1 | 2 | 3 | 4 | null>(null)
  useEffect(() => {
    let ativo = true
    fiscalService.config().then((c) => ativo && setCrt(c?.crt ?? null)).catch(() => undefined)
    return () => {
      ativo = false
    }
  }, [])
  return crt
}

const selectClasse =
  'h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-50'

interface Props {
  valor: PerfilFiscal
  onChange: (v: PerfilFiscal) => void
  crt: 1 | 2 | 3 | 4 | null
  idBase: string
  disabled?: boolean
  /** Edição em lote: campos vazios não alteram nada, sem lista de pendências */
  emLote?: boolean
}

export function CamposPerfilFiscal({ valor, onChange, crt, idBase, disabled, emLote }: Props) {
  const simples = crt === 1 || crt === 4
  const comRegra = !!(valor.codigo_tributacao ?? '').trim()
  const set = <K extends keyof PerfilFiscal>(k: K, v: PerfilFiscal[K]) => onChange({ ...valor, [k]: v })
  const txt = (k: keyof PerfilFiscal) => (valor[k] == null ? '' : String(valor[k]))
  const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))
  const id = (k: string) => `${idBase}-${k}`
  const pendencias = !emLote && crt ? pendenciasDoPerfil(valor, crt) : []

  const campo = (k: keyof PerfilFiscal, rotulo: string, extra: { ajuda?: string; placeholder?: string; numero?: boolean; max?: number; className?: string } = {}) => (
    <div className={cn('space-y-1.5', extra.className)}>
      <Label htmlFor={id(k)}>{rotulo}</Label>
      <Input
        id={id(k)}
        value={txt(k)}
        inputMode={extra.numero ? 'decimal' : undefined}
        maxLength={extra.max}
        placeholder={extra.placeholder}
        disabled={disabled}
        onChange={(e) => set(k, (extra.numero ? num(e.target.value) : e.target.value) as never)}
      />
      {extra.ajuda && <p className={textoAjuda}>{extra.ajuda}</p>}
    </div>
  )

  return (
    <div className="space-y-4">
      {!crt && !emLote && (
        <Alerta tipo="atencao">Informe o regime tributário em Fiscal › Configurações para ver os campos certos de ICMS.</Alerta>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {campo('ncm', 'NCM', { placeholder: '8 dígitos', max: 10, ajuda: 'Classificação da mercadoria (contabilidade).' })}
        {campo('cfop', 'CFOP', { placeholder: 'Ex.: 5102', max: 4 })}
        {campo('cest', 'CEST', { placeholder: '7 dígitos', max: 9, ajuda: 'Obrigatório com substituição tributária.' })}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={id('origem')}>Origem da mercadoria</Label>
          <select id={id('origem')} className={selectClasse} disabled={disabled} value={valor.origem ?? ''} onChange={(e) => set('origem', e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">{emLote ? 'Não alterar' : 'Selecione'}</option>
            {ORIGENS.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
          </select>
        </div>
        {campo('gtin', 'GTIN/EAN', { placeholder: 'Código de barras ou SEM GTIN', max: 14 })}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {campo('unidade_comercial', 'Unidade comercial', { placeholder: 'UN', max: 6 })}
        {campo('unidade_tributavel', 'Unidade tributável', { placeholder: 'Igual à comercial', max: 6 })}
        {campo('fator_conversao', 'Fator de conversão', { placeholder: '1', numero: true, ajuda: 'Só quando as unidades forem diferentes.' })}
      </div>

      <div className="rounded-lg border border-border p-3 space-y-3">
        {campo('codigo_tributacao', 'Regra de tributação da Brasil NFe (opcional)', {
          max: 40,
          placeholder: 'Código cadastrado no painel da Brasil NFe',
          ajuda: 'Quando informada, a Brasil NFe aplica CFOP, CST e alíquotas da regra. Os campos abaixo deixam de ser usados.',
        })}
      </div>

      {!comRegra && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={id('cst_icms')}>{simples ? 'CSOSN (Simples Nacional)' : crt ? 'CST do ICMS' : 'CST/CSOSN do ICMS'}</Label>
              <select id={id('cst_icms')} className={selectClasse} disabled={disabled} value={valor.cst_icms ?? ''} onChange={(e) => set('cst_icms', e.target.value || null)}>
                <option value="">{emLote ? 'Não alterar' : 'Selecione'}</option>
                {(simples ? CSOSN : crt ? CST_ICMS : [...CSOSN, ...CST_ICMS]).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
              </select>
              <p className={textoAjuda}>Outros códigos (redução de base, crédito do Simples) exigem regra de tributação.</p>
            </div>
            {!simples && valor.cst_icms === '00' && campo('aliquota_icms', 'Alíquota ICMS (%)', { numero: true, placeholder: 'Ex.: 17' })}
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            {campo('cst_pis', 'CST do PIS', { max: 2, placeholder: 'Ex.: 49' })}
            {campo('aliquota_pis', 'Alíquota PIS (%)', { numero: true, placeholder: '0' })}
            {campo('cst_cofins', 'CST da COFINS', { max: 2, placeholder: 'Ex.: 49' })}
            {campo('aliquota_cofins', 'Alíquota COFINS (%)', { numero: true, placeholder: '0' })}
          </div>
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {campo('codigo_beneficio', 'Benefício fiscal (cBenef)', { max: 10, ajuda: 'Só se a UF exigir.' })}
        {campo('ibscbs_classificacao', 'Classificação IBS/CBS', { max: 6, ajuda: 'Reforma tributária, conforme a vigência.' })}
        {campo('informacao_adicional', 'Informação adicional', { max: 500 })}
      </div>

      {pendencias.length > 0 && (
        <Alerta tipo="atencao" titulo="Faltam informações para emitir NFC-e">
          {pendencias.join(', ')}
        </Alerta>
      )}
    </div>
  )
}
