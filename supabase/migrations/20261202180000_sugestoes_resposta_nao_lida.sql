-- Caixa de sugestões: avisa o cliente quando a OonSystems responde.
-- resposta_nao_lida liga quando a plataforma grava devolutiva nova ou muda o
-- status, e desliga quando alguém do cliente abre a sugestão.

ALTER TABLE public.sugestoes
    ADD COLUMN IF NOT EXISTS resposta_nao_lida BOOLEAN NOT NULL DEFAULT false;

-- Já respondidas antes desta mudança: avisa o cliente também
UPDATE public.sugestoes
   SET resposta_nao_lida = true
 WHERE devolutiva IS NOT NULL OR status <> 'aberto';

CREATE INDEX IF NOT EXISTS idx_sugestoes_nao_lidas
    ON public.sugestoes (tenant_id) WHERE resposta_nao_lida;

-- O envio do cliente nunca chega marcado
CREATE OR REPLACE FUNCTION public.fn_sugestoes_marcar_envio_lido()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
    NEW.resposta_nao_lida := false;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sugestoes_marcar_envio_lido ON public.sugestoes;
CREATE TRIGGER trg_sugestoes_marcar_envio_lido
    BEFORE INSERT ON public.sugestoes
    FOR EACH ROW EXECUTE FUNCTION public.fn_sugestoes_marcar_envio_lido();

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
    v_devolutiva TEXT := nullif(btrim(coalesce(p_devolutiva, '')), '');
    v_justificativa TEXT := CASE WHEN p_status = 'cancelado' THEN btrim(p_justificativa) END;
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
           justificativa_cancelamento = v_justificativa,
           status_em = CASE WHEN p_status <> v_atual.status THEN now() ELSE v_atual.status_em END,
           -- Avisa o cliente se algo que ele vê mudou
           resposta_nao_lida = v_atual.resposta_nao_lida
               OR p_status <> v_atual.status
               OR (v_devolutiva IS NOT NULL AND v_devolutiva IS DISTINCT FROM v_atual.devolutiva)
               OR (v_justificativa IS NOT NULL AND v_justificativa IS DISTINCT FROM v_atual.justificativa_cancelamento),
           respondido_por = auth.uid(),
           atualizado_em = now()
     WHERE id = p_id;
END;
$$;

-- Cliente: marca como lida ao abrir (só as do próprio cliente)
CREATE OR REPLACE FUNCTION public.marcar_sugestao_lida(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_tenant UUID := public.fn_tenant_do_usuario();
BEGIN
    IF v_tenant IS NULL THEN
        RETURN;
    END IF;
    UPDATE public.sugestoes
       SET resposta_nao_lida = false
     WHERE id = p_id AND tenant_id = v_tenant AND resposta_nao_lida;
END;
$$;

REVOKE ALL ON FUNCTION public.marcar_sugestao_lida(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marcar_sugestao_lida(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.plataforma_responder_sugestao(uuid, character varying, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plataforma_responder_sugestao(uuid, character varying, text, text) TO authenticated;
