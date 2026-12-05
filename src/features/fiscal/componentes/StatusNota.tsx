import { Ban, CheckCircle2, CloudOff, Clock, FileWarning, Loader2, XCircle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { ROTULO_STATUS, TOM_STATUS, ehCadastroIncompleto, type DocumentoFiscal } from '../fiscalService'

const ICONE = {
  autorizada: CheckCircle2,
  rejeitada: XCircle,
  erro_comunicacao: CloudOff,
  pendente: Clock,
  processando: Loader2,
  cancelada: Ban,
} as const

/** Situação da nota com cor e ícone (não depende só da cor). */
export function StatusNota({ documento }: { documento: Pick<DocumentoFiscal, 'status' | 'codigo_sefaz' | 'mensagem'> }) {
  if (ehCadastroIncompleto(documento)) {
    return <Badge variant="warning"><FileWarning /> Cadastro incompleto</Badge>
  }
  const Icone = ICONE[documento.status]
  return (
    <Badge variant={TOM_STATUS[documento.status]}>
      <Icone className={documento.status === 'processando' ? 'animate-spin motion-reduce:animate-none' : undefined} />
      {ROTULO_STATUS[documento.status]}
    </Badge>
  )
}

export function SeloAmbiente({ ambiente }: { ambiente: 1 | 2 }) {
  return ambiente === 1 ? <Badge variant="outline">Produção</Badge> : <Badge variant="info">Homologação</Badge>
}
