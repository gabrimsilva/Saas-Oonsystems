-- ============================================================================
-- OONSYSTEMS SAAS: CAIXA DE SUGESTÕES DOS CLIENTES
-- ============================================================================
-- Clientes em teste ou ativos enviam sugestões (categoria, urgência, anexos)
-- pelo painel; a administração da plataforma responde e muda o status.
--
--   * sugestoes: uma por envio. O cliente só cria e lê as do próprio cliente
--     (tenant); quem responde é só a plataforma, pela função abaixo.
--   * Status: aberto (nova) → pendente (em análise) → concluido | cancelado.
--     Cancelar exige justificativa do administrador (regra no banco).
--   * Anexos: pasta privada "sugestoes-anexos", em <tenant>/<sugestão>/arquivo.
-- ============================================================================

CREATE TABLE public.sugestoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    numero BIGINT GENERATED ALWAYS AS IDENTITY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    estabelecimento_id UUID REFERENCES public.estabelecimentos(id) ON DELETE SET NULL,
    autor_id UUID,
    autor_nome VARCHAR(160),
    titulo VARCHAR(120) NOT NULL,
    descricao TEXT NOT NULL,
    categoria VARCHAR(20) NOT NULL,
    urgencia VARCHAR(10) NOT NULL DEFAULT 'media',
    status VARCHAR(10) NOT NULL DEFAULT 'aberto',
    anexos JSONB NOT NULL DEFAULT '[]'::jsonb,
    devolutiva TEXT,
    devolutiva_em TIMESTAMPTZ,
    justificativa_cancelamento TEXT,
    respondido_por UUID,
    status_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT sugestoes_titulo CHECK (length(btrim(titulo)) > 0),
    CONSTRAINT sugestoes_descricao CHECK (length(btrim(descricao)) BETWEEN 1 AND 5000),
    CONSTRAINT sugestoes_devolutiva CHECK (devolutiva IS NULL OR length(devolutiva) <= 5000),
    CONSTRAINT sugestoes_categoria CHECK (categoria IN ('melhoria', 'nova_funcao', 'problema', 'duvida', 'outro')),
    CONSTRAINT sugestoes_urgencia CHECK (urgencia IN ('baixa', 'media', 'alta', 'urgente')),
    CONSTRAINT sugestoes_status CHECK (status IN ('aberto', 'pendente', 'concluido', 'cancelado')),
    CONSTRAINT sugestoes_anexos CHECK (jsonb_typeof(anexos) = 'array' AND jsonb_array_length(anexos) <= 5),
    -- Regra do negócio: cancelada sempre tem justificativa
    CONSTRAINT sugestoes_cancelamento_justificado CHECK (
        status <> 'cancelado' OR length(btrim(coalesce(justificativa_cancelamento, ''))) >= 10
    )
);

COMMENT ON TABLE public.sugestoes IS 'Caixa de sugestões: enviadas pelos clientes, respondidas pela plataforma';
COMMENT ON COLUMN public.sugestoes.anexos IS 'Lista de {caminho, nome, tipo, tamanho} na pasta sugestoes-anexos';

CREATE INDEX idx_sugestoes_tenant ON public.sugestoes (tenant_id, criado_em DESC);
CREATE INDEX idx_sugestoes_status ON public.sugestoes (status, criado_em DESC);

-- ----------------------------------------------------------------------------
-- Envio pelo cliente: o banco preenche cliente, autor e status (não confia na tela)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_sugestoes_preparar_envio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_tenant UUID := public.fn_tenant_do_usuario();
    v_nome TEXT;
    v_anexo JSONB;
BEGIN
    IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'Só clientes em teste ou ativos podem enviar sugestões' USING ERRCODE = '42501';
    END IF;

    SELECT ue.nome INTO v_nome
      FROM public.usuarios_estabelecimento ue
     WHERE ue.user_id = auth.uid() AND ue.ativo = true
     LIMIT 1;

    NEW.tenant_id := v_tenant;
    NEW.autor_id := auth.uid();
    NEW.autor_nome := left(coalesce(nullif(btrim(v_nome), ''), auth.jwt() ->> 'email'), 160);
    IF NEW.estabelecimento_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.fn_estabelecimentos_do_usuario() e WHERE e = NEW.estabelecimento_id) THEN
        NEW.estabelecimento_id := NULL;
    END IF;
    NEW.titulo := btrim(NEW.titulo);
    NEW.status := 'aberto';
    NEW.devolutiva := NULL;
    NEW.devolutiva_em := NULL;
    NEW.justificativa_cancelamento := NULL;
    NEW.respondido_por := NULL;
    NEW.status_em := now();
    NEW.criado_em := now();
    NEW.atualizado_em := now();

    -- Anexos só da pasta desta sugestão
    FOR v_anexo IN SELECT * FROM jsonb_array_elements(NEW.anexos) LOOP
        IF jsonb_typeof(v_anexo) <> 'object'
           OR coalesce(v_anexo ->> 'caminho', '') NOT LIKE v_tenant::text || '/' || NEW.id::text || '/%' THEN
            RAISE EXCEPTION 'Anexo inválido';
        END IF;
    END LOOP;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sugestoes_preparar_envio
    BEFORE INSERT ON public.sugestoes
    FOR EACH ROW EXECUTE FUNCTION public.fn_sugestoes_preparar_envio();

