-- OonSystems Food, Fase 3: entregadores e entregas.
-- * Módulo "entregadores" (só Food, opcional, fora dos módulos de cliente novo).
-- * entregadores: cadastro por loja (admins); disponibilidade por qualquer
--   usuário da loja (função). Com histórico, não exclui: desativa.
-- * entregas: uma por saída de pedido, SEM chave para pedidos (o pedido é
--   arquivado pelo pg_cron e a entrega continua). Horários e usuários
--   gravados pelo servidor; a tela não escreve na tabela.
-- * entregas_eventos: auditoria (atribuição, troca, saída, volta, conclusão,
--   cancelamento), com quem fez e quando.
-- * Gatilho em pedidos.status/cancelado registra saída, conclusão, volta e
--   cancelamento, inclusive quando o card é arrastado no Kanban.
-- Desfazer: supabase/rollbacks/20261204160000_food_entregadores_desfazer.sql

INSERT INTO public.modulos (codigo, nome, descricao, ordem, sistema, modalidades)
SELECT 'entregadores', 'Entregadores',
       'Cadastro de entregadores, vínculo pelo Kanban, WhatsApp com o pedido, mapas e histórico de entregas',
       coalesce((SELECT max(ordem) FROM public.modulos), 0) + 1, true, ARRAY['food']
WHERE NOT EXISTS (SELECT 1 FROM public.modulos WHERE codigo = 'entregadores');

CREATE OR REPLACE FUNCTION public.fn_tenant_modulos_iniciais()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    INSERT INTO public.tenant_modulos (tenant_id, modulo)
    SELECT NEW.id, m.codigo
    FROM public.modulos m
    WHERE ((m.sistema AND m.codigo NOT IN ('pizzaria', 'delivery', 'entregadores')) OR m.codigo IN ('produto', 'usuarios'))
      AND NEW.modalidade = ANY (m.modalidades);
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------ tabelas
CREATE TABLE IF NOT EXISTS public.entregadores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL CHECK (length(btrim(nome)) > 0),
    whatsapp VARCHAR(13) NOT NULL CHECK (whatsapp ~ '^[0-9]{10,13}$'),
    ativo BOOLEAN NOT NULL DEFAULT true,
    disponivel BOOLEAN NOT NULL DEFAULT true,
    observacoes VARCHAR(500),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, estabelecimento_id)
);
CREATE INDEX IF NOT EXISTS entregadores_estab_idx ON public.entregadores (estabelecimento_id, ativo, nome);

CREATE TABLE IF NOT EXISTS public.entregas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    -- pedidos.id (sem chave: o pedido é arquivado e a entrega fica)
    pedido_ref UUID NOT NULL,
    codigo_pedido VARCHAR(30),
    bairro VARCHAR(80),
    entregador_id UUID,
    entregador_nome VARCHAR(100),
    status VARCHAR(12) NOT NULL DEFAULT 'atribuida' CHECK (status IN ('atribuida', 'em_rota', 'concluida', 'cancelada')),
    atribuido_em TIMESTAMPTZ,
    atribuido_por UUID,
    saiu_em TIMESTAMPTZ,
    saiu_por UUID,
    concluido_em TIMESTAMPTZ,
    concluido_por UUID,
    cancelado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (entregador_id, estabelecimento_id) REFERENCES public.entregadores (id, estabelecimento_id) ON DELETE RESTRICT
);
-- Uma entrega em aberto por pedido
CREATE UNIQUE INDEX IF NOT EXISTS entregas_pedido_ativa_uk ON public.entregas (pedido_ref) WHERE status IN ('atribuida', 'em_rota');
CREATE INDEX IF NOT EXISTS entregas_estab_idx ON public.entregas (estabelecimento_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS entregas_entregador_idx ON public.entregas (entregador_id, criado_em DESC);

CREATE TABLE IF NOT EXISTS public.entregas_eventos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entrega_id UUID NOT NULL REFERENCES public.entregas(id) ON DELETE CASCADE,
    estabelecimento_id UUID NOT NULL,
    tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('atribuida', 'reatribuida', 'desvinculada', 'saiu', 'retornou', 'concluida', 'cancelada')),
    entregador_anterior VARCHAR(100),
    entregador_novo VARCHAR(100),
    usuario_id UUID,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS entregas_eventos_entrega_idx ON public.entregas_eventos (entrega_id, criado_em);

-- ------------------------------------------------------------ RLS
ALTER TABLE public.entregadores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entregas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entregas_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.entregadores, public.entregas, public.entregas_eventos FROM anon, PUBLIC;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.entregadores FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.entregadores TO authenticated;
-- Entregas e eventos: só leitura pela tela (gravação pelo servidor)
REVOKE ALL ON public.entregas, public.entregas_eventos FROM authenticated;
GRANT SELECT ON public.entregas, public.entregas_eventos TO authenticated;

DROP POLICY IF EXISTS entregadores_select ON public.entregadores;
CREATE POLICY entregadores_select ON public.entregadores FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()));
DROP POLICY IF EXISTS entregadores_insert ON public.entregadores;
CREATE POLICY entregadores_insert ON public.entregadores FOR INSERT TO authenticated
    WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()));
