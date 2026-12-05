-- Módulo Fiscal — emissão de NFC-e (modelo 65) pela Brasil NFe.
-- * Recurso adicional por ESTABELECIMENTO (unidade emissora), ligado pelo
--   Super Admin, independente do plano e da modalidade.
-- * Toda comunicação com a Brasil NFe acontece na Edge Function "fiscal"
--   (service role). O navegador só lê o que a RLS deixa e chama a função.
-- * Desligar o recurso bloqueia novas emissões; documentos e histórico ficam.
-- * Segredos (token da empresa na Brasil NFe e CSC) ficam em
--   fiscal_segredos, sem nenhuma política: só a service role lê.
-- * Arquivos (XML, DANFE, exportações) no bucket privado "fiscal",
--   entregues por URL temporária gerada pela Edge Function.
-- Desfazer: supabase/rollbacks/20261207120000_fiscal_nfce_desfazer.sql

-- ------------------------------------------------------------ vendas: ligação com o pedido online
-- Usada para identificar o destinatário na NFC-e de entrega (indPres 4)
-- e para não emitir duas notas do mesmo pedido.
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS pedido_id TEXT;
CREATE INDEX IF NOT EXISTS sales_pedido_id_idx ON public.sales (estabelecimento_id, pedido_id) WHERE pedido_id IS NOT NULL;

-- ------------------------------------------------------------ contratação (Super Admin)
CREATE TABLE IF NOT EXISTS public.fiscal_contratacoes (
    estabelecimento_id UUID PRIMARY KEY REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    ativo BOOLEAN NOT NULL DEFAULT false,
    valor_mensal NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (valor_mensal >= 0 AND valor_mensal <= 99999),
    observacoes VARCHAR(1000),
    ativado_em TIMESTAMPTZ,
    desativado_em TIMESTAMPTZ,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_por UUID
);
CREATE INDEX IF NOT EXISTS fiscal_contratacoes_tenant_idx ON public.fiscal_contratacoes (tenant_id);

-- ------------------------------------------------------------ configuração do emitente
CREATE TABLE IF NOT EXISTS public.fiscal_config (
    estabelecimento_id UUID PRIMARY KEY REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    -- emitente
    razao_social VARCHAR(120),
    nome_fantasia VARCHAR(120),
    cnpj VARCHAR(14) CHECK (cnpj IS NULL OR cnpj ~ '^[0-9]{14}$'),
    inscricao_estadual VARCHAR(20),
    inscricao_municipal VARCHAR(20),
    crt SMALLINT CHECK (crt IS NULL OR crt BETWEEN 1 AND 4),
    cnae VARCHAR(7),
    telefone VARCHAR(20),
    email VARCHAR(120),
    cep VARCHAR(8),
    logradouro VARCHAR(120),
    numero VARCHAR(20),
    complemento VARCHAR(60),
    bairro VARCHAR(60),
    municipio VARCHAR(60),
    codigo_ibge VARCHAR(7) CHECK (codigo_ibge IS NULL OR codigo_ibge ~ '^[0-9]{7}$'),
    uf CHAR(2),
    -- NFC-e
    ambiente SMALLINT NOT NULL DEFAULT 2 CHECK (ambiente IN (1, 2)), -- 1 produção, 2 homologação
    producao_liberada BOOLEAN NOT NULL DEFAULT false,
    producao_liberada_em TIMESTAMPTZ,
    producao_liberada_por UUID,
    serie VARCHAR(3),
    csc_id_homologacao VARCHAR(10),
    csc_id_producao VARCHAR(10),
    tem_csc_homologacao BOOLEAN NOT NULL DEFAULT false,
    tem_csc_producao BOOLEAN NOT NULL DEFAULT false,
    -- perfis fiscais para itens montados (pizza, combo), definidos pela loja
    perfil_pizza JSONB,
    perfil_combo JSONB,
    -- preferências
    emissao_automatica BOOLEAN NOT NULL DEFAULT true,
    imprimir_automatico BOOLEAN NOT NULL DEFAULT true,
    pedir_cpf BOOLEAN NOT NULL DEFAULT true,
    impressora VARCHAR(200),
    largura_papel SMALLINT NOT NULL DEFAULT 80 CHECK (largura_papel IN (58, 80)),
    enviar_email BOOLEAN NOT NULL DEFAULT false,
    -- integração (escrito só pela Edge Function)
    integracao_status VARCHAR(20) NOT NULL DEFAULT 'nao_configurada'
        CHECK (integracao_status IN ('nao_configurada', 'configurada', 'erro')),
    tem_token BOOLEAN NOT NULL DEFAULT false,
    ultima_comunicacao TIMESTAMPTZ,
    ultima_mensagem VARCHAR(500),
    certificado_validade DATE,
    certificado_titular VARCHAR(200),
    certificado_atualizado_em TIMESTAMPTZ,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_por UUID
);

