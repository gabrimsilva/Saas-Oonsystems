-- Caixa de sugestões vira conversa: o cliente responde a devolutiva e pode
-- reabrir uma sugestão concluída/cancelada (justificativa obrigatória).
-- O administrador é avisado (mensagem_cliente_nao_lida) como o cliente já é.
-- Mudanças de status, cancelamentos e reaberturas ficam no histórico.

CREATE TABLE IF NOT EXISTS public.sugestoes_mensagens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sugestao_id UUID NOT NULL REFERENCES public.sugestoes(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    origem VARCHAR(12) NOT NULL CHECK (origem IN ('cliente', 'plataforma')),
    -- mensagem: texto livre; status: mudou o status (texto = novo status);
    -- cancelamento: justificativa; reabertura: justificativa do cliente
    tipo VARCHAR(14) NOT NULL CHECK (tipo IN ('mensagem', 'status', 'cancelamento', 'reabertura')),
    texto TEXT NOT NULL CHECK (length(texto) BETWEEN 1 AND 5000),
    autor_id UUID,
    autor_nome VARCHAR(200),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_sugestoes_mensagens_sugestao
    ON public.sugestoes_mensagens (sugestao_id, criado_em);

ALTER TABLE public.sugestoes_mensagens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sugestoes_mensagens_select ON public.sugestoes_mensagens;
CREATE POLICY sugestoes_mensagens_select ON public.sugestoes_mensagens
    FOR SELECT TO authenticated
    USING (tenant_id = public.fn_tenant_do_usuario() OR public.fn_is_plataforma_admin());

-- Escrita só pelas funções abaixo
REVOKE ALL ON public.sugestoes_mensagens FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sugestoes_mensagens FROM authenticated;
GRANT SELECT ON public.sugestoes_mensagens TO authenticated;

ALTER TABLE public.sugestoes
    ADD COLUMN IF NOT EXISTS mensagem_cliente_nao_lida BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_sugestoes_msg_cliente_nao_lida
    ON public.sugestoes (criado_em) WHERE mensagem_cliente_nao_lida;

-- Histórico do que já existe: devolutiva, status e justificativa atuais
INSERT INTO public.sugestoes_mensagens (sugestao_id, tenant_id, origem, tipo, texto, autor_id, criado_em)
SELECT s.id, s.tenant_id, 'plataforma', 'mensagem', s.devolutiva, s.respondido_por, coalesce(s.devolutiva_em, s.atualizado_em)
  FROM public.sugestoes s
 WHERE s.devolutiva IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.sugestoes_mensagens m WHERE m.sugestao_id = s.id);

INSERT INTO public.sugestoes_mensagens (sugestao_id, tenant_id, origem, tipo, texto, autor_id, criado_em)
SELECT s.id, s.tenant_id, 'plataforma',
       CASE WHEN s.status = 'cancelado' AND s.justificativa_cancelamento IS NOT NULL THEN 'cancelamento' ELSE 'status' END,
       CASE WHEN s.status = 'cancelado' AND s.justificativa_cancelamento IS NOT NULL THEN s.justificativa_cancelamento ELSE s.status END,
       s.respondido_por, s.status_em
  FROM public.sugestoes s
 WHERE s.status <> 'aberto'
   AND NOT EXISTS (SELECT 1 FROM public.sugestoes_mensagens m WHERE m.sugestao_id = s.id AND m.tipo IN ('status', 'cancelamento'));

-- O envio do cliente nunca chega marcado (nem para um lado nem para o outro)
CREATE OR REPLACE FUNCTION public.fn_sugestoes_marcar_envio_lido()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
    NEW.resposta_nao_lida := false;
    NEW.mensagem_cliente_nao_lida := false;
    RETURN NEW;
END;
$$;

-- Nome de quem escreve (o mesmo critério do envio da sugestão)
CREATE OR REPLACE FUNCTION public.fn_sugestoes_nome_autor()
RETURNS varchar
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT coalesce(
        (SELECT nullif(btrim(ue.nome), '') FROM public.usuarios_estabelecimento ue
          WHERE ue.user_id = auth.uid() AND nullif(btrim(ue.nome), '') IS NOT NULL LIMIT 1),
        auth.jwt() ->> 'email'
    )::varchar(200);
$$;
REVOKE ALL ON FUNCTION public.fn_sugestoes_nome_autor() FROM PUBLIC, anon, authenticated;