DROP POLICY IF EXISTS entregadores_update ON public.entregadores;
CREATE POLICY entregadores_update ON public.entregadores FOR UPDATE TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
           AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))
    WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()));
DROP POLICY IF EXISTS entregadores_delete ON public.entregadores;
CREATE POLICY entregadores_delete ON public.entregadores FOR DELETE TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
           AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()));
DROP POLICY IF EXISTS entregadores_modulo ON public.entregadores;
CREATE POLICY entregadores_modulo ON public.entregadores AS RESTRICTIVE FOR ALL TO authenticated
    USING (public.fn_modulo_ativo(estabelecimento_id, 'entregadores'))
    WITH CHECK (public.fn_modulo_ativo(estabelecimento_id, 'entregadores'));

DROP POLICY IF EXISTS entregas_select ON public.entregas;
CREATE POLICY entregas_select ON public.entregas FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
           AND public.fn_modulo_ativo(estabelecimento_id, 'entregadores'));
DROP POLICY IF EXISTS entregas_eventos_select ON public.entregas_eventos;
CREATE POLICY entregas_eventos_select ON public.entregas_eventos FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
           AND public.fn_modulo_ativo(estabelecimento_id, 'entregadores'));

-- ------------------------------------------------------------ funções (gravação)
CREATE OR REPLACE FUNCTION public.fn_entrega_evento(p_entrega uuid, p_estab uuid, p_tipo text, p_anterior text DEFAULT NULL, p_novo text DEFAULT NULL)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $$
    INSERT INTO public.entregas_eventos (entrega_id, estabelecimento_id, tipo, entregador_anterior, entregador_novo, usuario_id)
    VALUES (p_entrega, p_estab, p_tipo, p_anterior, p_novo, auth.uid());