-- Segredos: sem políticas (nem o dono da loja lê; só a service role)
CREATE TABLE IF NOT EXISTS public.fiscal_segredos (
    estabelecimento_id UUID PRIMARY KEY REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    token_empresa TEXT,
    csc_homologacao TEXT,
    csc_producao TEXT,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------ informações fiscais dos produtos
CREATE TABLE IF NOT EXISTS public.produto_fiscal (
    produto_id UUID PRIMARY KEY REFERENCES public.produtos(id) ON DELETE CASCADE,
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    ncm VARCHAR(8) CHECK (ncm IS NULL OR ncm ~ '^[0-9]{8}$'),
    cest VARCHAR(7) CHECK (cest IS NULL OR cest ~ '^[0-9]{7}$'),
    cfop VARCHAR(4) CHECK (cfop IS NULL OR cfop ~ '^[0-9]{4}$'),
    origem SMALLINT CHECK (origem IS NULL OR origem BETWEEN 0 AND 8),
    gtin VARCHAR(14) CHECK (gtin IS NULL OR gtin ~ '^([0-9]{8}|[0-9]{12,14}|SEM GTIN)$'),
    unidade_comercial VARCHAR(6),
    unidade_tributavel VARCHAR(6),
    fator_conversao NUMERIC(12, 4) CHECK (fator_conversao IS NULL OR fator_conversao > 0),
    cst_icms VARCHAR(3) CHECK (cst_icms IS NULL OR cst_icms ~ '^[0-9]{2,3}$'), -- CST (regime normal) ou CSOSN (Simples)
    aliquota_icms NUMERIC(6, 2) CHECK (aliquota_icms IS NULL OR aliquota_icms BETWEEN 0 AND 100),
    cst_pis VARCHAR(2) CHECK (cst_pis IS NULL OR cst_pis ~ '^[0-9]{2}$'),
    aliquota_pis NUMERIC(6, 4) CHECK (aliquota_pis IS NULL OR aliquota_pis BETWEEN 0 AND 100),
    cst_cofins VARCHAR(2) CHECK (cst_cofins IS NULL OR cst_cofins ~ '^[0-9]{2}$'),
    aliquota_cofins NUMERIC(6, 4) CHECK (aliquota_cofins IS NULL OR aliquota_cofins BETWEEN 0 AND 100),
    codigo_beneficio VARCHAR(10),
    codigo_tributacao VARCHAR(40), -- regra de tributação cadastrada na Brasil NFe (CodTributacao)
    ibscbs_classificacao VARCHAR(6),
    informacao_adicional VARCHAR(500),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_por UUID
);
CREATE INDEX IF NOT EXISTS produto_fiscal_estab_idx ON public.produto_fiscal (estabelecimento_id);

-- ------------------------------------------------------------ documentos fiscais
CREATE TABLE IF NOT EXISTS public.fiscal_documentos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    origem_tipo VARCHAR(10) NOT NULL CHECK (origem_tipo IN ('venda', 'comanda')),
    origem_id UUID NOT NULL,
    origem_numero VARCHAR(60),
    modelo SMALLINT NOT NULL DEFAULT 65 CHECK (modelo = 65),
    ambiente SMALLINT NOT NULL CHECK (ambiente IN (1, 2)),
    cnpj_emitente VARCHAR(14) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pendente' CHECK (status IN (
        'pendente', 'processando', 'autorizada', 'rejeitada', 'erro_comunicacao', 'cancelada')),
    serie VARCHAR(3),
    numero INTEGER,
    chave VARCHAR(44) CHECK (chave IS NULL OR chave ~ '^[0-9]{44}$'),
    protocolo VARCHAR(20),
    codigo_sefaz INTEGER,
    mensagem VARCHAR(1000),
    identificador VARCHAR(60) NOT NULL,          -- IdentificadorInterno da tentativa atual
    valor_total NUMERIC(12, 2) NOT NULL CHECK (valor_total >= 0),
    valor_desconto NUMERIC(12, 2) NOT NULL DEFAULT 0,
    consumidor_documento VARCHAR(14),
    consumidor_nome VARCHAR(120),
    snapshot JSONB NOT NULL DEFAULT '{}'::jsonb, -- itens, pagamentos e dados fiscais usados
    xml_path TEXT,
    pdf_path TEXT,
    cancelamento_xml_path TEXT,
    cancelamento_protocolo VARCHAR(20),
    cancelamento_justificativa VARCHAR(1000),
    tentativas INTEGER NOT NULL DEFAULT 0,
    ultima_tentativa_em TIMESTAMPTZ,
    proxima_tentativa_em TIMESTAMPTZ,
    contingencia BOOLEAN NOT NULL DEFAULT false,
    emitida_em TIMESTAMPTZ,
    autorizada_em TIMESTAMPTZ,
    cancelada_em TIMESTAMPTZ,
    criado_por UUID,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- uma nota por venda/comanda em cada ambiente (evita duplicidade)
    UNIQUE (origem_tipo, origem_id, ambiente),
    UNIQUE (identificador)
);
CREATE UNIQUE INDEX IF NOT EXISTS fiscal_documentos_chave_uk ON public.fiscal_documentos (chave) WHERE chave IS NOT NULL;
CREATE INDEX IF NOT EXISTS fiscal_documentos_estab_data_idx ON public.fiscal_documentos (estabelecimento_id, ambiente, criado_em DESC);
CREATE INDEX IF NOT EXISTS fiscal_documentos_status_idx ON public.fiscal_documentos (estabelecimento_id, status);
CREATE INDEX IF NOT EXISTS fiscal_documentos_retentar_idx ON public.fiscal_documentos (proxima_tentativa_em)
    WHERE status = 'erro_comunicacao';