-- Plataforma: muda o status e/ou manda uma mensagem nova (não sobrescreve mais)
CREATE OR REPLACE FUNCTION public.plataforma_responder_sugestao(
    p_id uuid, p_status character varying, p_devolutiva text, p_justificativa text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_atual public.sugestoes%ROWTYPE;
    v_mensagem TEXT := nullif(btrim(coalesce(p_devolutiva, '')), '');
    v_justificativa TEXT := CASE WHEN p_status = 'cancelado' THEN btrim(p_justificativa) END;
    v_mudou_status BOOLEAN;
    v_nome VARCHAR(200) := public.fn_sugestoes_nome_autor();
BEGIN
    IF NOT public.fn_is_plataforma_admin() THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF p_status NOT IN ('aberto', 'pendente', 'concluido', 'cancelado') THEN
        RAISE EXCEPTION 'Status inválido';
    END IF;
    IF p_status = 'cancelado' AND length(coalesce(v_justificativa, '')) < 10 THEN
        RAISE EXCEPTION 'Para cancelar, escreva a justificativa (pelo menos 10 caracteres)';
    END IF;
    IF length(coalesce(v_mensagem, '')) > 5000 THEN
        RAISE EXCEPTION 'A mensagem pode ter no máximo 5000 caracteres';
    END IF;

    SELECT * INTO v_atual FROM public.sugestoes WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sugestão não encontrada';
    END IF;

    v_mudou_status := p_status <> v_atual.status;
    IF NOT v_mudou_status AND v_mensagem IS NULL
       AND v_justificativa IS NOT DISTINCT FROM v_atual.justificativa_cancelamento THEN
        RETURN; -- nada mudou
    END IF;

    IF v_mensagem IS NOT NULL THEN
        INSERT INTO public.sugestoes_mensagens (sugestao_id, tenant_id, origem, tipo, texto, autor_id, autor_nome)
        VALUES (p_id, v_atual.tenant_id, 'plataforma', 'mensagem', v_mensagem, auth.uid(), v_nome);
    END IF;
    IF p_status = 'cancelado' AND (v_mudou_status OR v_justificativa IS DISTINCT FROM v_atual.justificativa_cancelamento) THEN
        INSERT INTO public.sugestoes_mensagens (sugestao_id, tenant_id, origem, tipo, texto, autor_id, autor_nome)
        VALUES (p_id, v_atual.tenant_id, 'plataforma', 'cancelamento', v_justificativa, auth.uid(), v_nome);
    ELSIF v_mudou_status THEN
        INSERT INTO public.sugestoes_mensagens (sugestao_id, tenant_id, origem, tipo, texto, autor_id, autor_nome)
        VALUES (p_id, v_atual.tenant_id, 'plataforma', 'status', p_status, auth.uid(), v_nome);
    END IF;

    UPDATE public.sugestoes
       SET status = p_status,
           devolutiva = coalesce(v_mensagem, v_atual.devolutiva),
           devolutiva_em = CASE WHEN v_mensagem IS NOT NULL THEN now() ELSE v_atual.devolutiva_em END,
           justificativa_cancelamento = v_justificativa,
           status_em = CASE WHEN v_mudou_status THEN now() ELSE v_atual.status_em END,
           resposta_nao_lida = true,
           -- Quem responde já leu o que o cliente escreveu
           mensagem_cliente_nao_lida = false,
           respondido_por = auth.uid(),
           atualizado_em = now()
     WHERE id = p_id;
END;
$$;

-- Plataforma: abriu a sugestão, a mensagem do cliente deixa de ser novidade
CREATE OR REPLACE FUNCTION public.plataforma_marcar_sugestao_lida(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    IF NOT public.fn_is_plataforma_admin() THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    UPDATE public.sugestoes SET mensagem_cliente_nao_lida = false
     WHERE id = p_id AND mensagem_cliente_nao_lida;
END;
$$;

-- Cliente: responde na conversa
CREATE OR REPLACE FUNCTION public.cliente_responder_sugestao(p_id uuid, p_texto text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_tenant UUID := public.fn_tenant_do_usuario();
    v_texto TEXT := btrim(coalesce(p_texto, ''));
BEGIN
    IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'Só clientes em teste ou ativos podem responder' USING ERRCODE = '42501';
    END IF;
    IF length(v_texto) < 1 THEN
        RAISE EXCEPTION 'Escreva a mensagem';
    END IF;
    IF length(v_texto) > 5000 THEN
        RAISE EXCEPTION 'A mensagem pode ter no máximo 5000 caracteres';
    END IF;
    PERFORM 1 FROM public.sugestoes WHERE id = p_id AND tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sugestão não encontrada';
    END IF;

    INSERT INTO public.sugestoes_mensagens (sugestao_id, tenant_id, origem, tipo, texto, autor_id, autor_nome)
    VALUES (p_id, v_tenant, 'cliente', 'mensagem', v_texto, auth.uid(), public.fn_sugestoes_nome_autor());

    UPDATE public.sugestoes
       SET mensagem_cliente_nao_lida = true,
           resposta_nao_lida = false,
           atualizado_em = now()
     WHERE id = p_id;
END;
$$;

-- Cliente: reabre uma sugestão concluída ou cancelada (justificativa obrigatória)
CREATE OR REPLACE FUNCTION public.cliente_reabrir_sugestao(p_id uuid, p_justificativa text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_tenant UUID := public.fn_tenant_do_usuario();
    v_texto TEXT := btrim(coalesce(p_justificativa, ''));
    v_status VARCHAR;
BEGIN
    IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'Só clientes em teste ou ativos podem reabrir' USING ERRCODE = '42501';
    END IF;
    IF length(v_texto) < 10 THEN
        RAISE EXCEPTION 'Para reabrir, escreva a justificativa (pelo menos 10 caracteres)';
    END IF;
    IF length(v_texto) > 5000 THEN
        RAISE EXCEPTION 'A justificativa pode ter no máximo 5000 caracteres';
    END IF;
    SELECT status INTO v_status FROM public.sugestoes WHERE id = p_id AND tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sugestão não encontrada';
    END IF;
    IF v_status NOT IN ('concluido', 'cancelado') THEN
        RAISE EXCEPTION 'Só dá para reabrir sugestões concluídas ou canceladas';
    END IF;

    INSERT INTO public.sugestoes_mensagens (sugestao_id, tenant_id, origem, tipo, texto, autor_id, autor_nome)
    VALUES (p_id, v_tenant, 'cliente', 'reabertura', v_texto, auth.uid(), public.fn_sugestoes_nome_autor());

    UPDATE public.sugestoes
       SET status = 'aberto',
           status_em = now(),
           justificativa_cancelamento = NULL,
           mensagem_cliente_nao_lida = true,
           resposta_nao_lida = false,
           atualizado_em = now()
     WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.plataforma_marcar_sugestao_lida(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cliente_responder_sugestao(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cliente_reabrir_sugestao(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plataforma_marcar_sugestao_lida(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cliente_responder_sugestao(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cliente_reabrir_sugestao(uuid, text) TO authenticated;
