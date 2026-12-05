/**
 * "CPF/CNPJ na nota" no fechamento da venda (PDV e comandas). Só aparece com
 * o Módulo Fiscal ativo e a opção "Solicitar CPF do consumidor" ligada.
 */

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { textoAjuda, textoErro } from '@/components/ui/estilos'
import { documentoValido } from './fiscalService'
import { useStatusFiscal } from './useStatusFiscal'

export function cpfNotaInvalido(valor: string): boolean {
  const d = valor.replace(/\D/g, '')
  return d.length > 0 && !documentoValido(d)
}

function mascara(valor: string) {
  const d = valor.replace(/\D/g, '').slice(0, 14)
  if (d.length <= 11) {
    return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
  }
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2')
}

export function useMostrarCpfNota(): boolean {
  const s = useStatusFiscal()
  return s.contratado && s.pedir_cpf
}

export function CampoCpfNota({ id, valor, onChange, disabled }: { id: string; valor: string; onChange: (v: string) => void; disabled?: boolean }) {
  const invalido = cpfNotaInvalido(valor)
  return (
    <div>
      <Label htmlFor={id}>CPF/CNPJ na nota (opcional)</Label>
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        value={valor}
        onChange={(e) => onChange(mascara(e.target.value))}
        placeholder="000.000.000-00"
        disabled={disabled}
        aria-invalid={invalido}
        maxLength={18}
      />
      {invalido ? <p className={textoErro + ' mt-1'}>CPF/CNPJ inválido.</p> : <p className={textoAjuda + ' mt-1'}>Sai na NFC-e do consumidor.</p>}
    </div>
  )
}