-- Eventos e auditoria (tentativas, autorizações, cancelamentos, mudanças de configuração)
CREATE TABLE IF NOT EXISTS public.fiscal_eventos (
    id BIGSERIAL PRIMARY KEY,
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    documento_id UUID REFERENCES public.fiscal_documentos(id) ON DELETE CASCADE,
    tipo VARCHAR(40) NOT NULL,
    sucesso BOOLEAN,
    codigo VARCHAR(20),
    mensagem VARCHAR(1000),
    dados JSONB,
    usuario_id UUID,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fiscal_eventos_doc_idx ON public.fiscal_eventos (documento_id, criado_em);
CREATE INDEX IF NOT EXISTS fiscal_eventos_estab_idx ON public.fiscal_eventos (estabelecimento_id, criado_em DESC);

-- ------------------------------------------------------------ funções de apoio
CREATE OR REPLACE FUNCTION public.fn_fiscal_ativo(p_estabelecimento_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.fiscal_contratacoes c
        WHERE c.estabelecimento_id = p_estabelecimento_id AND c.ativo
    );
$$;
REVOKE ALL ON FUNCTION public.fn_fiscal_ativo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_fiscal_ativo(uuid) TO authenticated, service_role;

-- ------------------------------------------------------------ RLS
ALTER TABLE public.fiscal_contratacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_segredos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.produto_fiscal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_eventos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.fiscal_contratacoes, public.fiscal_config, public.fiscal_segredos,
              public.produto_fiscal, public.fiscal_documentos, public.fiscal_eventos FROM anon, PUBLIC;
REVOKE ALL ON public.fiscal_segredos FROM authenticated;
REVOKE ALL ON public.fiscal_contratacoes, public.fiscal_config, public.fiscal_documentos, public.fiscal_eventos FROM authenticated;
GRANT SELECT ON public.fiscal_contratacoes, public.fiscal_config, public.fiscal_documentos, public.fiscal_eventos TO authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.produto_fiscal FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.produto_fiscal TO authenticated;

-- Leitura: usuários da loja (o histórico continua visível com o recurso desligado)
DROP POLICY IF EXISTS fiscal_contratacoes_select ON public.fiscal_contratacoes;
CREATE POLICY fiscal_contratacoes_select ON public.fiscal_contratacoes FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()) OR public.fn_is_plataforma_admin());

DROP POLICY IF EXISTS fiscal_config_select ON public.fiscal_config;
CREATE POLICY fiscal_config_select ON public.fiscal_config FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()) OR public.fn_is_plataforma_admin());

