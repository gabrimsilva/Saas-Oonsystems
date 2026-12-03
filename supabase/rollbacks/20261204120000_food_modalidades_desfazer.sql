-- Desfaz 20261204120000_food_modalidades.sql.
-- ATENÇÃO: voltar o site para a versão anterior ANTES (a tela nova chama meus_modulos).
-- Clientes Food voltam a ser tratados como convencionais.
BEGIN;

DROP TRIGGER IF EXISTS trg_sales_modalidade ON public.sales;
DROP FUNCTION IF EXISTS public.fn_sales_modalidade();
DROP TRIGGER IF EXISTS trg_tenant_modulos_modalidade ON public.tenant_modulos;
DROP FUNCTION IF EXISTS public.fn_tenant_modulos_modalidade();
DROP TRIGGER IF EXISTS trg_plano_modulos_modalidade ON public.plano_modulos;
DROP FUNCTION IF EXISTS public.fn_plano_modulos_modalidade();
DROP TRIGGER IF EXISTS trg_planos_modalidade ON public.planos;
DROP FUNCTION IF EXISTS public.fn_planos_modalidade();
DROP TRIGGER IF EXISTS trg_tenants_modalidade_modulos ON public.tenants;
DROP FUNCTION IF EXISTS public.fn_tenants_modalidade_modulos();
DROP TRIGGER IF EXISTS trg_tenants_modalidade ON public.tenants;
DROP FUNCTION IF EXISTS public.fn_tenants_modalidade();
DROP FUNCTION IF EXISTS public.plataforma_definir_modalidade(uuid, text);
DROP FUNCTION IF EXISTS public.meus_modulos();

CREATE OR REPLACE FUNCTION public.fn_modulo_ativo(p_estabelecimento_id uuid, p_modulo text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.estabelecimentos e
        JOIN public.tenant_modulos tm ON tm.tenant_id = e.tenant_id
        WHERE e.id = p_estabelecimento_id AND tm.modulo = p_modulo);
$$;

CREATE OR REPLACE FUNCTION public.fn_tenant_modulos_iniciais()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
    INSERT INTO public.tenant_modulos (tenant_id, modulo)
    SELECT NEW.id, m.codigo FROM public.modulos m
    WHERE (m.sistema AND m.codigo NOT IN ('pizzaria')) OR m.codigo IN ('produto', 'usuarios');
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.catalogo_config_publica(p_estabelecimento_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT jsonb_build_object(
        'estabelecimento_id', e.id,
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
        'atacado_ativo', coalesce(c.atacado_ativo, false),
        'atacado_pedido_minimo', coalesce(c.atacado_pedido_minimo, 0))
      FROM public.estabelecimentos e
      LEFT JOIN public.config_loja_online c ON c.estabelecimento_id = e.id
     WHERE e.id = p_estabelecimento_id;
$$;

-- plataforma_listar_clientes: recriar a versão anterior (sem a coluna modalidade)
-- a partir de supabase/migrations (ou do backup) antes de remover as colunas.

DROP FUNCTION IF EXISTS public.fn_modalidade(uuid);
DROP FUNCTION IF EXISTS public.fn_modalidade_do_tenant(uuid);
UPDATE public.modulos SET modalidades = ARRAY['convencional', 'food'];
-- As colunas ficam (não destrutivo); remover só se tiver certeza:
-- ALTER TABLE public.tenants DROP COLUMN modalidade;
-- ALTER TABLE public.planos DROP COLUMN modalidade;
-- ALTER TABLE public.modulos DROP COLUMN modalidades;
COMMIT;
