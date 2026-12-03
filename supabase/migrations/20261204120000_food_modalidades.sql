-- OonSystems Food, Fase 1: modalidades comerciais (convencional | food).
-- * planos.modalidade e tenants.modalidade (todos os existentes: convencional).
-- * modulos.modalidades: em quais modalidades o módulo pode existir
--   (Pizzaria só no Food). Plano e cliente só ligam módulos da sua modalidade.
-- * Cliente com plano herda a modalidade do plano; trocar de modalidade
--   desliga os módulos que não existem nela (dados mantidos).
-- * fn_modulo_ativo passa a conferir a modalidade.
-- * No Food: atacado desligado no catálogo e venda "A prazo" recusada.
-- Desfazer: supabase/rollbacks/20261204120000_food_modalidades_desfazer.sql

-- ------------------------------------------------------------ colunas
ALTER TABLE public.planos
    ADD COLUMN IF NOT EXISTS modalidade VARCHAR(15) NOT NULL DEFAULT 'convencional';
ALTER TABLE public.tenants
    ADD COLUMN IF NOT EXISTS modalidade VARCHAR(15) NOT NULL DEFAULT 'convencional';
ALTER TABLE public.modulos
    ADD COLUMN IF NOT EXISTS modalidades TEXT[] NOT NULL DEFAULT ARRAY['convencional', 'food'];