$$;
REVOKE ALL ON FUNCTION public.fn_entrega_evento(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- Vincula, troca ou desvincula (p_entregador_id null) o entregador do pedido
CREATE OR REPLACE FUNCTION public.entrega_atribuir(p_pedido_id uuid, p_entregador_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_pedido RECORD;
    v_nome VARCHAR(100);
    v_entrega RECORD;
    v_id UUID;
BEGIN
    SELECT id, estabelecimento_id, codigo_pedido, cliente_bairro, entrega_domicilio, cancelado, status
      INTO v_pedido FROM public.pedidos WHERE id = p_pedido_id FOR UPDATE;
    IF NOT FOUND OR NOT (v_pedido.estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())) THEN
        RAISE EXCEPTION 'Pedido não encontrado' USING ERRCODE = '42501';
    END IF;
    IF NOT public.fn_modulo_ativo(v_pedido.estabelecimento_id, 'entregadores') THEN
        RAISE EXCEPTION 'O módulo Entregadores não está ativo para esta loja';
    END IF;
    IF NOT coalesce(v_pedido.entrega_domicilio, false) THEN
        RAISE EXCEPTION 'Este pedido é de retirada: não tem entregador';
    END IF;
    IF coalesce(v_pedido.cancelado, false) OR v_pedido.status IN ('Finalizado', 'Entregue', 'Retirado', 'Cancelado') THEN
        RAISE EXCEPTION 'Pedido já finalizado ou cancelado';
    END IF;

    IF p_entregador_id IS NOT NULL THEN
        SELECT nome INTO v_nome FROM public.entregadores
         WHERE id = p_entregador_id AND estabelecimento_id = v_pedido.estabelecimento_id AND ativo;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Entregador não encontrado ou inativo nesta loja';
        END IF;
    END IF;

    SELECT * INTO v_entrega FROM public.entregas
     WHERE pedido_ref = p_pedido_id AND status IN ('atribuida', 'em_rota') FOR UPDATE;

    IF NOT FOUND THEN
        IF p_entregador_id IS NULL THEN
            RETURN NULL; -- nada a desvincular
        END IF;
        INSERT INTO public.entregas (estabelecimento_id, pedido_ref, codigo_pedido, bairro, entregador_id, entregador_nome,
                                     status, atribuido_em, atribuido_por)
        VALUES (v_pedido.estabelecimento_id, p_pedido_id, v_pedido.codigo_pedido, v_pedido.cliente_bairro,
                p_entregador_id, v_nome,
                CASE WHEN v_pedido.status = 'Saiu para entrega' THEN 'em_rota' ELSE 'atribuida' END, now(), auth.uid())
        RETURNING id INTO v_id;
        PERFORM public.fn_entrega_evento(v_id, v_pedido.estabelecimento_id, 'atribuida', NULL, v_nome);
        RETURN v_id;
    END IF;

    IF v_entrega.entregador_id IS NOT DISTINCT FROM p_entregador_id THEN
        RETURN v_entrega.id; -- sem mudança (cliques repetidos não mexem nos horários)
    END IF;

    UPDATE public.entregas
       SET entregador_id = p_entregador_id,
           entregador_nome = v_nome,
           atribuido_em = CASE WHEN p_entregador_id IS NULL THEN atribuido_em ELSE now() END,
           atribuido_por = CASE WHEN p_entregador_id IS NULL THEN atribuido_por ELSE auth.uid() END
     WHERE id = v_entrega.id;
    PERFORM public.fn_entrega_evento(v_entrega.id, v_pedido.estabelecimento_id,
        CASE WHEN p_entregador_id IS NULL THEN 'desvinculada'
             WHEN v_entrega.entregador_id IS NULL THEN 'atribuida' ELSE 'reatribuida' END,
        v_entrega.entregador_nome, v_nome);
    RETURN v_entrega.id;
END;
$$;
REVOKE ALL ON FUNCTION public.entrega_atribuir(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entrega_atribuir(uuid, uuid) TO authenticated;

-- Disponibilidade: qualquer usuário da loja (operação do dia)
CREATE OR REPLACE FUNCTION public.entregador_definir_disponivel(p_entregador_id uuid, p_disponivel boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    UPDATE public.entregadores
       SET disponivel = p_disponivel, atualizado_em = now()
     WHERE id = p_entregador_id
       AND estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
       AND public.fn_modulo_ativo(estabelecimento_id, 'entregadores');
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Entregador não encontrado' USING ERRCODE = '42501';
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.entregador_definir_disponivel(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entregador_definir_disponivel(uuid, boolean) TO authenticated;

-- ------------------------------------------------------------ gatilho no pedido
-- Saiu / voltou / concluiu / cancelou: horário do servidor e usuário da ação
CREATE OR REPLACE FUNCTION public.fn_pedidos_entregas()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_entrega RECORD;
    v_id UUID;
BEGIN
    IF NOT coalesce(NEW.entrega_domicilio, false)
       OR NOT public.fn_modulo_ativo(NEW.estabelecimento_id, 'entregadores') THEN
        RETURN NEW;
    END IF;

    SELECT * INTO v_entrega FROM public.entregas
     WHERE pedido_ref = NEW.id AND status IN ('atribuida', 'em_rota') FOR UPDATE;

    -- Cancelado
    IF coalesce(NEW.cancelado, false) AND NOT coalesce(OLD.cancelado, false) THEN
        IF v_entrega.id IS NOT NULL THEN
            UPDATE public.entregas SET status = 'cancelada', cancelado_em = now() WHERE id = v_entrega.id;
            PERFORM public.fn_entrega_evento(v_entrega.id, NEW.estabelecimento_id, 'cancelada', v_entrega.entregador_nome, NULL);
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NEW;
    END IF;

    IF NEW.status = 'Saiu para entrega' THEN
        IF v_entrega.id IS NULL THEN
            -- Loja que entrega sem identificar o entregador
            INSERT INTO public.entregas (estabelecimento_id, pedido_ref, codigo_pedido, bairro, status, saiu_em, saiu_por)
            VALUES (NEW.estabelecimento_id, NEW.id, NEW.codigo_pedido, NEW.cliente_bairro, 'em_rota', now(), auth.uid())
            RETURNING id INTO v_id;
            PERFORM public.fn_entrega_evento(v_id, NEW.estabelecimento_id, 'saiu');
        ELSE
            -- O horário da 1ª saída fica; uma nova saída vira só evento
            UPDATE public.entregas
               SET status = 'em_rota', saiu_em = coalesce(saiu_em, now()), saiu_por = coalesce(saiu_por, auth.uid())
             WHERE id = v_entrega.id;
            PERFORM public.fn_entrega_evento(v_entrega.id, NEW.estabelecimento_id, 'saiu', NULL, v_entrega.entregador_nome);
        END IF;
    ELSIF NEW.status IN ('Finalizado', 'Entregue') THEN
        IF v_entrega.id IS NULL THEN
            INSERT INTO public.entregas (estabelecimento_id, pedido_ref, codigo_pedido, bairro, status, concluido_em, concluido_por)
            VALUES (NEW.estabelecimento_id, NEW.id, NEW.codigo_pedido, NEW.cliente_bairro, 'concluida', now(), auth.uid())
            RETURNING id INTO v_id;
            PERFORM public.fn_entrega_evento(v_id, NEW.estabelecimento_id, 'concluida');
        ELSE
            UPDATE public.entregas SET status = 'concluida', concluido_em = now(), concluido_por = auth.uid() WHERE id = v_entrega.id;
            PERFORM public.fn_entrega_evento(v_entrega.id, NEW.estabelecimento_id, 'concluida', NULL, v_entrega.entregador_nome);
        END IF;
    ELSIF OLD.status = 'Saiu para entrega' AND v_entrega.id IS NOT NULL THEN
        -- Voltou no Kanban: a entrega volta a "atribuída" (a saída original fica registrada)
        UPDATE public.entregas SET status = 'atribuida' WHERE id = v_entrega.id;
        PERFORM public.fn_entrega_evento(v_entrega.id, NEW.estabelecimento_id, 'retornou', NULL, v_entrega.entregador_nome);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pedidos_entregas ON public.pedidos;
CREATE TRIGGER trg_pedidos_entregas
    AFTER UPDATE OF status, cancelado ON public.pedidos
    FOR EACH ROW EXECUTE FUNCTION public.fn_pedidos_entregas();