ALTER TABLE public.sugestoes ENABLE ROW LEVEL SECURITY;

CREATE POLICY sugestoes_select ON public.sugestoes
    FOR SELECT TO authenticated
    USING (tenant_id = public.fn_tenant_do_usuario() OR public.fn_is_plataforma_admin());

CREATE POLICY sugestoes_insert ON public.sugestoes
    FOR INSERT TO authenticated
    WITH CHECK (tenant_id = public.fn_tenant_do_usuario());

-- Sem UPDATE/DELETE direto: a resposta passa por plataforma_responder_sugestao
REVOKE ALL ON public.sugestoes FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE ON public.sugestoes FROM authenticated;

-- ----------------------------------------------------------------------------
-- Resposta da plataforma (status + devolutiva; cancelar exige justificativa)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.plataforma_responder_sugestao(
    p_id UUID,
    p_status VARCHAR,
    p_devolutiva TEXT,
    p_justificativa TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_atual public.sugestoes%ROWTYPE;
    v_devolutiva TEXT := nullif(btrim(coalesce(p_devolutiva, '')), '');
BEGIN
    IF NOT public.fn_is_plataforma_admin() THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF p_status NOT IN ('aberto', 'pendente', 'concluido', 'cancelado') THEN
        RAISE EXCEPTION 'Status inválido';
    END IF;
    IF p_status = 'cancelado' AND length(btrim(coalesce(p_justificativa, ''))) < 10 THEN
        RAISE EXCEPTION 'Para cancelar, escreva a justificativa (pelo menos 10 caracteres)';
    END IF;

    SELECT * INTO v_atual FROM public.sugestoes WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sugestão não encontrada';
    END IF;

    UPDATE public.sugestoes
       SET status = p_status,
           devolutiva = v_devolutiva,
           devolutiva_em = CASE WHEN v_devolutiva IS DISTINCT FROM v_atual.devolutiva THEN
                               CASE WHEN v_devolutiva IS NULL THEN NULL ELSE now() END
                           ELSE v_atual.devolutiva_em END,
           justificativa_cancelamento = CASE WHEN p_status = 'cancelado' THEN btrim(p_justificativa) END,
           status_em = CASE WHEN p_status <> v_atual.status THEN now() ELSE v_atual.status_em END,
           respondido_por = auth.uid(),
           atualizado_em = now()
     WHERE id = p_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.plataforma_responder_sugestao(UUID, VARCHAR, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plataforma_responder_sugestao(UUID, VARCHAR, TEXT, TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_sugestoes_preparar_envio() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Anexos: pasta privada, até 10 MB por arquivo
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'sugestoes-anexos', 'sugestoes-anexos', false, 10485760,
    ARRAY[
        'image/png', 'image/jpeg', 'image/webp', 'image/gif',
        'application/pdf', 'text/plain', 'text/csv',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/msword', 'application/vnd.ms-excel',
        'video/mp4'
    ]
)
ON CONFLICT (id) DO NOTHING;

-- Cliente envia e vê só na pasta do próprio cliente; a plataforma vê todas
CREATE POLICY sugestoes_anexos_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'sugestoes-anexos'
        AND (storage.foldername(name))[1] = public.fn_tenant_do_usuario()::text
    );

CREATE POLICY sugestoes_anexos_select ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'sugestoes-anexos'
        AND ((storage.foldername(name))[1] = public.fn_tenant_do_usuario()::text OR public.fn_is_plataforma_admin())
    );

-- Só quem enviou apaga (limpeza quando o envio da sugestão falha)
CREATE POLICY sugestoes_anexos_delete ON storage.objects
    FOR DELETE TO authenticated
    USING (bucket_id = 'sugestoes-anexos' AND owner_id = auth.uid()::text);