DO $$ BEGIN
    ALTER TABLE public.planos ADD CONSTRAINT planos_modalidade_check CHECK (modalidade IN ('convencional', 'food'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.tenants ADD CONSTRAINT tenants_modalidade_check CHECK (modalidade IN ('convencional', 'food'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.modulos ADD CONSTRAINT modulos_modalidades_check
        CHECK (cardinality(modalidades) > 0 AND modalidades <@ ARRAY['convencional', 'food']);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Pizzaria: só no Food (nenhum cliente tem o módulo hoje)
UPDATE public.modulos SET modalidades = ARRAY['food'] WHERE codigo = 'pizzaria';

-- ------------------------------------------------------------ consulta central
CREATE OR REPLACE FUNCTION public.fn_modalidade_do_tenant(p_tenant_id uuid)
RETURNS varchar
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT coalesce((SELECT t.modalidade FROM public.tenants t WHERE t.id = p_tenant_id), 'convencional')::varchar;
$$;

CREATE OR REPLACE FUNCTION public.fn_modalidade(p_estabelecimento_id uuid)
RETURNS varchar
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT coalesce((SELECT t.modalidade FROM public.estabelecimentos e
                       JOIN public.tenants t ON t.id = e.tenant_id
                      WHERE e.id = p_estabelecimento_id), 'convencional')::varchar;
$$;

REVOKE ALL ON FUNCTION public.fn_modalidade_do_tenant(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_modalidade(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_modalidade_do_tenant(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_modalidade(uuid) TO authenticated, service_role;

-- Painel do cliente: modalidade e módulos ligados válidos nela (uma chamada)
CREATE OR REPLACE FUNCTION public.meus_modulos()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT jsonb_build_object(
        'modalidade', public.fn_modalidade_do_tenant(public.fn_tenant_do_usuario()),
        'modulos', coalesce((
            SELECT jsonb_agg(tm.modulo ORDER BY tm.modulo)
              FROM public.tenant_modulos tm
              JOIN public.modulos m ON m.codigo = tm.modulo
              JOIN public.tenants t ON t.id = tm.tenant_id
             WHERE tm.tenant_id = public.fn_tenant_do_usuario()
               AND t.modalidade = ANY (m.modalidades)), '[]'::jsonb)
    );
$$;
REVOKE ALL ON FUNCTION public.meus_modulos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meus_modulos() TO authenticated;

-- ------------------------------------------------------------ trava de módulo
-- Igual à anterior + o módulo precisa existir na modalidade do cliente
CREATE OR REPLACE FUNCTION public.fn_modulo_ativo(p_estabelecimento_id uuid, p_modulo text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.estabelecimentos e
        JOIN public.tenant_modulos tm ON tm.tenant_id = e.tenant_id
        JOIN public.tenants t ON t.id = e.tenant_id
        JOIN public.modulos m ON m.codigo = tm.modulo
        WHERE e.id = p_estabelecimento_id
          AND tm.modulo = p_modulo
          AND t.modalidade = ANY (m.modalidades)
    );
$$;

-- ------------------------------------------------------------ coerência
-- Cliente com plano: a modalidade é a do plano
CREATE OR REPLACE FUNCTION public.fn_tenants_modalidade()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
    v_do_plano VARCHAR;
BEGIN
    IF NEW.plano_id IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT modalidade INTO v_do_plano FROM public.planos WHERE id = NEW.plano_id;
    IF TG_OP = 'INSERT' OR NEW.plano_id IS DISTINCT FROM OLD.plano_id THEN
        NEW.modalidade := v_do_plano; -- trocar de plano troca a modalidade
    ELSIF NEW.modalidade IS DISTINCT FROM v_do_plano THEN
        RAISE EXCEPTION 'A modalidade do cliente é a do plano (%). Troque o plano para mudar a modalidade.', v_do_plano;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenants_modalidade ON public.tenants;
CREATE TRIGGER trg_tenants_modalidade
    BEFORE INSERT OR UPDATE OF plano_id, modalidade ON public.tenants
    FOR EACH ROW EXECUTE FUNCTION public.fn_tenants_modalidade();

-- Mudou a modalidade: desliga os módulos que não existem nela
CREATE OR REPLACE FUNCTION public.fn_tenants_modalidade_modulos()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    IF NEW.modalidade IS DISTINCT FROM OLD.modalidade THEN
        DELETE FROM public.tenant_modulos tm
         USING public.modulos m
         WHERE tm.tenant_id = NEW.id
           AND m.codigo = tm.modulo
           AND NOT (NEW.modalidade = ANY (m.modalidades));
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenants_modalidade_modulos ON public.tenants;
CREATE TRIGGER trg_tenants_modalidade_modulos
    AFTER UPDATE OF modalidade ON public.tenants
    FOR EACH ROW EXECUTE FUNCTION public.fn_tenants_modalidade_modulos();

-- Plano não pode mudar de modalidade com clientes nele
CREATE OR REPLACE FUNCTION public.fn_planos_modalidade()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
    IF NEW.modalidade IS DISTINCT FROM OLD.modalidade
       AND EXISTS (SELECT 1 FROM public.tenants WHERE plano_id = NEW.id) THEN
        RAISE EXCEPTION 'Este plano tem clientes: crie outro plano para a modalidade %', NEW.modalidade;
    END IF;
    IF NEW.modalidade IS DISTINCT FROM OLD.modalidade THEN
        -- Módulos que não existem na nova modalidade saem do plano
        DELETE FROM public.plano_modulos pm
         USING public.modulos m
         WHERE pm.plano_id = NEW.id AND m.codigo = pm.modulo
           AND NOT (NEW.modalidade = ANY (m.modalidades));
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_planos_modalidade ON public.planos;
CREATE TRIGGER trg_planos_modalidade
    BEFORE UPDATE OF modalidade ON public.planos
    FOR EACH ROW EXECUTE FUNCTION public.fn_planos_modalidade();

-- Módulo do plano / do cliente precisa existir na modalidade
CREATE OR REPLACE FUNCTION public.fn_plano_modulos_modalidade()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
    v_modalidade VARCHAR := (SELECT modalidade FROM public.planos WHERE id = NEW.plano_id);
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.modulos m WHERE m.codigo = NEW.modulo AND v_modalidade = ANY (m.modalidades)) THEN
        RAISE EXCEPTION 'O módulo % não está disponível na modalidade %', NEW.modulo, v_modalidade;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_plano_modulos_modalidade ON public.plano_modulos;
CREATE TRIGGER trg_plano_modulos_modalidade
    BEFORE INSERT OR UPDATE ON public.plano_modulos
    FOR EACH ROW EXECUTE FUNCTION public.fn_plano_modulos_modalidade();

CREATE OR REPLACE FUNCTION public.fn_tenant_modulos_modalidade()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
    v_modalidade VARCHAR := public.fn_modalidade_do_tenant(NEW.tenant_id);
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.modulos m WHERE m.codigo = NEW.modulo AND v_modalidade = ANY (m.modalidades)) THEN
        RAISE EXCEPTION 'O módulo % não está disponível na modalidade % deste cliente', NEW.modulo, v_modalidade;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenant_modulos_modalidade ON public.tenant_modulos;
CREATE TRIGGER trg_tenant_modulos_modalidade
    BEFORE INSERT OR UPDATE ON public.tenant_modulos
    FOR EACH ROW EXECUTE FUNCTION public.fn_tenant_modulos_modalidade();

-- Cliente novo: módulos de sistema da sua modalidade (menos os opcionais)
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
    WHERE ((m.sistema AND m.codigo NOT IN ('pizzaria')) OR m.codigo IN ('produto', 'usuarios'))
      AND NEW.modalidade = ANY (m.modalidades);
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------ Food: sem atacado e sem venda a prazo
CREATE OR REPLACE FUNCTION public.catalogo_config_publica(p_estabelecimento_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
    SELECT jsonb_build_object(
        'estabelecimento_id', e.id,
        'modalidade', public.fn_modalidade(e.id),
        'pedidos_ativos',
            coalesce(c.pedidos_ativos, false)
            AND public.fn_estabelecimento_ativo(e.id)
            AND public.fn_modulo_ativo(e.id, 'pedidos_online')
            AND (NOT coalesce(c.pagamento_online, false) OR coalesce(c.token_configurado, false)),
        'pagamento_online', coalesce(c.pagamento_online, false),
        'pix', coalesce(c.pix_ativo, false),
        'credito', coalesce(c.credito_ativo, false),
        'debito', coalesce(c.debito_ativo, false),
        'max_parcelas', coalesce(c.max_parcelas, 1),
        -- Food não vende no atacado (o dado salvo continua guardado)
        'atacado_ativo', coalesce(c.atacado_ativo, false) AND public.fn_modalidade(e.id) <> 'food',
        'atacado_pedido_minimo', coalesce(c.atacado_pedido_minimo, 0)
    )
      FROM public.estabelecimentos e
      LEFT JOIN public.config_loja_online c ON c.estabelecimento_id = e.id
     WHERE e.id = p_estabelecimento_id;
$$;

CREATE OR REPLACE FUNCTION public.fn_sales_modalidade()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
    IF NEW.payment_method = 'A_PRAZO'
       AND (TG_OP = 'INSERT' OR OLD.payment_method IS DISTINCT FROM NEW.payment_method)
       AND public.fn_modalidade(NEW.estabelecimento_id) = 'food' THEN
        RAISE EXCEPTION 'Venda a prazo não está disponível na modalidade Food';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_modalidade ON public.sales;
CREATE TRIGGER trg_sales_modalidade
    BEFORE INSERT OR UPDATE OF payment_method ON public.sales
    FOR EACH ROW EXECUTE FUNCTION public.fn_sales_modalidade();

-- ------------------------------------------------------------ plataforma: lista com a modalidade
DROP FUNCTION IF EXISTS public.plataforma_listar_clientes();
CREATE FUNCTION public.plataforma_listar_clientes()
RETURNS TABLE(id uuid, documento text, tipo_pessoa character, razao_social character varying, nome_fantasia character varying,
              slug character varying, email character varying, telefone character varying, cidade character varying, uf character,
              status character varying, motivo_bloqueio character varying, origem character varying, trial_ate timestamp with time zone,
              plano_id uuid, plano_nome character varying, ciclo character varying, plano_inicio date, vigencia_ate timestamp with time zone,
              observacoes text, criado_em timestamp with time zone, qtd_estabelecimentos bigint, qtd_usuarios bigint, qtd_produtos bigint,
              ultimo_acesso timestamp with time zone, modalidade character varying)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    IF NOT public.fn_is_plataforma_admin() THEN
        RAISE EXCEPTION 'Acesso restrito à administração da plataforma' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT t.id, t.documento, t.tipo_pessoa, t.razao_social, t.nome_fantasia,
           t.slug, t.email, t.telefone, t.cidade, t.uf, t.status, t.motivo_bloqueio,
           t.origem, t.trial_ate, t.plano_id, p.nome, t.ciclo, t.plano_inicio, t.vigencia_ate, t.observacoes, t.criado_em,
           (SELECT count(*) FROM public.estabelecimentos e WHERE e.tenant_id = t.id),
           (SELECT count(*) FROM public.usuarios_estabelecimento ue WHERE ue.tenant_id = t.id),
           (SELECT count(*) FROM public.produtos pr
              JOIN public.estabelecimentos e ON e.id = pr.estabelecimento_id
             WHERE e.tenant_id = t.id),
           (SELECT max(u.last_sign_in_at) FROM public.usuarios_estabelecimento ue
              JOIN auth.users u ON u.id = ue.user_id
             WHERE ue.tenant_id = t.id),
           t.modalidade
      FROM public.tenants t
      LEFT JOIN public.planos p ON p.id = t.plano_id
     ORDER BY t.criado_em DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.plataforma_listar_clientes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plataforma_listar_clientes() TO authenticated;

-- Plataforma: modalidade de cliente sem plano (teste)
CREATE OR REPLACE FUNCTION public.plataforma_definir_modalidade(p_tenant_id uuid, p_modalidade text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    IF NOT public.fn_is_plataforma_admin() THEN
        RAISE EXCEPTION 'Acesso restrito à administração da plataforma' USING ERRCODE = '42501';
    END IF;
    IF p_modalidade NOT IN ('convencional', 'food') THEN
        RAISE EXCEPTION 'Modalidade inválida';
    END IF;
    UPDATE public.tenants SET modalidade = p_modalidade WHERE id = p_tenant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cliente não encontrado';
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.plataforma_definir_modalidade(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plataforma_definir_modalidade(uuid, text) TO authenticated;
