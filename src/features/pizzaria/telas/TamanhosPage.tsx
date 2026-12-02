/**
 * Pizzaria › Tamanhos: nome, diâmetro, fatias e quantos sabores cabem.
 */

import { useState } from 'react'
import { Plus, Ruler } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { CabecalhoPagina, EstadoVazio, TabelaCarregando } from '@/components/ui/feedback'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { pizzariaService, type PizzaTamanho } from '../pizzariaService'
import { AcoesLinha, classeCelula, classeLinha, excluirComConfirmacao, gravar, SeloAtivo, TabelaCadastro, useListaDaLoja } from './comum'

type Form = Omit<PizzaTamanho, 'id'> & { id?: string }
const NOVO: Form = { nome: '', diametro_cm: null, fatias: null, max_sabores: 2, ordem: 0, ativo: true }

const inteiroOuNulo = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.floor(Number(v))))

export default function TamanhosPage() {
  const { dados: tamanhos, carregando, recarregar } = useListaDaLoja(() => pizzariaService.listarTamanhos(), [] as PizzaTamanho[])
  const [form, setForm] = useState<Form | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [tentou, setTentou] = useState(false)

  const abrirNovo = () => {
    setTentou(false)
    setForm({ ...NOVO, ordem: (tamanhos.at(-1)?.ordem ?? 0) + 1 })
  }

  const salvar = async () => {
    if (!form) return
    setTentou(true)
    if (!form.nome.trim()) return
    setSalvando(true)
    const ok = await gravar(() => pizzariaService.salvarTamanho(form), form.id ? 'Tamanho salvo' : 'Tamanho criado')
    setSalvando(false)
    if (ok) {
      setForm(null)
      recarregar()
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Tamanhos"
        descricao="Os tamanhos de pizza da loja e quantos sabores cabem em cada um."
        icone={Ruler}
        acoes={<Button onClick={abrirNovo}><Plus /> Novo tamanho</Button>}
      />

      {carregando ? (
        <TabelaCarregando colunas={6} linhas={3} />
      ) : (
        <TabelaCadastro
          colunas={[
            { titulo: 'Tamanho' },
            { titulo: 'Diâmetro' },
            { titulo: 'Fatias' },
            { titulo: 'Sabores' },
            { titulo: 'Status' },
            { titulo: 'Ações', direita: true },
          ]}
        >
          {tamanhos.map((t) => (
            <tr key={t.id} className={classeLinha}>
              <td className={`${classeCelula} font-medium`}>{t.nome}</td>
              <td className={classeCelula}>{t.diametro_cm ? `${String(t.diametro_cm).replace('.', ',')} cm` : '—'}</td>
              <td className={classeCelula}>{t.fatias ?? '—'}</td>
              <td className={classeCelula}>até {t.max_sabores}</td>
              <td className={classeCelula}><SeloAtivo ativo={t.ativo} /></td>
              <td className={`${classeCelula} text-right`}>
                <AcoesLinha
                  nome={t.nome}
                  ativo={t.ativo}
                  onEditar={() => { setTentou(false); setForm({ ...t }) }}
                  onAlternar={async () => {
                    if (await gravar(() => pizzariaService.salvarTamanho({ ...t, ativo: !t.ativo }), t.ativo ? 'Tamanho desativado' : 'Tamanho ativado')) recarregar()
                  }}
                  onExcluir={() =>
                    excluirComConfirmacao(t.nome, 'Os preços dos sabores, bordas e adicionais neste tamanho também serão apagados. Para só esconder, desative.', () => pizzariaService.excluirTamanho(t.id), recarregar)
                  }
                />
              </td>
            </tr>
          ))}
          {tamanhos.length === 0 && (
            <tr>
              <td colSpan={6}>
                <EstadoVazio icone={Ruler} titulo="Nenhum tamanho cadastrado" descricao="Comece pelos tamanhos: os preços dos sabores são definidos por tamanho." />
              </td>
            </tr>
          )}
        </TabelaCadastro>
      )}

      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Editar tamanho' : 'Novo tamanho'}</DialogTitle>
            <DialogDescription>Ex.: Broto (1 sabor), Média (2 sabores), Grande (3 sabores).</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="tam-nome">Nome *</Label>
                <Input id="tam-nome" value={form.nome} maxLength={60} autoFocus aria-invalid={tentou && !form.nome.trim()}
                  onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="tam-diametro">Diâmetro (cm)</Label>
                  <Input id="tam-diametro" type="number" min={1} step="0.5" value={form.diametro_cm ?? ''}
                    onChange={(e) => setForm({ ...form, diametro_cm: e.target.value === '' ? null : Number(e.target.value) })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tam-fatias">Fatias</Label>
                  <Input id="tam-fatias" type="number" min={1} max={64} value={form.fatias ?? ''}
                    onChange={(e) => setForm({ ...form, fatias: inteiroOuNulo(e.target.value) })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tam-sabores">Máximo de sabores *</Label>
                  <Input id="tam-sabores" type="number" min={1} max={8} value={form.max_sabores}
                    onChange={(e) => setForm({ ...form, max_sabores: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tam-ordem">Ordem</Label>
                  <Input id="tam-ordem" type="number" value={form.ordem}
                    onChange={(e) => setForm({ ...form, ordem: Math.floor(Number(e.target.value) || 0) })} />
                </div>
              </div>
              <Switch checked={form.ativo} onChange={(v) => setForm({ ...form, ativo: v })} label="Ativo" description="Inativo some da montagem da pizza." />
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
