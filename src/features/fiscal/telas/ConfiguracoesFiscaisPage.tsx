/**
 * Fiscal › Configurações: emitente, certificado digital, NFC-e (ambiente,
 * série, CSC), integração com a Brasil NFe, perfis de pizza/combo e
 * preferências de operação. Segredos (token, CSC, senha do certificado) são
 * só de escrita: vão para a Edge Function e nunca voltam para a tela.
 */

import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { FileKey2, PlugZap, Printer, Save, Settings2, ShieldCheck, Store } from 'lucide-react'
import { Alerta, CabecalhoPagina, CarregandoPagina } from '@/components/ui/feedback'
import { TituloSecao } from '@/components/ui/indicador'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { textoAjuda } from '@/components/ui/estilos'
import { useEstabelecimento } from '@/contexts/EstabelecimentoContext'
import { supabase } from '@/lib/supabase'
import { qzTrayService } from '@/lib/qzTrayService'
import { configuracaoService } from '@/services'
import { CamposPerfilFiscal } from '../CamposPerfilFiscal'
import { ROTULO_CRT, documentoValido, fiscalService, type ConfigFiscal, type PerfilFiscal } from '../fiscalService'
import { recarregarStatusFiscal } from '../useStatusFiscal'
import { faltasDaConfiguracao } from './VisaoGeralFiscalPage'

type Formulario = Partial<ConfigFiscal>

const so = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '')

async function buscarCepComIbge(cep: string) {
  const d = so(cep)
  if (d.length !== 8) return null
  try {
    const r = await fetch(`https://viacep.com.br/ws/${d}/json/`)
    const j = await r.json()
    if (!r.ok || j?.erro) return null
    return { logradouro: j.logradouro ?? '', bairro: j.bairro ?? '', municipio: j.localidade ?? '', uf: j.uf ?? '', codigo_ibge: j.ibge ?? '' }
  } catch {
    return null
  }
}

/** Dados do cadastro da loja para não digitar duas vezes. */
async function dadosDoCadastro(): Promise<Formulario> {
  const resultado: Formulario = {}
  try {
    const { data: t } = await supabase.from('tenants').select('razao_social, nome_fantasia, documento, email, telefone, cidade, uf').limit(1).maybeSingle()
    if (t) {
      const doc = so(t.documento)
      Object.assign(resultado, {
        razao_social: t.razao_social ?? null,
        nome_fantasia: t.nome_fantasia ?? null,
        cnpj: doc.length === 14 ? doc : null,
        email: t.email ?? null,
        telefone: so(t.telefone) || null,
        municipio: t.cidade ?? null,
        uf: t.uf ?? null,
      })
    }
    const [cep, endereco] = await Promise.all([configuracaoService.buscarPorChave('cep'), configuracaoService.buscarPorChave('endereco')])
    if (cep?.valor) resultado.cep = so(cep.valor)
    if (endereco?.valor && !resultado.logradouro) resultado.logradouro = String(endereco.valor).slice(0, 120)
  } catch {
    // sem dados prévios: o administrador preenche
  }
  return resultado
}

