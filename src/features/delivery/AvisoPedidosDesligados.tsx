import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alerta } from '@/components/ui/feedback'
import { lojaOnlineService } from '@/services/lojaOnlineService'
import { useModalidade } from '@/features/modalidade/useModalidade'

/**
 * Delivery e horários só valem com "Receber pedidos pelo cardápio" ligado
 * (Configurações › Pagamentos › Loja online). Avisa quando está desligado.
 */
export function AvisoPedidosDesligados({ className }: { className?: string }) {
  const [desligado, setDesligado] = useState(false)
  const { recursos } = useModalidade()
  const nome = recursos.nomeCatalogo.toLowerCase()

  useEffect(() => {
    let ativo = true
    lojaOnlineService.buscarConfig()
      .then((c) => { if (ativo) setDesligado(!c.pedidos_ativos) })
      .catch(() => { /* sem permissão ou falha: não avisa */ })
    return () => { ativo = false }
  }, [])

  if (!desligado) return null
  return (
    <Alerta tipo="atencao" titulo={`Os pedidos pelo ${nome} estão desligados`} className={className}>
      O {nome} está só como vitrine: os clientes não conseguem enviar pedidos, mesmo dentro do horário.
      Ligue em{' '}
      <Link to="/sistema/configuracoes-pagamento?aba=online" className="font-medium text-primary hover:underline">
        Configurações › Pagamentos › Loja online
      </Link>.
    </Alerta>
  )
}
