/**
 * Formulário de nova sugestão (cliente): título, categoria, urgência,
 * descrição e até 5 anexos. Usado pela página Sugestões e pelo botão flutuante.
 */

import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Paperclip, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import {
  ACEITA_ANEXO,
  formatarTamanho,
  MAX_ANEXOS,
  ROTULO_CATEGORIA_SUGESTAO,
  ROTULO_URGENCIA_SUGESTAO,
  sugestaoService,
  validarAnexo,
  type CategoriaSugestao,
  type Sugestao,
  type UrgenciaSugestao,
} from '@/services/sugestaoService'
import { classeCampo } from './comum'

export default function ModalNovaSugestao({
  aberto,
  onFechar,
  onEnviada,
}: {
  aberto: boolean
  onFechar: () => void
  onEnviada?: (s: Sugestao) => void
}) {
  const { estabelecimentoAtual } = useEstabelecimento()
  const [titulo, setTitulo] = useState('')
  const [categoria, setCategoria] = useState<CategoriaSugestao>('melhoria')
  const [urgencia, setUrgencia] = useState<UrgenciaSugestao>('media')
  const [descricao, setDescricao] = useState('')
  const [arquivos, setArquivos] = useState<File[]>([])
  const [enviando, setEnviando] = useState(false)
  const [tentouEnviar, setTentouEnviar] = useState(false)
  const inputArquivo = useRef<HTMLInputElement>(null)

  const limpar = () => {
    setTitulo('')
    setCategoria('melhoria')
    setUrgencia('media')
    setDescricao('')
    setArquivos([])
    setTentouEnviar(false)
  }

  const fechar = () => {
    if (enviando) return
    onFechar()
  }

  const adicionarArquivos = (lista: FileList | null) => {
    if (!lista?.length) return
    const novos: File[] = []
    for (const arquivo of Array.from(lista)) {
      const erro = validarAnexo(arquivo)
      if (erro) {
        toast.error(erro)
        continue
      }
      novos.push(arquivo)
    }
    setArquivos((atuais) => {
      const juntos = [...atuais, ...novos]
      if (juntos.length > MAX_ANEXOS) toast.error(`No máximo ${MAX_ANEXOS} anexos por sugestão`)
      return juntos.slice(0, MAX_ANEXOS)
    })
    if (inputArquivo.current) inputArquivo.current.value = ''
  }

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (enviando) return
    setTentouEnviar(true)
    if (!titulo.trim() || !descricao.trim()) return toast.error('Preencha o título e a descrição')
    setEnviando(true)
    try {
      const nova = await sugestaoService.enviar(
        { titulo, descricao, categoria, urgencia, estabelecimentoId: estabelecimentoAtual?.id ?? null },
        arquivos,
      )
      toast.success(`Sugestão #${nova.numero} enviada. Obrigado!`)
      limpar()
      onEnviada?.(nova)
      onFechar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao enviar a sugestão')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nova sugestão</DialogTitle>
          <DialogDescription>
            Conte o que podemos melhorar no sistema. A equipe OonSystems responde por aqui.
          </DialogDescription>
        </DialogHeader>

        <form id="form-nova-sugestao" onSubmit={enviar} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">Título</span>
            <input
              className={classeCampo}
              value={titulo}
              maxLength={120}
              autoFocus
              placeholder="Ex.: Filtrar vendas por forma de pagamento"
              onChange={(e) => setTitulo(e.target.value)}
              aria-invalid={tentouEnviar && !titulo.trim()}
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-foreground">Categoria</span>
              <select className={classeCampo} value={categoria} onChange={(e) => setCategoria(e.target.value as CategoriaSugestao)}>
                {Object.entries(ROTULO_CATEGORIA_SUGESTAO).map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-foreground">Urgência</span>
              <select className={classeCampo} value={urgencia} onChange={(e) => setUrgencia(e.target.value as UrgenciaSugestao)}>
                {Object.entries(ROTULO_URGENCIA_SUGESTAO).map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">Descrição</span>
            <Textarea
              value={descricao}
              maxLength={5000}
              rows={5}
              placeholder="Descreva a sugestão com o máximo de detalhes: onde acontece, o que espera que aconteça..."
              onChange={(e) => setDescricao(e.target.value)}
              aria-invalid={tentouEnviar && !descricao.trim()}
            />
            <span className="mt-1 block text-right text-xs tabular-nums text-muted-foreground">{descricao.length}/5000</span>
          </label>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              Anexos <span className="font-normal text-muted-foreground">(opcional, até {MAX_ANEXOS} de 10 MB)</span>
            </span>
            <input
              ref={inputArquivo}
              type="file"
              multiple
              accept={ACEITA_ANEXO}
              className="sr-only"
              id="anexos-sugestao"
              onChange={(e) => adicionarArquivos(e.target.files)}
            />
            {arquivos.length < MAX_ANEXOS && (
              <label
                htmlFor="anexos-sugestao"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  adicionarArquivos(e.dataTransfer.files)
                }}
                className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed border-border-strong bg-muted/30 px-4 py-4 text-center text-sm text-muted-foreground hover:border-primary/50 hover:bg-primary/5"
              >
                <Upload className="size-5" aria-hidden="true" />
                <span><span className="font-medium text-primary">Escolher arquivos</span> ou arrastar aqui</span>
                <span className="text-xs">Imagens, PDF, Word, Excel, texto ou vídeo MP4</span>
              </label>
            )}
            {arquivos.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {arquivos.map((a, i) => (
                  <li key={`${a.name}-${i}`} className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm">
                    <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{a.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatarTamanho(a.size)}</span>
                    <button
                      type="button"
                      onClick={() => setArquivos((atuais) => atuais.filter((_, j) => j !== i))}
                      className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`Remover ${a.name}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </form>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={fechar} disabled={enviando}>Cancelar</Button>
          <Button type="submit" form="form-nova-sugestao" loading={enviando}>Enviar sugestão</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