export default function ConfiguracoesFiscaisPage() {
  const { estabelecimentoAtual } = useEstabelecimento()
  const [config, setConfig] = useState<ConfigFiscal | null>(null)
  const [form, setForm] = useState<Formulario>({})
  const [segredos, setSegredos] = useState({ token_empresa: '', csc_homologacao: '', csc_producao: '' })
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [testando, setTestando] = useState(false)
  const [impressoras, setImpressoras] = useState<string[]>([])
  const [certificado, setCertificado] = useState<{ base64: string; nome: string } | null>(null)
  const [senhaCertificado, setSenhaCertificado] = useState('')
  const [enviandoCert, setEnviandoCert] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const c = await fiscalService.config()
      setConfig(c)
      const base = c ?? ({} as ConfigFiscal)
      // Campos vazios do emitente vêm do cadastro da loja
      const cadastro = !c?.cnpj ? await dadosDoCadastro() : {}
      const preenchido: Formulario = { ...base }
      for (const [k, v] of Object.entries(cadastro)) {
        if (v && !(preenchido as Record<string, unknown>)[k]) (preenchido as Record<string, unknown>)[k] = v
      }
      setForm(preenchido)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar as configurações.')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar, estabelecimentoAtual?.id])

  useEffect(() => {
    qzTrayService.getPrinters().then(setImpressoras).catch(() => setImpressoras([]))
  }, [])

  const set = <K extends keyof Formulario>(k: K, v: Formulario[K]) => setForm((f) => ({ ...f, [k]: v }))
  const txt = (k: keyof Formulario) => (form[k] == null ? '' : String(form[k]))

  const preencherCep = async () => {
    const r = await buscarCepComIbge(txt('cep'))
    if (!r) {
      toast.error('CEP não encontrado. Preencha o endereço à mão.')
      return
    }
    setForm((f) => ({ ...f, logradouro: r.logradouro || f.logradouro, bairro: r.bairro || f.bairro, municipio: r.municipio, uf: r.uf, codigo_ibge: r.codigo_ibge }))
  }

  const salvar = async () => {
    const cnpj = so(form.cnpj)
    if (cnpj && !documentoValido(cnpj)) {
      toast.error('CNPJ inválido.')
      return
    }
    setSalvando(true)
    try {
      const r = await fiscalService.salvarConfig(form, {
        token_empresa: segredos.token_empresa.trim() || undefined,
        csc_homologacao: segredos.csc_homologacao.trim() || undefined,
        csc_producao: segredos.csc_producao.trim() || undefined,
      })
      setConfig(r.config)
      setForm(r.config)
      setSegredos({ token_empresa: '', csc_homologacao: '', csc_producao: '' })
      recarregarStatusFiscal()
      if (r.aviso) toast.error(r.aviso)
      else toast.success('Configurações fiscais salvas.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.')
    } finally {
      setSalvando(false)
    }
  }

  const testar = async () => {
    setTestando(true)
    try {
      const r = await fiscalService.testarConexao()
      if (r.ok) toast.success(r.mensagem)
      else toast.error(r.mensagem)
      setConfig(await fiscalService.config())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha no teste.')
    } finally {
      setTestando(false)
    }
  }

  const escolherCertificado = (arquivo: File | undefined) => {
    if (!arquivo) return
    if (!/\.(pfx|p12)$/i.test(arquivo.name)) {
      toast.error('Use o certificado A1 (.pfx ou .p12).')
      return
    }
    if (arquivo.size > 100_000) {
      toast.error('Arquivo grande demais para um certificado A1.')
      return
    }
    const leitor = new FileReader()
    leitor.onload = () => {
      const r = String(leitor.result ?? '')
      setCertificado({ base64: r.slice(r.indexOf(',') + 1), nome: arquivo.name })
    }
    leitor.readAsDataURL(arquivo)
  }

  const enviarCertificado = async () => {
    if (!certificado || !senhaCertificado) return
    setEnviandoCert(true)
    try {
      const r = await fiscalService.enviarCertificado(certificado.base64, senhaCertificado)
      toast.success(r.validade ? `Certificado válido até ${new Date(`${r.validade}T12:00:00`).toLocaleDateString('pt-BR')}.` : 'Certificado enviado.')
      setCertificado(null)
      setSenhaCertificado('')
      setConfig(await fiscalService.config())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível enviar o certificado.')
    } finally {
      setSenhaCertificado('')
      setEnviandoCert(false)
    }
  }

  if (carregando) return <CarregandoPagina variante="formulario" />

  const faltas = faltasDaConfiguracao(config)
  const campo = (k: keyof Formulario, rotulo: string, extra: { max?: number; placeholder?: string; className?: string; ajuda?: string; tipo?: string } = {}) => (
    <div className={extra.className ?? 'space-y-1.5'}>
      <Label htmlFor={`fc-${k}`}>{rotulo}</Label>
      <Input id={`fc-${k}`} type={extra.tipo} value={txt(k)} maxLength={extra.max} placeholder={extra.placeholder} onChange={(e) => set(k, e.target.value as never)} />
      {extra.ajuda && <p className={textoAjuda}>{extra.ajuda}</p>}
    </div>
  )

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <CabecalhoPagina
        titulo="Configurações fiscais"
        descricao={`Emitente e emissão de NFC-e de ${estabelecimentoAtual?.nome ?? 'estabelecimento'}.`}
        icone={Settings2}
        acoes={<Button onClick={salvar} loading={salvando}><Save /> Salvar</Button>}
      />

      {faltas.length > 0 && <Alerta tipo="atencao" titulo="Para emitir, falta">{faltas.join(', ')}.</Alerta>}

      {/* Emitente */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <TituloSecao icone={Store}>Dados do emitente</TituloSecao>
        <p className={textoAjuda}>Campos vazios foram preenchidos com o cadastro da loja. Confira antes de salvar.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {campo('razao_social', 'Razão social', { max: 120 })}
          {campo('nome_fantasia', 'Nome fantasia', { max: 120 })}
          {campo('cnpj', 'CNPJ', { max: 18, placeholder: 'Somente números' })}
          {campo('inscricao_estadual', 'Inscrição estadual', { max: 20, placeholder: 'Números ou ISENTO' })}
          {campo('inscricao_municipal', 'Inscrição municipal (se houver)', { max: 20 })}
          <div className="space-y-1.5">
            <Label htmlFor="fc-crt">Regime tributário</Label>
            <select id="fc-crt" className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm" value={form.crt ?? ''} onChange={(e) => set('crt', (e.target.value ? Number(e.target.value) : null) as Formulario['crt'])}>
              <option value="">Selecione</option>
              {[1, 4, 2, 3].map((c) => <option key={c} value={c}>{ROTULO_CRT[c]}</option>)}
            </select>
          </div>
          {campo('cnae', 'CNAE (se necessário)', { max: 9 })}
          {campo('telefone', 'Telefone', { max: 20 })}
          {campo('email', 'E-mail', { max: 120, tipo: 'email' })}
        </div>
        <div className="grid gap-4 sm:grid-cols-6">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="fc-cep">CEP</Label>
            <div className="flex gap-2">
              <Input id="fc-cep" value={txt('cep')} maxLength={9} onChange={(e) => set('cep', e.target.value)} onBlur={() => so(txt('cep')).length === 8 && !form.codigo_ibge && void preencherCep()} />
              <Button type="button" variant="outline" onClick={preencherCep}>Buscar</Button>
            </div>
          </div>
          {campo('logradouro', 'Logradouro', { max: 120, className: 'space-y-1.5 sm:col-span-4' })}
          {campo('numero', 'Número', { max: 20, className: 'space-y-1.5 sm:col-span-2' })}
          {campo('complemento', 'Complemento', { max: 60, className: 'space-y-1.5 sm:col-span-2' })}
          {campo('bairro', 'Bairro', { max: 60, className: 'space-y-1.5 sm:col-span-2' })}
          {campo('municipio', 'Município', { max: 60, className: 'space-y-1.5 sm:col-span-3' })}
          {campo('codigo_ibge', 'Código IBGE', { max: 7, className: 'space-y-1.5 sm:col-span-2', ajuda: 'Preenchido pelo CEP.' })}
          {campo('uf', 'UF', { max: 2, className: 'space-y-1.5 sm:col-span-1' })}
        </div>
      </section>

      {/* Certificado */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <TituloSecao icone={ShieldCheck}>Certificado digital A1</TituloSecao>
        <p className="text-sm text-muted-foreground">
          {config?.certificado_validade
            ? `Certificado atual válido até ${new Date(`${config.certificado_validade}T12:00:00`).toLocaleDateString('pt-BR')}${config.certificado_titular ? ` · ${config.certificado_titular}` : ''}.`
            : 'Nenhum certificado enviado.'}{' '}
          O arquivo e a senha vão direto para a Brasil NFe; a OonSystems não guarda nenhum dos dois.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="fc-cert">Arquivo (.pfx ou .p12)</Label>
            <Input id="fc-cert" type="file" accept=".pfx,.p12" onChange={(e) => escolherCertificado(e.target.files?.[0])} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fc-cert-senha">Senha do certificado</Label>
            <Input id="fc-cert-senha" type="password" autoComplete="new-password" value={senhaCertificado} onChange={(e) => setSenhaCertificado(e.target.value)} />
          </div>
        </div>
        <div className="flex justify-end">
          <Button variant="outline" disabled={!certificado || !senhaCertificado || !config?.tem_token} loading={enviandoCert} onClick={enviarCertificado}>
            <FileKey2 /> {config?.certificado_validade ? 'Substituir certificado' : 'Enviar certificado'}
          </Button>
        </div>
        {!config?.tem_token && <p className={textoAjuda}>Conclua a integração com a Brasil NFe antes de enviar o certificado.</p>}
      </section>

      {/* NFC-e e integração */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <TituloSecao icone={PlugZap}>NFC-e e integração com a Brasil NFe</TituloSecao>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3 text-sm">
          <span className="font-medium">Situação: {config?.integracao_status === 'configurada' ? 'Conectada' : config?.integracao_status === 'erro' ? 'Com erro' : 'Não configurada'}</span>
          <span className="text-muted-foreground">Última comunicação: {config?.ultima_comunicacao ? new Date(config.ultima_comunicacao).toLocaleString('pt-BR') : '—'}</span>
          {config?.ultima_mensagem && <span className="w-full text-xs text-muted-foreground">{config.ultima_mensagem}</span>}
          <Button size="sm" variant="outline" className="ml-auto" loading={testando} disabled={!config?.tem_token} onClick={testar}>Testar conexão</Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="fc-ambiente">Ambiente</Label>
            <select id="fc-ambiente" className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm" value={form.ambiente ?? 2} onChange={(e) => set('ambiente', Number(e.target.value) === 1 ? 1 : 2)}>
              <option value={2}>Homologação (testes, sem valor fiscal)</option>
              <option value={1} disabled={!config?.producao_liberada}>Produção{config?.producao_liberada ? '' : ' — aguardando liberação'}</option>
            </select>
            <p className={textoAjuda}>A produção é liberada pela OonSystems após os testes em homologação.</p>
          </div>
          {campo('serie', 'Série da NFC-e', { max: 3, placeholder: 'Ex.: 1', ajuda: 'A numeração é controlada pela Brasil NFe, sem conflito entre caixas.' })}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="fc-token">Token da empresa na Brasil NFe</Label>
            <Input id="fc-token" type="password" autoComplete="off" value={segredos.token_empresa} placeholder={config?.tem_token ? 'Configurado — preencha só para trocar' : 'Gerado no painel da Brasil NFe (ou automaticamente pela OonSystems)'}
              onChange={(e) => setSegredos((s) => ({ ...s, token_empresa: e.target.value }))} />
          </div>
          {campo('csc_id_homologacao', 'ID do CSC (homologação)', { max: 10 })}
          <div className="space-y-1.5">
            <Label htmlFor="fc-csc-h">CSC (homologação)</Label>
            <Input id="fc-csc-h" type="password" autoComplete="off" value={segredos.csc_homologacao} placeholder={config?.tem_csc_homologacao ? 'Configurado' : 'Código da SEFAZ'}
              onChange={(e) => setSegredos((s) => ({ ...s, csc_homologacao: e.target.value }))} />
          </div>
          {campo('csc_id_producao', 'ID do CSC (produção)', { max: 10 })}
          <div className="space-y-1.5">
            <Label htmlFor="fc-csc-p">CSC (produção)</Label>
            <Input id="fc-csc-p" type="password" autoComplete="off" value={segredos.csc_producao} placeholder={config?.tem_csc_producao ? 'Configurado' : 'Código da SEFAZ'}
              onChange={(e) => setSegredos((s) => ({ ...s, csc_producao: e.target.value }))} />
          </div>
        </div>
        <p className={textoAjuda}>O CSC é obtido no credenciamento do emitente para NFC-e na SEFAZ da sua UF.</p>
      </section>

      {/* Perfis de pizza e combo */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <TituloSecao>Informações fiscais de pizzas e combos montados</TituloSecao>
        <p className="text-sm text-muted-foreground">Usadas quando o card de pizza ou o combo não tem cadastro fiscal próprio. Cada pizza ou combo sai como um item na nota (sabores e ingredientes não viram itens separados).</p>
        <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">Pizzas</summary>
          <div className="pt-4"><CamposPerfilFiscal valor={form.perfil_pizza ?? {}} onChange={(p: PerfilFiscal) => set('perfil_pizza', p)} crt={form.crt ?? null} idBase="perfil-pizza" /></div>
        </details>
        <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">Combos</summary>
          <div className="pt-4"><CamposPerfilFiscal valor={form.perfil_combo ?? {}} onChange={(p: PerfilFiscal) => set('perfil_combo', p)} crt={form.crt ?? null} idBase="perfil-combo" /></div>
        </details>
      </section>

      {/* Preferências */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <TituloSecao icone={Printer}>Preferências de operação</TituloSecao>
        <Switch id="fc-auto" checked={form.emissao_automatica ?? true} onChange={(v) => set('emissao_automatica', v)}
          label="Emitir NFC-e automaticamente ao finalizar a venda"
          description="Desligado, a NFC-e de cada venda precisa ser emitida manualmente pelo histórico de vendas. A obrigação de emitir continua a mesma." />
        <Switch id="fc-imprimir" checked={form.imprimir_automatico ?? true} onChange={(v) => set('imprimir_automatico', v)} label="Imprimir o DANFE NFC-e logo após a autorização" />
        <Switch id="fc-cpf" checked={form.pedir_cpf ?? true} onChange={(v) => set('pedir_cpf', v)} label="Perguntar CPF/CNPJ do consumidor no fechamento" />
        <Switch id="fc-email" checked={form.enviar_email ?? false} onChange={(v) => set('enviar_email', v)} label="Enviar a nota por e-mail ao consumidor (quando houver e-mail)" />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="fc-impressora">Impressora do DANFE</Label>
            {impressoras.length > 0 ? (
              <select id="fc-impressora" className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm" value={form.impressora ?? ''} onChange={(e) => set('impressora', e.target.value || null)}>
                <option value="">Impressora padrão do sistema</option>
                {impressoras.map((i) => <option key={i} value={i}>{i}</option>)}
              </select>
            ) : (
              <Input id="fc-impressora" value={txt('impressora')} placeholder="Impressora padrão do sistema" onChange={(e) => set('impressora', e.target.value || null)} />
            )}
            <p className={textoAjuda}>Usa o QZ Tray configurado em Configurações › Impressão.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fc-papel">Largura do papel</Label>
            <select id="fc-papel" className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm" value={form.largura_papel ?? 80} onChange={(e) => set('largura_papel', Number(e.target.value) === 58 ? 58 : 80)}>
              <option value={80}>80 mm</option>
              <option value={58}>58 mm</option>
            </select>
          </div>
        </div>
      </section>

      <div className="flex justify-end">
        <Button onClick={salvar} loading={salvando}><Save /> Salvar configurações</Button>
      </div>
    </div>
  )
}