DROP POLICY IF EXISTS fiscal_documentos_select ON public.fiscal_documentos;
CREATE POLICY fiscal_documentos_select ON public.fiscal_documentos FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()));

DROP POLICY IF EXISTS fiscal_eventos_select ON public.fiscal_eventos;
CREATE POLICY fiscal_eventos_select ON public.fiscal_eventos FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()));

-- Produtos: todos da loja leem; administradores escrevem, só com o recurso ativo
DROP POLICY IF EXISTS produto_fiscal_select ON public.produto_fiscal;
CREATE POLICY produto_fiscal_select ON public.produto_fiscal FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()));
DROP POLICY IF EXISTS produto_fiscal_escrita ON public.produto_fiscal;
CREATE POLICY produto_fiscal_escrita ON public.produto_fiscal FOR ALL TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
           AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento())
           AND public.fn_fiscal_ativo(estabelecimento_id))
    WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
           AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento())
           AND public.fn_fiscal_ativo(estabelecimento_id)
           AND EXISTS (SELECT 1 FROM public.produtos p
                       WHERE p.id = produto_id AND p.estabelecimento_id = produto_fiscal.estabelecimento_id));

-- ------------------------------------------------------------ status para o painel do cliente
CREATE OR REPLACE FUNCTION public.fiscal_meu_status(p_estabelecimento_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_ativo boolean;
    v_teve boolean;
    c public.fiscal_config%ROWTYPE;
BEGIN
    IF p_estabelecimento_id IS NULL
       OR p_estabelecimento_id NOT IN (SELECT public.fn_estabelecimentos_do_usuario()) THEN
        RETURN jsonb_build_object('contratado', false, 'historico', false);
    END IF;
    SELECT ativo INTO v_ativo FROM public.fiscal_contratacoes WHERE estabelecimento_id = p_estabelecimento_id;
    v_teve := v_ativo IS NOT NULL
              OR EXISTS (SELECT 1 FROM public.fiscal_documentos d WHERE d.estabelecimento_id = p_estabelecimento_id);
    SELECT * INTO c FROM public.fiscal_config WHERE estabelecimento_id = p_estabelecimento_id;
    RETURN jsonb_build_object(
        'contratado', coalesce(v_ativo, false),
        'historico', v_teve,
        'ambiente', coalesce(c.ambiente, 2),
        'integracao', coalesce(c.integracao_status, 'nao_configurada'),
        'emissao_automatica', coalesce(c.emissao_automatica, true),
        'imprimir_automatico', coalesce(c.imprimir_automatico, true),
        'pedir_cpf', coalesce(c.pedir_cpf, true),
        'impressora', c.impressora,
        'largura_papel', coalesce(c.largura_papel, 80)
    );
END;
$$;
REVOKE ALL ON FUNCTION public.fiscal_meu_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_meu_status(uuid) TO authenticated;

-- Indicadores da Visão geral (somente documentos fiscais, nunca o faturamento comercial)
CREATE OR REPLACE FUNCTION public.fiscal_resumo(p_estabelecimento_id uuid, p_inicio timestamptz, p_fim timestamptz, p_ambiente smallint)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT jsonb_build_object(
        'total', count(*),
        'autorizadas', count(*) FILTER (WHERE d.status = 'autorizada'),
        'rejeitadas', count(*) FILTER (WHERE d.status = 'rejeitada'),
        'canceladas', count(*) FILTER (WHERE d.status = 'cancelada'),
        'pendentes', count(*) FILTER (WHERE d.status IN ('pendente', 'processando', 'erro_comunicacao')),
        'valor_autorizado', coalesce(sum(d.valor_total) FILTER (WHERE d.status = 'autorizada'), 0),
        'valor_cancelado', coalesce(sum(d.valor_total) FILTER (WHERE d.status = 'cancelada'), 0)
    )
    FROM public.fiscal_documentos d
    WHERE d.estabelecimento_id = p_estabelecimento_id
      AND p_estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
      AND d.ambiente = p_ambiente
      AND d.criado_em >= p_inicio AND d.criado_em < p_fim;
$$;
REVOKE ALL ON FUNCTION public.fiscal_resumo(uuid, timestamptz, timestamptz, smallint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_resumo(uuid, timestamptz, timestamptz, smallint) TO authenticated;

-- ------------------------------------------------------------ Super Admin
CREATE OR REPLACE FUNCTION public.plataforma_fiscal_listar(p_tenant_id uuid)
RETURNS TABLE (
    estabelecimento_id uuid, estabelecimento_nome text, ativo boolean, valor_mensal numeric,
    observacoes text, ativado_em timestamptz, cnpj text, ambiente smallint, integracao_status text,
    certificado_validade date, ultima_comunicacao timestamptz, producao_liberada boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    IF NOT public.fn_is_plataforma_admin() THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT e.id, e.nome::text, coalesce(c.ativo, false), coalesce(c.valor_mensal, 0),
           c.observacoes::text, c.ativado_em, f.cnpj::text, coalesce(f.ambiente, 2::smallint),
           coalesce(f.integracao_status, 'nao_configurada')::text, f.certificado_validade, f.ultima_comunicacao,
           coalesce(f.producao_liberada, false)
    FROM public.estabelecimentos e
    LEFT JOIN public.fiscal_contratacoes c ON c.estabelecimento_id = e.id
    LEFT JOIN public.fiscal_config f ON f.estabelecimento_id = e.id
    WHERE e.tenant_id = p_tenant_id
    ORDER BY e.criado_em;
END;
$$;
REVOKE ALL ON FUNCTION public.plataforma_fiscal_listar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plataforma_fiscal_listar(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.plataforma_fiscal_salvar(
    p_estabelecimento_id uuid, p_ativo boolean, p_valor_mensal numeric, p_observacoes text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_tenant uuid;
    v_antes boolean;
BEGIN
    IF NOT public.fn_is_plataforma_admin() THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    SELECT tenant_id INTO v_tenant FROM public.estabelecimentos WHERE id = p_estabelecimento_id;
    IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'Estabelecimento não encontrado' USING ERRCODE = 'P0002';
    END IF;
    IF p_valor_mensal IS NULL OR p_valor_mensal < 0 OR p_valor_mensal > 99999 THEN
        RAISE EXCEPTION 'Valor mensal inválido' USING ERRCODE = '22023';
    END IF;
    SELECT ativo INTO v_antes FROM public.fiscal_contratacoes WHERE estabelecimento_id = p_estabelecimento_id;

    INSERT INTO public.fiscal_contratacoes AS c
        (estabelecimento_id, tenant_id, ativo, valor_mensal, observacoes, ativado_em, desativado_em, atualizado_em, atualizado_por)
    VALUES (p_estabelecimento_id, v_tenant, p_ativo, round(p_valor_mensal, 2), nullif(btrim(p_observacoes), ''),
            CASE WHEN p_ativo THEN now() END, CASE WHEN NOT p_ativo THEN now() END, now(), auth.uid())
    ON CONFLICT (estabelecimento_id) DO UPDATE SET
        ativo = EXCLUDED.ativo,
        valor_mensal = EXCLUDED.valor_mensal,
        observacoes = EXCLUDED.observacoes,
        ativado_em = CASE WHEN EXCLUDED.ativo AND NOT c.ativo THEN now() ELSE c.ativado_em END,
        desativado_em = CASE WHEN NOT EXCLUDED.ativo AND c.ativo THEN now() ELSE c.desativado_em END,
        atualizado_em = now(),
        atualizado_por = auth.uid();

    -- Configuração inicial (sempre em homologação)
    INSERT INTO public.fiscal_config (estabelecimento_id, tenant_id)
    VALUES (p_estabelecimento_id, v_tenant)
    ON CONFLICT (estabelecimento_id) DO NOTHING;

    IF v_antes IS DISTINCT FROM p_ativo THEN
        INSERT INTO public.fiscal_eventos (estabelecimento_id, tipo, sucesso, mensagem, usuario_id)
        VALUES (p_estabelecimento_id, CASE WHEN p_ativo THEN 'modulo_ativado' ELSE 'modulo_desativado' END, true,
                CASE WHEN p_ativo THEN 'Módulo Fiscal ativado pela OonSystems' ELSE 'Módulo Fiscal desativado pela OonSystems' END,
                auth.uid());
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.plataforma_fiscal_salvar(uuid, boolean, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plataforma_fiscal_salvar(uuid, boolean, numeric, text) TO authenticated;

-- ------------------------------------------------------------ arquivos fiscais (privado)
INSERT INTO storage.buckets (id, name, public)
VALUES ('fiscal', 'fiscal', false)
ON CONFLICT (id) DO UPDATE SET public = false;
